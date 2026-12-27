import { CONTESTS, PROJECTS, STAGES, type Contest, type DivisionId, type Project, type Status, type Tag } from './data'

const KST = 9 * 3_600_000
const DAY = 86_400_000

export const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
/** 밖에서 온 글에서 제어문자와 글 방향을 뒤집는 문자를 지우고 길이를 줄인다. 글이 아니면 빈 문자열이다. */
export const cleanText = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/[\p{Cc}\u202a-\u202e\u2066-\u2069]+/gu, ' ').trim().slice(0, max) : '')

/** 보고 전문의 최대 길이. AI가 올릴 수 있는 2,000자에 앞에 붙는 `[발신자]` 몫을 더했다. 저장·조회·화면이 함께 쓴다. */
export const MAX_NOTE = 2200
/** 보고 전문. 줄은 그대로 두고 제어 문자만 없앤다. */
export const cleanNote = (v: unknown) => (typeof v === 'string' ? v.split('\n').map((line) => cleanText(line, line.length)).join('\n').trim().slice(0, MAX_NOTE) : '')

/** 시각을 KST 날짜(`YYYY-MM-DD`)로 바꾼다. */
export const kstDate = (now: number) => new Date(now + KST).toISOString().slice(0, 10)
/** 시각을 KST 분 단위(`YYYY-MM-DD HH:mm`)로 바꾼다. */
export const kstMinute = (now: number) => new Date(now + KST).toISOString().slice(0, 16).replace('T', ' ')

export const deadlineMs = (deadline: string) => Date.parse(`${deadline}:00+09:00`)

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
export function sortContests<T extends { deadline: string }>(items: T[], now: number): T[] {
  const time = (c: T) => deadlineMs(c.deadline)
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
  const byId = new Map(CONTESTS.map((c) => [c.id, c]))
  for (const c of items) byId.set(c.id, { ...byId.get(c.id), ...c }) // 1.x에서 고친 샘플에 없는 새 항목은 샘플 값으로 채운다.
  return [...byId.values()].filter((c) => !removed.includes(c.id))
}

/** 이 진행 상태면 완료로 표시한 것과 같다. */
const SUBMITTED = '제출 완료'
export const contestDone = ({ id, status }: Contest, done: string[]) => done.includes(id) || status === SUBMITTED
/** 완료 표시를 뒤집는다. 진행 상태 때문에 완료인 것은 상태도 제출 전으로 돌려야 다시 열린다. */
export function toggleContest(state: ContestState, id: string): ContestState {
  const contest = mergeContests(state).find((c) => c.id === id)!
  if (!contestDone(contest, state.done)) return { ...state, done: [...state.done, id] }
  const items = contest.status === SUBMITTED ? [...state.items.filter((c) => c.id !== id), { ...contest, status: '제출 준비' }] : state.items
  return { ...state, items, done: state.done.filter((x) => x !== id) }
}

export type ProjectOverlay = Record<string, { status?: Status; progress?: number }>

/** 가져온 파일이 url 같은 다른 필드를 덮지 못하도록 두 값만 꺼낸다. */
export const mergeProjects = (overlay: ProjectOverlay): Project[] =>
  PROJECTS.map((p) => ({ ...p, status: overlay[p.id]?.status ?? p.status, progress: overlay[p.id]?.progress ?? p.progress }))

export const filterProjects = (projects: Project[], status?: Status | null, tag?: Tag | null, division?: DivisionId | null) =>
  projects.filter((p) => (!status || p.status === status) && (!tag || p.tags.includes(tag)) && (!division || p.division === division))

/** 승인하면 진행률에 따라 완료나 가동 중으로, 보류하면 검수·승인 대기로 간다. */
export type Decision = 'approve' | 'hold'
export const decided = (action: Decision, progress: number): Status => (action === 'hold' ? 'review' : progress >= 100 ? 'done' : 'active')

/** KV에 올리는 전사 현황. 메모와 출전 전략은 넣지 않는다. */
export function snapshot(overlay: ProjectOverlay, contests: ContestState, tokens: string, now: number) {
  const projects = mergeProjects(overlay).map(({ id, name, division, status, progress }) => ({ id, name, division, status, progress }))
  return {
    active: projects.filter((p) => p.status !== 'done'),
    done: projects.filter((p) => p.status === 'done'),
    deadlines: sortContests(mergeContests(contests), now)
      .filter((c) => !contestDone(c, contests.done) && deadlineMs(c.deadline) >= now)
      .slice(0, 50)
      .map(({ id, name, deadline }) => ({ id, name, deadline })),
    tokens,
  }
}

/**
 * 규칙 기반 요약 세 줄. AI를 쓰지 못할 때 서버와 화면이 함께 쓴다.
 * KV에서 읽은 현황도 받으므로 마감 형식을 다시 확인하고, 동기화한 뒤에 지난 마감은 뺀다.
 */
export function brief({ active, done, deadlines, tokens }: { active: { name?: string; status?: string }[]; done: unknown[]; deadlines: { name?: string; deadline?: string }[]; tokens: string }, now: number) {
  if (!active.length && !done.length) return '아직 동기화한 현황이 없습니다. 보안실에서 ‘지금 동기화’를 먼저 눌러 주세요.'
  const waiting = active.filter((p) => p.status === 'review').map((p) => p.name)
  const next = deadlines.flatMap(({ name, deadline }) => (isDeadline(deadline) && deadlineMs(deadline) >= now ? [{ name, deadline, ...dday(deadline, now) }] : [])).sort((a, b) => deadlineMs(a.deadline) - deadlineMs(b.deadline))
  return [
    `진행 중 ${active.length}건(검수·승인 대기 ${waiting.length}건), 완료 ${done.length}건입니다.${tokens && ` 토큰 잔여량: ${tokens}`}`,
    next.length ? `가장 가까운 마감은 ${next[0].name} ${next[0].label}(${formatDeadline(next[0].deadline)})이고, 7일 안에 ${next.filter((d) => d.days <= 7).length}건입니다.` : '다가오는 마감이 없습니다.',
    `먼저 할 일: ${waiting.length ? `${waiting.slice(0, 3).join(', ')} 결재` : next.length ? `${next[0].name} 마감 준비` : '진행 중인 일 이어 가기'}`,
  ].join('\n')
}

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
