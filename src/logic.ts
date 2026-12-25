import { CONTESTS, PROJECTS, STAGES, type Contest, type DivisionId, type Project, type Status, type Tag } from './data'

const KST = 9 * 3_600_000
const DAY = 86_400_000

/** 시각을 KST 날짜(`YYYY-MM-DD`)로 바꾼다. */
export const kstDate = (now: number) => new Date(now + KST).toISOString().slice(0, 10)
/** 시각을 KST 분 단위(`YYYY-MM-DD HH:mm`)로 바꾼다. */
export const kstMinute = (now: number) => new Date(now + KST).toISOString().slice(0, 16).replace('T', ' ')

const deadlineMs = (deadline: string) => Date.parse(`${deadline}:00+09:00`)

/** 형식뿐 아니라 2월 31일처럼 없는 날짜도 걸러 낸다. */
export function isDeadline(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(value)) return false
  const ms = deadlineMs(value)
  return !Number.isNaN(ms) && new Date(ms + KST).toISOString().slice(0, 16) === value
}

export type Tone = 'today' | 'red' | 'yellow' | 'green' | 'past'

/** 날짜 차이는 KST 자정 기준, 지남 판정은 마감 시각 기준이다. */
export function dday(deadline: string, now: number): { days: number; label: string; tone: Tone } {
  const days = (Date.parse(deadline.slice(0, 10)) - Date.parse(kstDate(now))) / DAY
  if (now > deadlineMs(deadline)) return { days, tone: 'past', label: days === 0 ? '오늘 마감됨' : `마감 지남 D+${-days}` }
  if (days === 0) return { days, tone: 'today', label: 'D-DAY' }
  return { days, tone: days <= 7 ? 'red' : days <= 14 ? 'yellow' : 'green', label: `D-${days}` }
}

/** 남은 마감은 임박순, 지난 마감은 그 뒤에 최근순으로 둔다. */
export function sortContests(items: Contest[], now: number): Contest[] {
  const time = (c: Contest) => deadlineMs(c.deadline)
  const upcoming = items.filter((c) => time(c) >= now).sort((a, b) => time(a) - time(b))
  const past = items.filter((c) => time(c) < now).sort((a, b) => time(b) - time(a))
  return [...upcoming, ...past]
}

const weekday = new Intl.DateTimeFormat('ko-KR', { weekday: 'short', timeZone: 'Asia/Seoul' })
export const formatDeadline = (deadline: string) =>
  `${deadline.slice(0, 10).replaceAll('-', '.')} (${weekday.format(deadlineMs(deadline))}) ${deadline.slice(11)}`

export interface ContestState {
  /** 사용자가 추가했거나 고친 항목. id가 샘플과 같으면 샘플을 덮는다. */
  items: Contest[]
  done: string[]
  removed: string[]
}

export function mergeContests({ items, removed }: ContestState): Contest[] {
  const byId = new Map([...CONTESTS, ...items].map((c) => [c.id, c]))
  return [...byId.values()].filter((c) => !removed.includes(c.id))
}

export const countDueSoon = (state: ContestState, now: number) =>
  mergeContests(state).filter((c) => !state.done.includes(c.id) && ['today', 'red'].includes(dday(c.deadline, now).tone)).length

export type ProjectOverlay = Record<string, { status?: Status; progress?: number }>

/** 가져온 파일이 url 같은 다른 필드를 덮지 못하도록 두 값만 꺼낸다. */
export const mergeProjects = (overlay: ProjectOverlay): Project[] =>
  PROJECTS.map((p) => ({ ...p, status: overlay[p.id]?.status ?? p.status, progress: overlay[p.id]?.progress ?? p.progress }))

export const filterProjects = (projects: Project[], status?: Status | null, tag?: Tag | null, division?: DivisionId | null) =>
  projects.filter((p) => (!status || p.status === status) && (!tag || p.tags.includes(tag)) && (!division || p.division === division))

export const clampProgress = (value: number) => Math.min(100, Math.max(0, Math.round(value)))

/** 첫 단계 0%, 마지막 `완료` 단계 100%. */
export const stageProgress = (stage: number) => clampProgress((stage / (STAGES.length - 1)) * 100)

export interface Checklist {
  date: string
  done: string[]
}

/** 저장된 날짜가 오늘이 아니면 빈 목록에서 다시 시작한다. */
export const checkedToday = (saved: Checklist, today: string) => (saved.date === today ? saved.done : [])

export const toggle = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id])
