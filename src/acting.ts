// 권한대행 서열과 자동 복귀. AI가 서버에 다녀간 시각(하트비트)만으로 지금 총괄을 정한다. 화면과 functions/api가 함께 쓴다.
import { RANKS, headOf, isLead, type AssistantId, type LeadId } from './agents'
import type { ModeId } from './data'
import { isRecord } from './logic'

/** 이만큼 신호가 없으면 끊긴 것으로 본다. 아래 함수들의 ttl로 바꿀 수 있다. */
export const HEARTBEAT_TTL_MS = 15 * 60_000
export interface Heartbeat {
  /** 다녀간 AI. MCP 전용 AI(aside)의 접속도 같은 표에 남지만, 서열(RANKS)에 있는 AI만 총괄 후보가 된다. */
  id: AssistantId
  /** 마지막으로 다녀간 시각(ISO). 아직 없으면 null */
  seen: string | null
}
export interface Duty {
  agents: readonly Heartbeat[]
  /** CEO가 고정한 AI. 있으면 신호와 상관없이 그 AI다. */
  manual?: LeadId | null
  mode?: ModeId
  now: number
  ttl?: number
}
/** failback은 상위 AI의 복귀, timeout은 하던 AI의 신호 끊김, manual_override는 CEO의 고정이다. */
export const REASONS = { failback: '자동 복귀', timeout: '신호 끊김', manual_override: '수동 고정' } as const
export type Reason = keyof typeof REASONS
export interface Transition {
  from: LeadId
  to: LeadId
  at: string
  reason: Reason
}
export const isTransition = (v: unknown): v is Transition => isRecord(v) && isLead(v.from) && isLead(v.to) && typeof v.at === 'string' && Object.hasOwn(REASONS, String(v.reason))

export const rankOf = (id: LeadId) => RANKS.find((a) => a.id === id)!.rank
/** 신호가 끊긴 것으로 보기까지 남은 시간(ms). 다녀간 적이 없으면 null, 끊겼으면 음수다. */
export const signalLeft = (seen: string | null | undefined, now: number, ttl = HEARTBEAT_TTL_MS) => (seen ? Date.parse(seen) + ttl - now : null)
const isAlive = (id: LeadId, { agents, now, ttl }: Duty) => (signalLeft(agents.find((a) => a.id === id)?.seen, now, ttl) ?? -1) >= 0

/** 지금 총괄: 고정한 AI, 없으면 신호가 살아 있는 가장 높은 순위, 아무도 없으면 운영 모드의 AI. */
export const actingOf = (duty: Duty): LeadId => duty.manual ?? RANKS.find((a) => isAlive(a.id, duty))?.id ?? headOf(duty.mode)

/** 총괄이 from에서 바뀐 까닭. */
export const reasonOf = (from: LeadId, to: LeadId, duty: Duty): Reason => (duty.manual === to ? 'manual_override' : rankOf(to) < rankOf(from) && isAlive(to, duty) ? 'failback' : 'timeout')

const TAKEOVER: Record<LeadId, ModeId> = { pickle: 'lead', claude: 'duet', muse: 'muse', dots: 'dots' }
/**
 * AI를 정하지 않은 지시를 나눌 때 따를 운영 모드. CEO가 고른 모드의 AI가 먼저이고, 고정했거나 그 AI의 신호가 끊겼을 때만 지금 총괄에 넘긴다.
 * 한 번도 연결하지 않은 AI는 끊긴 것이 아니다. 대표가 대화로 직접 일을 맡기는 중일 수 있어, 그 몫을 다른 AI에 말없이 넘기지 않는다.
 */
export function queueMode(duty: Duty): ModeId | undefined {
  const head = headOf(duty.mode)
  const lost = duty.agents.some((a) => a.id === head && a.seen) && !isAlive(head, duty)
  const to = duty.manual ?? (lost ? actingOf(duty) : head)
  return to === head ? duty.mode : TAKEOVER[to]
}
