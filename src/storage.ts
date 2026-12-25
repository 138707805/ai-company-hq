import { CONTEST_TAGS, STAGES, STATUSES, type Contest } from './data'
import { isDeadline, type Checklist, type ContestState, type ProjectOverlay } from './logic'

export const PREFIX = 'ai-company-hq:v1:'

export interface State {
  /** null이면 시스템 설정을 따른다. */
  theme: 'light' | 'dark' | null
  view: 'kanban' | 'list'
  projects: ProjectOverlay
  contests: ContestState
  pipeline: Record<string, number>
  checklist: Checklist
}
export type Key = keyof State

export const DEFAULTS: State = {
  theme: null,
  view: 'kanban',
  projects: {},
  contests: { items: [], done: [], removed: [] },
  pipeline: {},
  checklist: { date: '', done: [] },
}
export const KEYS = Object.keys(DEFAULTS) as Key[]

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const isStrings = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string')
const isIn = (list: readonly unknown[], v: unknown) => list.includes(v)
const isContest = (v: unknown): v is Contest =>
  isRecord(v) &&
  typeof v.id === 'string' &&
  typeof v.name === 'string' &&
  isDeadline(v.deadline) &&
  isStrings(v.tags) &&
  v.tags.every((t) => isIn(CONTEST_TAGS, t)) &&
  typeof v.memo === 'string'

/** localStorage와 가져온 파일, 두 신뢰 경계가 같은 검사를 쓴다. */
const VALID: Record<Key, (v: unknown) => boolean> = {
  theme: (v) => isIn([null, 'light', 'dark'], v),
  view: (v) => isIn(['kanban', 'list'], v),
  projects: (v) =>
    isRecord(v) &&
    Object.values(v).every(
      (o) =>
        isRecord(o) &&
        (o.status === undefined || isIn(STATUSES, o.status)) &&
        (o.progress === undefined || (typeof o.progress === 'number' && o.progress >= 0 && o.progress <= 100)),
    ),
  contests: (v) => isRecord(v) && Array.isArray(v.items) && v.items.every(isContest) && isStrings(v.done) && isStrings(v.removed),
  pipeline: (v) => isRecord(v) && Object.values(v).every((n) => Number.isInteger(n) && isIn([...STAGES.keys()], n)),
  checklist: (v) => isRecord(v) && typeof v.date === 'string' && isStrings(v.done),
}

/** 손상된 키만 기본값으로 열고, 어떤 키였는지 알려 준다. */
export function loadState(): { state: State; corrupted: Key[] } {
  const state: Record<string, unknown> = { ...DEFAULTS }
  const corrupted: Key[] = []
  for (const key of KEYS) {
    try {
      const raw = localStorage.getItem(PREFIX + key)
      if (raw === null) continue
      const value: unknown = JSON.parse(raw)
      if (!VALID[key](value)) throw new Error('invalid')
      state[key] = value
    } catch {
      corrupted.push(key)
    }
  }
  return { state: state as unknown as State, corrupted }
}

/** 저장 공간이 없거나 막혀 있으면 false. */
export function saveKey<K extends Key>(key: K, value: State[K]): boolean {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value))
    return true
  } catch {
    return false
  }
}

export function clearState(): boolean {
  try {
    for (const key of KEYS) localStorage.removeItem(PREFIX + key)
    return true
  } catch {
    return false
  }
}

export const exportJson = (data: State, now: number) =>
  JSON.stringify({ app: 'ai-company-hq', schemaVersion: 1, exportedAt: new Date(now).toISOString(), data }, null, 2)

/** 검증에 실패하면 사용자에게 보여 줄 문장으로 던진다. */
export function parseImport(text: string): State {
  let file: unknown
  try {
    file = JSON.parse(text)
  } catch {
    throw new Error('JSON 형식이 아닙니다. CEO HQ에서 내보낸 파일을 골라 주세요.')
  }
  if (!isRecord(file) || file.app !== 'ai-company-hq' || !isRecord(file.data)) throw new Error('CEO HQ에서 내보낸 파일이 아닙니다.')
  if (file.schemaVersion !== 1) throw new Error('지원하지 않는 버전의 파일입니다. 버전 1 파일만 가져올 수 있습니다.')
  const { data } = file
  const bad = KEYS.filter((key) => !VALID[key](data[key]))
  if (bad.length) throw new Error(`파일 내용이 올바르지 않습니다: ${bad.join(', ')}`)
  return Object.fromEntries(KEYS.map((key) => [key, data[key]])) as unknown as State
}
