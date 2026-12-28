import type { Command } from './commands'
import { isRemoteId } from './commandStatus'
import { CONTEST_TAGS, STAGES, STATUSES, UNITS, isMode, type Contest, type ModeId } from './data'
import { isQa, type QaState } from './qa'
import { isAis, isHandoff, isReports, type Handoff, type Report } from './agents'
import { isDeadline, isRecord, type Checklist, type ContestState, type ProjectOverlay } from './logic'
import { isAccounts, isOwnApps, type Accounts, type OwnApp } from './accounts'
import { isPersonal, type Personal } from './personal'
import { isRelay, type Relay } from './relay'

export const PREFIX = 'ai-company-hq:v1:'

export interface State {
  /** null이면 시스템 설정을 따른다. */
  theme: 'light' | 'dark' | null
  view: 'kanban' | 'list'
  projects: ProjectOverlay
  contests: ContestState
  pipeline: Record<string, number>
  checklist: Checklist
  /** 업무 지시 기록. 1.0에서 내보낸 파일에는 없으므로 비어 있을 수 있다. */
  commands?: Command[]
  /** AI가 서버로 올린 보고(실시간 연결). 여기서는 고치지 않는다. */
  reports?: Report[]
  /** 권한대행 모드. 1.x에서 내보낸 파일에는 없고, 없으면 꺼진 것이다. */
  acting?: boolean
  /** 총괄 비서실의 운영 모드. 고른 적이 없으면 없다. */
  mode?: ModeId
  /** 완료로 표시한 일정 id. 공모전 마감은 contests.done을 함께 쓰므로 여기 없다. 2.0에서 내보낸 파일에는 없다. */
  schedule?: string[]
  /** 검수실의 추가 요청과 판정. 2.2에서 내보낸 파일에는 없다. */
  qa?: QaState
  /** 포트폴리오를 블라인드 PDF로 내기 전에 확인한 항목 id. 2.2에서 내보낸 파일에는 없다. */
  blind?: string[]
  /** 법무실에서 확인을 마친 점검 항목 id. 2.6에서 내보낸 파일에는 없다. */
  legal?: string[]
  /** 지시마다 지금 단계(relay.ts). 없는 지시는 첫 단계다. 2.6에서 내보낸 파일에는 없다. */
  relay?: Relay
  /** 릴레이 자동 전이. 기기마다 따로 켜고, 없으면 꺼진 것이다. */
  autoRelay?: boolean
  /** 닫은 긴급 결재 배너의 수치 서명(urgent.ts). 수치가 바뀌면 다시 보인다. */
  urgentDismissed?: string
  /** AI가 남긴 인수인계 메모(실시간 연결). 여기서는 고치지 않는다. */
  handoff?: Handoff
  /** 보안실의 계정 점검표. LOCAL_ONLY */
  accounts?: Accounts
  /** 보안실에 직접 추가한 앱. LOCAL_ONLY */
  ownApps?: OwnApp[]
  /** 보안실에 넣는 개인 현황(근무 주기, 개인 일정 등). LOCAL_ONLY */
  personal?: Personal
}
export type Key = keyof State
/** 계정의 약점, 비공개 앱 이름, 생활 정보가 드러나므로 파일로 내보내지도, 파일에서 받지도 않는다. */
export const LOCAL_ONLY: readonly Key[] = ['accounts', 'ownApps', 'personal']

export const DEFAULTS: State = {
  theme: null,
  view: 'kanban',
  projects: {},
  contests: { items: [], done: [], removed: [] },
  pipeline: {},
  checklist: { date: '', done: [] },
  commands: undefined,
  reports: undefined,
  acting: undefined,
  mode: undefined,
  schedule: undefined,
  qa: undefined,
  blind: undefined,
  legal: undefined,
  relay: undefined,
  autoRelay: undefined,
  urgentDismissed: undefined,
  handoff: undefined,
  accounts: undefined,
  ownApps: undefined,
  personal: undefined,
}
export const KEYS = Object.keys(DEFAULTS) as Key[]
const FILE_KEYS = KEYS.filter((key) => !LOCAL_ONLY.includes(key))
const NAMED: Partial<Record<Key, string>> = { commands: 'ceo-hq.commands.v1', urgentDismissed: 'ceo-hq.urgent.dismissed' }
const storageKey = (key: Key) => NAMED[key] ?? PREFIX + key

const isStrings = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string')
const isText = (v: unknown) => v === undefined || typeof v === 'string'
const isIn = (list: readonly unknown[], v: unknown) => list.includes(v)
const isContest = (v: unknown): v is Contest =>
  isRecord(v) &&
  typeof v.id === 'string' &&
  typeof v.name === 'string' &&
  isDeadline(v.deadline) &&
  isStrings(v.tags) &&
  v.tags.every((t) => isIn(CONTEST_TAGS, t)) &&
  typeof v.memo === 'string' &&
  [v.host, v.field, v.prize, v.stage, v.scoreNote, v.status, v.idea, v.approach, v.nextStep].every(isText) &&
  (v.score == null || (typeof v.score === 'number' && v.score >= 0))
