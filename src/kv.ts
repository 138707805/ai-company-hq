import { isRecord } from './logic'

/** KV 연결 상태. 토큰은 이 값(React 메모리)에만 두고 저장하거나 내보내지 않는다. */
export interface Kv {
  connected: boolean
  token: string
}
export const OFFLINE = 'KV가 연결되지 않아 로컬 모드로 동작합니다'

export type Reply = { data: Record<string, unknown>; error?: undefined } | { data?: undefined; error: string }

/**
 * 같은 오리진의 /api만 부르고, 버튼을 눌렀을 때만 쓴다.
 * 함수가 없는 정적 호스팅은 404나 index.html을 주므로 JSON이 아니면 미연결로 본다.
 */
export async function api(path: 'state' | 'osint' | 'command', token?: string, body?: object): Promise<Reply> {
  try {
    const response = await fetch(`/api/${path}`, {
      signal: AbortSignal.timeout(10_000),
      ...(body && { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify(body) }),
    })
    const data: unknown = await response.json()
    if (response.status === 401) return { error: 'CEO 토큰이 맞지 않습니다. 보안센터의 KV 카드에서 다시 입력해 주세요' }
    if (response.status === 429) return { error: '요청이 많아 잠시 막혔습니다. 1분 뒤에 다시 해 주세요' }
    if (isRecord(data) && data.configured === true) return { data }
    if (isRecord(data) && data.configured !== false && !response.ok) return { error: `KV가 요청을 받지 않았습니다(${response.status})` }
  } catch {
    // 연결 실패, 시간 초과, JSON이 아닌 응답은 모두 미연결이다.
  }
  return { error: OFFLINE }
}
