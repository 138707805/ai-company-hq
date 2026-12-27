// 연결 진단 카드에 적을 말. 화면(views/Diagnosis.tsx)이 이미 받은 값만으로 계산하고, 서버를 부르는 일은 useLive.ts가 한다.
import { signalLeft } from './acting'
import type { LeadId } from './agents'
import { APPS } from './data'
import type { LiveAgent, LiveEvent } from './live'

/** 한 번 부른 결과. ms는 화면에서 잰 어림값이다. */
export interface Probe {
  ok: boolean
  ms: number
  error?: string
}
/** live는 폴링이든 진단이든 마지막 응답이고, kv는 [진단 다시 돌리기]를 눌렀을 때만 있다. */
export interface Probes {
  live?: Probe
  kv?: Probe & { updatedAt?: string }
}

/** 등록할 웹훅 주소. 미리보기나 로컬이 아니라 실제 배포 주소를 적는다. */
export const WEBHOOK_URL = `${APPS.find((a) => a.id === 'ceo-hq')!.live.replace(/\/$/, '')}/api/github`
export const NO_EVENT = '아직 받은 소식 없음 — 웹훅 미등록일 수 있음'

/** 저장소 상태. on이 false면 아직 연결하지 않은 것이다. */
export const storeLabel = (on: boolean, probe?: Probe) => (!on ? '연결 필요' : probe?.ok ? '정상' : '확인 필요')

/** 신호가 끊긴 것으로 보기까지 남은 시간. ‘12분 34초 남음’ */
export function ttlLabel(left: number | null): string {
  if (left === null) return '신호 없음'
  if (left < 0) return '신호 끊김'
  const seconds = Math.floor(left / 1000)
  return `${Math.floor(seconds / 60)}분 ${seconds % 60}초 남음`
}
export function signalOf(id: LeadId, agents: LiveAgent[], now: number): { label: string; seen: string | null; alive: boolean } {
  const agent = agents.find((a) => a.id === id)
  const left = signalLeft(agent?.seen, now)
  // GPT 닷츠는 연결 코드 대신 MCP OAuth로 붙으므로, 기록이 없으면 ‘연결 전’이라고 적는다.
  return { label: agent ? ttlLabel(left) : id === 'dots' ? '연결 전' : '코드 미발급', seen: agent?.seen ?? null, alive: left !== null && left >= 0 }
}

/** 아직 남은 설정. 둘 다 끝났으면 null이라 체크리스트를 그리지 않는다. */
export function setupOf(events: LiveEvent[], agents: LiveAgent[]): { webhook: boolean; agent: boolean } | null {
  const setup = { webhook: events.length > 0, agent: agents.length > 0 }
  return setup.webhook && setup.agent ? null : setup
}