const isCommand = (v: unknown): v is Command =>
  isRecord(v) &&
  typeof v.id === 'string' &&
  typeof v.at === 'string' &&
  !Number.isNaN(Date.parse(v.at)) &&
  typeof v.text === 'string' &&
  isAis(v.ai) &&
  isIn([null, ...UNITS.map((u) => u.id)], v.division) &&
  typeof v.done === 'boolean' &&
  isText(v.tool) &&
  isText(v.projectId) &&
  (v.priority === undefined || v.priority === 'urgent') &&
  (v.remoteId === undefined || isRemoteId(v.remoteId))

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
  commands: (v) => v === undefined || (Array.isArray(v) && v.every(isCommand)),
  reports: isReports,
  acting: (v) => v === undefined || typeof v === 'boolean',
  mode: (v) => v === undefined || isMode(v),
  schedule: (v) => v === undefined || isStrings(v),
  qa: (v) => v === undefined || isQa(v),
  blind: (v) => v === undefined || isStrings(v),
  legal: (v) => v === undefined || isStrings(v),
  relay: (v) => v === undefined || isRelay(v),
  autoRelay: (v) => v === undefined || typeof v === 'boolean',
  urgentDismissed: isText,
  handoff: (v) => v === undefined || isHandoff(v),
  accounts: (v) => v === undefined || isAccounts(v),
  ownApps: (v) => v === undefined || isOwnApps(v),
  personal: (v) => v === undefined || isPersonal(v),
}

export const isValid = (key: Key, value: unknown) => VALID[key](value)

/** 서버와 마지막으로 맞춘 내용(live.ts). 화면의 상태가 아니라서 내보내거나 가져오지 않는다. */
export const SYNC = `${PREFIX}sync`
/** 서버 DB와 맞추는 키 */
export const SYNCED = ['commands', 'reports', 'projects', 'contests', 'schedule', 'qa', 'acting', 'mode', 'ownApps', 'legal', 'relay', 'handoff', 'personal'] as const satisfies Key[]

/** 손상된 키만 기본값으로 열고, 어떤 키였는지 알려 준다. */
export function loadState(): { state: State; corrupted: Key[] } {
  const state: Record<string, unknown> = { ...DEFAULTS }
  const corrupted: Key[] = []
  for (const key of KEYS) {
    try {
      const raw = localStorage.getItem(storageKey(key))
      if (raw === null) continue
      const value: unknown = JSON.parse(raw)
      if (!VALID[key](value)) throw new Error('invalid')
      state[key] = value
    } catch {
      corrupted.push(key)
    }
  }
  try {
    if (SYNCED.some((key) => corrupted.includes(key))) localStorage.removeItem(SYNC) // 읽지 못한 항목을 ‘지운 것’으로 보고 서버에서도 지우지 않게 한다.
  } catch {
    // 저장소가 막혀 있으면 맞춘 내용도 없다.
  }
  return { state: state as unknown as State, corrupted }
}

/** 저장 공간이 없거나 막혀 있으면 false. */
export function saveKey<K extends Key>(key: K, value: State[K]): boolean {
  try {
    localStorage.setItem(storageKey(key), JSON.stringify(value))
    return true
  } catch {
    return false
  }
}

export function clearState(): boolean {
  try {
    localStorage.removeItem(SYNC) // 먼저 지워야 비운 상태가 서버로 번지지 않는다.
    for (const key of KEYS) localStorage.removeItem(storageKey(key))
    return true
  } catch {
    return false
  }
}

export const exportJson = (data: State, now: number) =>
  JSON.stringify({ app: 'ai-company-hq', schemaVersion: 1, exportedAt: new Date(now).toISOString(), data: Object.fromEntries(FILE_KEYS.map((key) => [key, data[key]])) }, null, 2)

/** 검증에 실패하면 사용자에게 보여 줄 문장으로 던진다. 파일에 없는 선택 항목(commands부터 handoff까지)은 결과에도 없다. */
export function parseImport(text: string): State {
  let file: unknown
  try {
    file = JSON.parse(text)
  } catch {
    throw new Error('JSON 형식이 아닙니다. 범용 비서실에서 내보낸 파일을 골라 주세요.')
  }
  if (!isRecord(file) || file.app !== 'ai-company-hq' || !isRecord(file.data)) throw new Error('범용 비서실에서 내보낸 파일이 아닙니다.')
  if (file.schemaVersion !== 1) throw new Error('지원하지 않는 버전의 파일입니다. 버전 1 파일만 가져올 수 있습니다.')
  const { data } = file
  const bad = FILE_KEYS.filter((key) => !VALID[key](data[key]))
  if (bad.length) throw new Error(`파일 내용이 올바르지 않습니다: ${bad.join(', ')}`)
  return Object.fromEntries(FILE_KEYS.filter((key) => key in data).map((key) => [key, data[key]])) as unknown as State
}
