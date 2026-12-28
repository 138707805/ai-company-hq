// 지시·승인·검수·일정을 서버 DB와 항목 단위로 맞춘다. 화면(useLive.ts)과 functions/api/live.ts가 함께 쓴다.
import { isTransition, type Heartbeat, type Transition } from './acting'
import { isLead, reportId, type AssistantId, type LeadId } from './agents'
import { readLiveAutonomy, type LiveAutonomy } from './autonomy'
import { APPS } from './data'
import type { UnitFreshness } from './freshness'
import { UNAUTHORIZED } from './kv'
import { isRecord } from './logic'
import { SYNC, isValid, type SYNCED, type State } from './storage'

/** 서버에 두는 항목의 갈래와, 그 항목이 들어 있는 저장 키. 여기 없는 것은 서버로 가지 않는다. */
const KINDS = {
  command: 'commands',
  report: 'reports',
  project: 'projects',
  request: 'qa',
  mark: 'qa',
  plan: 'schedule',
  contest: 'contests',
  'contest-done': 'contests',
  'contest-removed': 'contests',
  acting: 'acting',
  mode: 'mode',
  app: 'ownApps',
  legal: 'legal',
  relay: 'relay',
  handoff: 'handoff',
  personal: 'personal',
} as const satisfies Record<string, (typeof SYNCED)[number]>
type Kind = keyof typeof KINDS
const kindOf = (key: string) => key.slice(0, key.indexOf(':')) as Kind

/** 공모전에서 서버로 보내지 않는 칸. 메모와 출전 전략은 기기마다 따로 둔다. */
const PRIVATE = ['memo', 'idea', 'approach', 'nextStep']

/** `갈래:id`마다 그 항목의 JSON 글 */
export type Items = Record<string, string>
/** null은 지운 것이다. */
export type Change = [key: string, value: string | null]

export const isChanges = (v: unknown): v is Change[] =>
  Array.isArray(v) && v.every((c) => Array.isArray(c) && c.length === 2 && typeof c[0] === 'string' && c[0].includes(':') && c[0].length <= 200 && Object.hasOwn(KINDS, kindOf(c[0])) && (c[1] === null || typeof c[1] === 'string'))

/** 같은 내용이면 칸의 순서와 상관없이 같은 글이 되게 한다. 다르면 두 기기가 서로 되보내기를 되풀이한다. */
export const stable = (v: object | true) => JSON.stringify(v === true ? v : Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))))

export function flatten({ commands = [], reports = [], projects, qa, schedule = [], contests, acting, mode, ownApps = [], legal = [], relay = {}, handoff, personal }: State): Items {
  const known = (id: string) => commands.some((c) => c.id === id) // 지시를 지우면 보고와 단계도 함께 지운다.
  const rows: (readonly [Kind, string, object | true])[] = [
    ...commands.map((c) => ['command', c.id, c] as const),
    ...reports.filter((r) => known(r.command)).map((r) => ['report', reportId(r.command, r.ai), r] as const),
    ...Object.entries(relay).filter(([id]) => known(id)).map(([id, m]) => ['relay', id, m] as const),
    ...Object.entries(projects).map(([id, p]) => ['project', id, p] as const),
    ...(qa?.requests ?? []).map((r) => ['request', r.id, r] as const),
    ...Object.entries(qa?.marks ?? {}).map(([id, m]) => ['mark', id, m] as const),
    ...schedule.map((id) => ['plan', id, true] as const),
    ...contests.items.map((c) => ['contest', c.id, Object.fromEntries(Object.entries(c).filter(([k]) => !PRIVATE.includes(k)))] as const),
    ...contests.done.map((id) => ['contest-done', id, true] as const),
    ...contests.removed.map((id) => ['contest-removed', id, true] as const),
    ...(acting === undefined ? [] : [['acting', 'now', { on: acting }] as const]),
    ...(mode ? [['mode', 'now', { id: mode }] as const] : []),
    ...ownApps.map((a) => ['app', a.id, a] as const),
    ...legal.map((id) => ['legal', id, true] as const),
    ...(handoff ? [['handoff', 'now', handoff] as const] : []),
    ...(personal && Object.keys(personal).length ? [['personal', 'now', personal] as const] : []),
  ]
  return Object.fromEntries(rows.map(([kind, id, value]) => [`${kind}:${id}`, stable(value)]))
}

/** 마지막으로 맞춘 뒤에 이 브라우저에서 고치거나 지운 항목 */
export const pending = (base: Items, local: Items): Change[] => [
  ...Object.entries(local).filter(([key, value]) => base[key] !== value),
  ...Object.keys(base).filter((key) => !(key in local)).map((key): Change => [key, null]),
]

