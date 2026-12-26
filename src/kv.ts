import { useCallback } from 'react'
import { isRecord } from './logic'

/** KV 연결 상태. 토큰은 이 값(React 메모리)에만 두고 저장하거나 내보내지 않는다. */
export interface Kv {
  connected: boolean
  token: string
}
export const OFFLINE = 'KV가 연결되지 않아 로컬 모드로 동작합니다'
export const UNAUTHORIZED = 'CEO 토큰이 맞지 않습니다. 보안실의 KV 카드에서 다시 입력해 주세요'
export const BUSY = '요청이 많아 잠시 막혔습니다. 1분 뒤에 다시 해 주세요'

export type Reply = { data: Record<string, unknown>; error?: undefined } | { data?: undefined; error: string }

/**
 * 같은 오리진의 /api만 부르고, 버튼을 눌렀을 때만 쓴다. body가 있으면 POST, 없으면 GET이다.
 * 함수가 없는 정적 호스팅은 404나 index.html을 주므로 JSON이 아니면 미연결로 본다.
 */
export async function api(path: 'state' | 'osint' | 'command' | 'commands?limit=100' | 'ask' | 'agent/auto-triage', token?: string, body?: object): Promise<Reply> {
  try {
    const response = await fetch(`/api/${path}`, {
      signal: AbortSignal.timeout(path === 'agent/auto-triage' ? 20_000 : 10_000), // 자동 대행은 서버가 무료 AI 둘을 8초씩 기다릴 수 있다.
      ...(token && { headers: { Authorization: `Bearer ${token}` } }),
      ...(body && { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify(body) }),
    })
    const data: unknown = await response.json()
    if (response.status === 401) return { error: UNAUTHORIZED }
    if (response.status === 429) return { error: BUSY }
    if (isRecord(data) && data.error === 'secret_in_body') return { error: '보내는 내용에 CEO 토큰이 들어 있어 저장하지 않았습니다. 지우고 다시 해 주세요' }
    if (isRecord(data) && data.configured === true) return { data }
    if (isRecord(data) && data.configured !== false && !response.ok) return { error: `KV가 요청을 받지 않았습니다(${response.status})` }
  } catch {
    // 연결 실패, 시간 초과, JSON이 아닌 응답은 모두 미연결이다.
  }
  return { error: OFFLINE }
}

/** 토큰 입력칸의 ref. value나 defaultValue로 주면 React가 토큰을 DOM 속성(outerHTML)에도 적으므로 칸의 값만 채운다. */
export const useTokenField = (token: string) =>
  useCallback((input: HTMLInputElement | null) => {
    if (input && input.value !== token) input.value = token
  }, [token])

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
