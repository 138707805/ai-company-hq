import { isRecord } from './logic'

/** 로그인과 KV 연결 상태. 로그인은 화면이 읽을 수 없는 쿠키로 남으므로 token은 늘 비어 있다. */
export interface Kv {
  /** 마지막으로 부른 서버와 KV가 답했다. */
  connected: boolean
  token: string
  /** 30일 로그인 쿠키가 있다. 오프라인이면 connected 없이 이것만 남는다. */
  session?: boolean
  /** 로그인이 끝나는 시각(ISO) */
  expiresAt?: string
}
export const SIGNED_OUT: Kv = { connected: false, token: '', session: false, expiresAt: undefined }
export const OFFLINE = 'KV가 연결되지 않아 로컬 모드로 동작합니다'
export const UNAUTHORIZED = '로그인이 필요합니다. CEO 토큰으로 로그인해 주세요'
const WRONG_TOKEN = 'CEO 토큰이 맞지 않습니다. 다시 확인해 주세요'
export const BUSY = '요청이 많아 잠시 막혔습니다. 1분 뒤에 다시 해 주세요'

export type Reply = { data: Record<string, unknown>; error?: undefined } | { data?: undefined; error: string }

/** 서버를 부른 결과로 연결 표시를 어떻게 바꿀지. 401이면 로그인이 풀린 것이다. */
export const linkAfter = (error?: string): Partial<Kv> => (error === UNAUTHORIZED ? SIGNED_OUT : error === OFFLINE ? { connected: false } : error ? {} : { connected: true })
/** 로그인했는지. 연결이 잠깐 끊겨도 토큰을 다시 묻지 않는다. */
export const signedIn = ({ connected, session }: Kv) => connected || Boolean(session)

const DAY = 86_400_000
export function loginLabel(expiresAt: string | undefined, now: number) {
  const left = Date.parse(expiresAt ?? '') - now
  return `로그인됨 (${left < DAY ? '1일 미만 남음' : left <= 29 * DAY ? `${Math.ceil(left / DAY)}일 남음` : '30일 유지'})`
}

export interface Session {
  authenticated: boolean
  expiresAt?: string
  /** 서버에 배포된 앱의 버전 */
  version?: string
}
/** 토큰은 로그인할 때 본문으로 한 번만 보낸다. 그 뒤로는 브라우저가 쿠키를 붙인다. */
async function auth(path: 'login' | 'logout' | 'session', body?: object): Promise<{ data: Session; error?: undefined } | { data?: undefined; error: string }> {
  try {
    const response = await fetch(`/api/auth/${path}`, {
      signal: AbortSignal.timeout(10_000),
      ...(body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
    })
    const data: unknown = await response.json()
    if (response.status === 401) return { error: WRONG_TOKEN }
    if (response.status === 429) return { error: BUSY }
    if (response.ok && isRecord(data) && typeof data.authenticated === 'boolean') return { data: data as unknown as Session }
  } catch {
    // 연결 실패, 시간 초과, JSON이 아닌 응답은 모두 미연결이다.
  }
  return { error: OFFLINE }
}
export const login = (token: string) => auth('login', { token })
export const logout = () => auth('logout', {})
export const session = () => auth('session')

type Path = 'state' | 'osint' | 'command' | 'chat' | 'providers' | 'proposals' | 'handover' | 'repos' | 'repos?refresh=1' | 'relay' | 'relay?status=unread&limit=50' | 'relay?limit=50&status=all' | `relay/${string}` | 'kakao/callback' | 'commands?limit=5' | 'commands?pending=1' | 'commands?pending=1&limit=20&action=instruct' | 'commands?status=done&limit=100' | 'commands?action=instruct&limit=5' | 'commands?action=instruct&limit=60' | 'commands?action=instruct&limit=100' | 'commands?limit=100' | 'ask' | 'agent/auto-triage' | 'autonomy/triage' | 'duties' | 'autonomy/logs?includeTest=1' | `push/${'public-key' | 'status' | 'subscribe' | 'send'}`
/**
 * 같은 오리진의 /api만 부른다. 버튼을 눌렀을 때와, 로그인한 채로 홈이나 보안실을 열었을 때만 쓴다. body가 있으면 POST(또는 method), 없으면 GET이다. 로그인했으면 token을 비워 쿠키로 부른다.
 * 함수가 없는 정적 호스팅은 404나 index.html을 주므로 JSON이 아니면 미연결로 본다.
 */
export async function api(path: Path | 'volunteer', token?: string, body?: object, method: 'POST' | 'DELETE' | 'PATCH' = 'POST'): Promise<Reply> {
  try {
    const response = await fetch(`/api/${path}`, {
      signal: AbortSignal.timeout(path === 'agent/auto-triage' ? 20_000 : path === 'autonomy/triage' ? 25_000 : path === 'chat' ? 20_000 : 10_000), // 자동 대행은 무료 AI 둘을 8초씩, 자율 판단·채팅·긴급 1차 분류는 무료 AI 체인을 기다릴 수 있다.
      headers: { ...(token && { Authorization: `Bearer ${token}` }), ...(body && { 'Content-Type': 'application/json' }) },
      ...(body && { method, body: JSON.stringify(body) }),
    })
    const data: unknown = await response.json()
    if (response.status === 401) return { error: UNAUTHORIZED }
    if (response.status === 429) return { error: BUSY }
    if (isRecord(data) && data.error === 'secret_in_body') return { error: '보내는 내용에 CEO 토큰이 들어 있어 저장하지 않았습니다. 지우고 다시 해 주세요' }
    if (isRecord(data) && data.error === 'too_many_devices') return { error: '알림은 10대까지 켤 수 있습니다. 쓰지 않는 기기에서 먼저 꺼 주세요' }
    if (isRecord(data) && (data.configured === true || (data.configured === false && path.startsWith('push/')))) return { data } // 알림의 configured는 KV가 아니라 VAPID 키가 있는지다.
    if (isRecord(data) && data.configured !== false && !response.ok) return { error: `KV가 요청을 받지 않았습니다(${response.status})` }
  } catch {
    // 연결 실패, 시간 초과, JSON이 아닌 응답은 모두 미연결이다.
  }
  return { error: OFFLINE }
}

export interface Assist {
  text: string
  /** 누가 무엇을 보고 쓴 글인지 */
  by: string
}
/** 서버가 준 AI 조언이나 규칙 기반 요약. 화면에는 글자로만 보여 준다. */
export function assistOf(data?: Record<string, unknown>): Assist | undefined {
  const assist = data?.assist
  if (!isRecord(assist) || typeof assist.text !== 'string') return
  return { text: assist.text, by: `${typeof assist.model === 'string' ? `Workers AI ${assist.model}` : '규칙 기반 요약'} · 마지막으로 동기화한 현황 기준` }
}