const MAX_BYTES = 28_000
/** 서버가 받는 크기(32KB)를 넘지 않게 앞에서부터 담는다. 남은 것은 다음 번에 간다. */
export function portion(changes: Change[]): Change[] {
  let size = 0
  return changes.filter((change, i) => (size += new TextEncoder().encode(JSON.stringify(change)).length) <= MAX_BYTES || i === 0)
}

/** 서버가 준 항목을 그대로 받을 것과, 이 브라우저에서도 다르게 고쳐 대표가 골라야 할 것으로 나눈다. */
export function compare(base: Items, sent: Change[], local: Items, rows: Change[]) {
  const mailed = new Map(sent)
  const apply: Change[] = []
  const clash: Change[] = []
  for (const [key, value] of rows) {
    const mine = local[key] ?? null
    if (mine === value || mailed.get(key) === value) continue // 이미 같거나, 보낸 뒤에 또 고친 것이라 다음 번에 간다.
    ;(mine === (base[key] ?? null) ? apply : clash).push([key, value])
  }
  return { apply, clash }
}

/** 서버의 항목을 상태에 넣고 바뀐 키만 돌려준다. 형식이 맞지 않으면 던진다. */
export function merge(state: State, changes: Change[]): Partial<State> {
  const items = new Map<string, string>(Object.entries(flatten(state)))
  for (const [key, value] of changes) value === null ? items.delete(key) : items.set(key, value)
  const of = (kind: Kind) => [...items].flatMap(([key, value]) => (kindOf(key) === kind ? [[key.slice(kind.length + 1), JSON.parse(value)] as const] : []))
  const ids = (kind: Kind) => of(kind).map(([id]) => id)
  const values = (kind: Kind) => of(kind).map(([, value]) => value)
  const own = (id: string) => Object.entries(state.contests.items.find((c) => c.id === id) ?? {}).filter(([k]) => PRIVATE.includes(k))
  const next: Partial<State> = {
    commands: values('command').sort((a, b) => Date.parse(a.at) - Date.parse(b.at)),
    reports: values('report'),
    projects: Object.fromEntries(of('project')),
    qa: { requests: values('request'), marks: Object.fromEntries(of('mark')) },
    schedule: ids('plan'),
    contests: { items: of('contest').map(([id, c]) => ({ memo: '', ...Object.fromEntries(own(id)), ...c })), done: ids('contest-done'), removed: ids('contest-removed') },
    acting: values('acting')[0]?.on,
    mode: values('mode')[0]?.id,
    ownApps: values('app'),
    legal: ids('legal'),
    relay: Object.fromEntries(of('relay')),
    handoff: values('handoff')[0],
    personal: values('personal')[0] ?? {},
  }
  const keys = [...new Set(changes.map(([key]) => KINDS[kindOf(key)]))]
  if (!keys.every((key) => isValid(key, next[key]))) throw new Error('invalid')
  return Object.fromEntries(keys.map((key) => [key, next[key]]))
}

/** 서버와 마지막으로 맞춘 번호와 그때의 항목. 없거나 손상되면 처음 연결하는 것과 같다. */
export function loadSync(): { rev: number; base: Items } {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(SYNC) ?? 'null')
    if (isRecord(saved) && Number.isInteger(saved.rev) && isRecord(saved.base) && isChanges(Object.entries(saved.base))) return saved as { rev: number; base: Items }
  } catch {
    // 아래의 빈 값으로 연다.
  }
  return { rev: 0, base: {} }
}

export interface LiveEvent {
  id: string
  /** 서버가 받은 시각(ISO) */
  at: string
  repo: string
  kind: 'pr' | 'merge' | 'test' | 'deploy'
  title: string
  state: string
  url: string
}
export interface LiveCheck {
  id: string
  /** HTTP 상태 코드. 0은 응답이 없는 것이다. */
  status: number
  at: string
}
/** 연결 코드를 만든 AI와 마지막으로 다녀간 시각 */
export type LiveAgent = Heartbeat
/** 지금 총괄. auto가 꺼져 있으면 CEO가 acting을 고정한 것이다. 전환은 최근 것부터 열 건까지 온다. */
export interface LiveActing {
  acting: LeadId
  auto: boolean
  transitions: Transition[]
}
export const readActing = ({ acting, auto, transitions }: Record<string, unknown>): LiveActing | null =>
  isLead(acting) && typeof auto === 'boolean' && Array.isArray(transitions) && transitions.every(isTransition) ? { acting, auto, transitions } : null
