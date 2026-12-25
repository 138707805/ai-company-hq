import { isRecord } from './logic'

/** KV 연결 상태. 토큰은 이 값(React 메모리)에만 두고 저장하거나 내보내지 않는다. */
export interface Kv {
  connected: boolean
  token: string
}
export const OFFLINE = 'KV가 연결되지 않아 로컬 모드로 동작합니다'

/** Claude 실행(functions/api/run.ts)에서만 나오는 오류 */
const RUN_ERRORS: Record<string, string> = {
  run_not_configured: 'Claude 실행 주소와 토큰이 서버에 없습니다. README의 ‘Claude로 실행’을 따라 넣어 주세요',
  already_run: '이미 실행을 요청한 지시입니다. Claude 앱의 작업 목록을 확인하고, 다시 시키려면 새 지시로 남겨 주세요',
  daily_limit: '오늘 실행 한도를 다 썼습니다. 내일 다시 하거나 비서 채팅용 복사를 써 주세요',
  run_unknown: '작업이 시작됐는지 확인하지 못했습니다. Claude 앱의 작업 목록을 먼저 확인해 주세요',
}

export type Reply = { data: Record<string, unknown>; error?: undefined } | { data?: undefined; error: string }

/**
 * 같은 오리진의 /api만 부르고, 버튼을 눌렀을 때만 쓴다.
 * 함수가 없는 정적 호스팅은 404나 index.html을 주므로 JSON이 아니면 미연결로 본다.
 */
export async function api(path: 'state' | 'osint' | 'command' | 'ask' | 'run', token?: string, body?: object): Promise<Reply> {
  try {
    const response = await fetch(`/api/${path}`, {
      signal: AbortSignal.timeout(10_000),
      ...(body && { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify(body) }),
    })
    const data: unknown = await response.json()
    if (response.status === 401) return { error: 'CEO 토큰이 맞지 않습니다. 보안센터의 KV 카드에서 다시 입력해 주세요' }
    if (response.status === 429) return { error: '요청이 많아 잠시 막혔습니다. 1분 뒤에 다시 해 주세요' }
    if (isRecord(data) && data.error === 'secret_in_body') return { error: '보내는 내용에 CEO 토큰이 들어 있어 저장하지 않았습니다. 지우고 다시 해 주세요' }
    if (isRecord(data) && data.error === 'run_refused') return { error: `Claude가 시작을 거절했습니다(${data.status}). 429면 시간당 한도, 400이면 꺼진 예약 작업, 그 밖에는 주소와 토큰을 확인해 주세요` }
    if (isRecord(data) && Object.hasOwn(RUN_ERRORS, String(data.error))) return { error: RUN_ERRORS[String(data.error)] }
    if (isRecord(data) && data.configured === true) return { data }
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
