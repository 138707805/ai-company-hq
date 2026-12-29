// 권한대행 서열과 자동 복귀. AI가 서버에 다녀간 시각(하트비트)만으로 지금 총괄을 정한다. 화면과 functions/api가 함께 쓴다.
import { RANKS, headOf, isLead, type AssistantId, type LeadId } from './agents'
import type { ModeId } from './data'
import { isRecord } from './logic'

/** 이만큼 신호가 없으면 끊긴 것으로 본다. 아래 함수들의 ttl로 바꿀 수 있다. */
export const HEARTBEAT_TTL_MS = 15 * 60_000
/** 자동 복귀가 방금 바뀐 총괄을 곧바로 되돌리는 핑퐁을 막는 쿨다운(v2.26.0). */
export const FAILOVER_COOLDOWN_MS = 5 * 60_000
/** 같은 전환이 아주 짧은 사이에 겹쳐 남지 않게 합치는 창(v2.26.0). */
export const TRANSITION_COALESCE_MS = 60_000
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
  /** 지금(전환 전) 총괄을 맡고 있는 AI. 아무도 신호가 없을 때 다음 순위로 내려가는 기준이다(v2.26.5). 없으면 운영 모드의 AI를 기준으로 본다. */
  prev?: LeadId | null
}
/** failback은 상위 AI의 복귀, timeout은 하던 AI의 신호 끊김, manual_override는 CEO의 고정이다. */
export const REASONS = { failback: '자동 복귀', timeout: '신호 끊김', manual_override: '수동 고정' } as const
export type Reason = keyof typeof REASONS
export type TransitionSource = 'real' | 'test'
export interface Transition {
  from: LeadId
  to: LeadId
  at: string
  reason: Reason
  /** 테스트·점검 전환이면 'test'. 화면은 기본으로 숨기고 ‘테스트 이력 보기’로만 보여 준다. */
  source?: TransitionSource
  /** 왜 바뀌었는지 한 줄 맥락(신호 경과·인계 업무 수) */
  detail?: string
}
export const isTransition = (v: unknown): v is Transition =>
  isRecord(v) &&
  isLead(v.from) &&
  isLead(v.to) &&
  typeof v.at === 'string' &&
  Object.hasOwn(REASONS, String(v.reason)) &&
  (v.source === undefined || v.source === null || v.source === 'real' || v.source === 'test') &&
  (v.detail === undefined || v.detail === null || (typeof v.detail === 'string' && v.detail.length <= 120))

export const rankOf = (id: LeadId) => RANKS.find((a) => a.id === id)!.rank
/** 신호가 끊긴 것으로 보기까지 남은 시간(ms). 다녀간 적이 없으면 null, 끊겼으면 음수다. */
export const signalLeft = (seen: string | null | undefined, now: number, ttl = HEARTBEAT_TTL_MS) => (seen ? Date.parse(seen) + ttl - now : null)
const isAlive = (id: LeadId, { agents, now, ttl }: Duty) => (signalLeft(agents.find((a) => a.id === id)?.seen, now, ttl) ?? -1) >= 0
/** 한 번이라도 다녀간 적이 있는지. 한 번도 연결하지 않은 AI는 끊긴 것이 아니다. */
const hasSeen = (id: LeadId, { agents }: Duty) => Boolean(agents.find((a) => a.id === id)?.seen)
/** 서열에서 바로 다음 순위. 마지막 순위(GPT 닷츠)면 없다. */
export const nextRankOf = (id: LeadId): LeadId | undefined => RANKS.find((a) => a.rank === rankOf(id) + 1)?.id

/**
 * 지금 총괄: 고정한 AI → 신호가 살아 있는 가장 높은 순위 → 운영 모드의 AI.
 * v2.26.5: 지금 맡은 AI(duty.prev)가 있고 아무도 신호가 없으면, 1순위로 되돌아가지 않고 서열 순서(피클→듀엣→뮤즈→닷츠)로
 * 다음 순위로 내려간다(마지막 순위 닷츠는 그대로 머문다). 예전에는 듀엣이 끊기면 신호 없는 피클로 돌아가 피클↔듀엣을 오갔다.
 * prev가 없거나 운영 모드의 AI가 한 번도 연결된 적 없으면 예전처럼 운영 모드의 AI를 따른다.
 */
export const actingOf = (duty: Duty): LeadId => {
  if (duty.manual) return duty.manual
  const alive = RANKS.find((a) => isAlive(a.id, duty))?.id
  if (alive) return alive
  const head = headOf(duty.mode)
  const prev = duty.prev ?? null
  if (!prev) return head
  // 운영 모드의 AI를 한 번도 연결한 적이 없으면(초기 상태) 운영 모드를 따른다.
  if (prev === head && !hasSeen(prev, duty)) return head
  // 여기까지 왔으면 신호가 살아 있는 AI가 없다. 지금 맡은 AI가 끊겼거나 이미 다음 순위로 내려와 있으므로 한 칸 내려간다(마지막 순위는 그대로).
  return nextRankOf(prev) ?? prev
}