export interface LiveReply extends LiveActing {
  rev: number
  at: string
  items: Change[]
  events: LiveEvent[]
  agents: LiveAgent[]
  checks: LiveCheck[]
  /** 브라우저가 마지막으로 KV에 동기화한 시각. 없으면 null */
  updatedAt: string | null
  freshness: UnitFreshness
  /** v2.26.0 3색 자율 판단 정책·최근 실제 판단(기본 10건)·요약. 서버가 없으면 null */
  autonomy?: LiveAutonomy | null
}
/** 총괄을 읽지 못하면 duty가 null이고, 화면이 운영 모드를 따른다. */
type Received = Omit<LiveReply, keyof LiveActing> & { duty: LiveActing | null }
/** 접속을 확인하는 앱. 이 화면은 열렸으면 접속된 것이라 뺀다. */
export const WATCHED = APPS.filter((a) => a.id !== 'ceo-hq')

const ERRORS: Record<string, string> = {
  unauthorized: UNAUTHORIZED,
  rate_limited: '요청이 많아 잠시 막혔습니다. 잠시 뒤에 다시 받습니다',
  secret_in_body: '보내는 내용에 CEO 토큰이 들어 있어 저장하지 않았습니다. 그 지시나 일정을 지워 주세요',
  not_found: '지시가 아직 서버에 없습니다. 잠시 뒤에 다시 눌러 주세요',
  already_taken: '이미 보낸 지시입니다. 결과를 기다려 주세요',
  gemini_missing: 'Gemini 키가 아직 없습니다. README의 ‘GPT 검수와 Gemini 조사’ 순서를 따라 주세요',
  review_failed: 'GPT 검수를 받지 못했습니다. 오늘의 무료 사용량을 다 썼을 수 있으니 나중에 다시 눌러 주세요',
  db_missing: '서버 DB가 아직 없습니다. README의 ‘실시간 연결’ 순서를 따라 주세요',
}
/** 실패하면 화면에 보일 글을 준다. denied는 로그인이 풀린 것이다. */
type Answer<T> = { data: T; error?: undefined; denied?: undefined } | { data?: undefined; error: string; denied?: boolean }
async function post(path: string, token: string, body: object, wait = 10_000): Promise<Answer<Record<string, unknown>>> {
  try {
    const response = await fetch(`/api/${path}`, {
      method: 'POST',
      signal: AbortSignal.timeout(wait),
      headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
      body: JSON.stringify(body),
    })
    const data: unknown = await response.json()
    if (isRecord(data)) {
      if (Object.hasOwn(ERRORS, String(data.error))) return { error: ERRORS[String(data.error)], denied: response.status === 401 }
      if (data.error) return { error: `서버가 요청을 받지 않았습니다(${response.status})` }
      if (response.ok) return { data }
    }
  } catch {
    // 연결 실패, 시간 초과, JSON이 아닌 응답
  }
  return { error: '서버에 연결하지 못했습니다' }
}
/** 고친 항목을 올리고 그동안 바뀐 것을 받는다. */
export async function exchange(token: string, since: number, changes: Change[]): Promise<Answer<Received>> {
  const reply = await post('live', token, { since, changes })
  if (!reply.data) return reply
  const { rev, items, events, agents, checks } = reply.data
  return Number.isInteger(rev) && isChanges(items) && [events, agents, checks].every(Array.isArray)
    ? { data: { ...(reply.data as unknown as LiveReply), duty: readActing(reply.data), autonomy: readLiveAutonomy(reply.data.autonomy) } }
    : { error: '서버에 연결하지 못했습니다' }
}
/** AI의 연결 코드(또는 MCP 키)를 새로 만들거나(on) 끊는다. 만든 코드는 이 답에만 있다. */
export const agentKey = (token: string, ai: AssistantId, on: boolean) => post('agent/key', token, { ai, on })
/** 총괄을 한 AI로 고정하거나, null로 풀어 자동 복귀로 되돌린다. */
/** 총괄이 부탁한 대로인지. null은 자동 교대다. */
export const isPinned = ({ acting, auto }: LiveActing, ai: LeadId | null) => (ai ? !auto && acting === ai : auto)
export const pinActing = (token: string, ai: LeadId | null) => post('agent/acting', token, { ai })
/** 서버에 GPT 검수(review)나 Gemini 조사(research)를 맡긴다. 검수는 답을 받을 때까지 기다린다. */
export const helper = (token: string, path: 'review' | 'research', body: { id: string; text?: string }) => post(path, token, body, 30_000)