/** 총괄이 from에서 바뀐 까닭. */
export const reasonOf = (from: LeadId, to: LeadId, duty: Duty): Reason => (duty.manual === to ? 'manual_override' : rankOf(to) < rankOf(from) && isAlive(to, duty) ? 'failback' : 'timeout')

const TAKEOVER: Record<LeadId, ModeId> = { pickle: 'lead', claude: 'duet', muse: 'muse', dots: 'dots' }
/**
 * AI를 정하지 않은 지시를 나눌 때 따를 운영 모드. CEO가 고른 모드의 AI가 먼저이고, 고정했거나 그 AI의 신호가 끊겼을 때만 지금 총괄에 넘긴다.
 * 한 번도 연결하지 않은 AI는 끊긴 것이 아니다. 대표가 대화로 직접 일을 맡기는 중일 수 있어, 그 몫을 다른 AI에 말없이 넘기지 않는다.
 */
export function queueMode(duty: Duty, settled?: LeadId): ModeId | undefined {
  const head = headOf(duty.mode)
  const lost = duty.agents.some((a) => a.id === head && a.seen) && !isAlive(head, duty)
  // settled는 방금 settle()가 정한 지금 총괄이다. 넘기면 한 번 더 내려가지 않고 그 AI를 따른다.
  const to = duty.manual ?? (lost ? (settled ?? actingOf(duty)) : head)
  return to === head ? duty.mode : TAKEOVER[to]
}

export interface LastTransition {
  from: LeadId
  to: LeadId
  at: string
  reason: Reason
}
export interface SwitchVerdict {
  /** 바꾸기 전 총괄 */
  from: LeadId
  /** 이번에 실제로 맡을 총괄 */
  acting: LeadId
  reason?: Reason
  /** 새 전환 기록을 남길지 */
  record: boolean
  /** 쿨다운 때문에 되돌리기를 참았는지 */
  suppressed?: 'cooldown'
}

/**
 * 방금 남은 전환(last)과 지금 신호(duty)를 보고 이번에 총괄을 바꿀지 정한다(v2.26.0 핑퐁 방지).
 * - 수동 고정·해제(force)는 CEO의 행동이므로 즉시 반영한다.
 * - 자동 복귀(failback)가 쿨다운(5분) 안에 되돌아오면 참는다. 단, 지금 맡은 AI의 신호가 실제로 끊겼으면(15분 경과)
 *   ‘진짜 끊김’이므로 참지 않는다.
 * - 신호 끊김(timeout)에 의한 승격은 항상 반영한다.
 */
export function nextTransition({ prev, candidate, last, duty, now, force = false }: { prev: LeadId; candidate: LeadId; last: LastTransition | null; duty: Duty; now: number; force?: boolean }): SwitchVerdict {
  if (candidate === prev) return { from: prev, acting: prev, record: false }
  const reason = reasonOf(prev, candidate, duty)
  if (reason === 'failback' && !force && last) {
    const at = Date.parse(last.at)
    const elapsed = now - at
    if (Number.isFinite(at) && elapsed >= 0 && elapsed < FAILOVER_COOLDOWN_MS && isAlive(prev, duty)) {
      return { from: prev, acting: prev, reason, record: false, suppressed: 'cooldown' }
    }
  }
  return { from: prev, acting: candidate, reason, record: true }
}

/** 같은 from>to·reason 전환이 60초 안에 겹친 것이 있으면 하나만 남긴다. 입력은 최신순. */
export function coalesceTransitions<T extends LastTransition>(list: T[]): T[] {
  const out: T[] = []
  for (const t of list) {
    const hit = out.find((k) => k.from === t.from && k.to === t.to && k.reason === t.reason && Math.abs(Date.parse(k.at) - Date.parse(t.at)) < TRANSITION_COALESCE_MS)
    if (!hit) out.push(t)
  }
  return out
}

/** 전환 한 줄에 붙일 맥락. 테스트·점검 전환은 화면에서 숨기므로 여기서도 테스트 표시를 붙이지 않는다. */
export function transitionDetail(reason: Reason, from: LeadId, to: LeadId, active: number): string {
  const carry = `인계 업무 ${Number.isFinite(active) && active > 0 ? active : 0}건`
  if (reason === 'manual_override') return `CEO 수동 고정 · ${carry}`
  if (reason === 'failback') return `${RANKS.find((a) => a.id === to)?.short ?? to} 신호 복귀 · ${carry}`
  return `${RANKS.find((a) => a.id === from)?.short ?? from} 신호 ${HEARTBEAT_TTL_MS / 60_000}분 경과 · ${carry}`
}
