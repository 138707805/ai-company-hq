// v2.26.2 다음 지시 수거 예정 시각(예상). 피클 명령큐 감시기는 매시 :14 · :29 · :44 · :59(15분 주기)에 대기 지시를 수거한다.
import { kstMinute } from './logic'

export const PICKUP_EVERY_MS = 15 * 60_000
/** 감시기 수거 경계의 분 오프셋(매시 :14 · :29 · :44 · :59). */
export const PICKUP_OFFSET_MS = 14 * 60_000

export interface PickupEta {
  /** 다음 수거까지 남은 ms. 1분 미만이면 '곧 수거'다. */
  leftMs: number
  /** 예상 수거 시각(ms) */
  at: number
  /** 실제 감시기 경계(:14 · :29 · :44 · :59) 기준 */
  basis: 'boundary'
}

/**
 * v2.26.2 실제 15분 감시기 경계(:14 · :29 · :44 · :59) 중 지금 이후(또는 지금) 가장 가까운 경계.
 * 피클 heartbeat가 15분 넘게 지났을 때 옛 경계(:00 · :15 · :30 · :45)를 곧 수거로 잘못 보여 주던 것을 고쳐,
 * heartbeat와 상관없이 항상 경계 기준으로 계산한다.
 */
export function nextPickup(now: number, _seen?: string | null): PickupEta {
  const at = Math.ceil((now - PICKUP_OFFSET_MS) / PICKUP_EVERY_MS) * PICKUP_EVERY_MS + PICKUP_OFFSET_MS
  return { leftMs: Math.max(0, at - now), at, basis: 'boundary' }
}

const minutesLeft = (leftMs: number) => Math.ceil(leftMs / 60_000)
const hhmm = (at: number) => kstMinute(at).slice(11, 16)

/** '다음 수거 약 7분 후 (14:44 예상)' 또는 1분 미만이면 '다음 수거 곧 수거' */
export function pickupLabel(eta: PickupEta): string {
  if (eta.leftMs < 60_000) return '다음 수거 곧 수거'
  return `다음 수거 약 ${minutesLeft(eta.leftMs)}분 후 (${hhmm(eta.at)} 예상)`
}

/** 대기 지시 접수 말풍선에 붙이는 예상 완료 시간 안내 */
export const COMPLETION_ESTIMATE = '예상 완료: 단순 질문 1~3분 / 개발·제작 15~30분'

/** '수거 예상 14:44 (약 7분 후) · 예상 완료: 단순 질문 1~3분 / 개발·제작 15~30분' */
export function pickupEtaLine(now: number): string {
  const eta = nextPickup(now)
  const left = eta.leftMs < 60_000 ? '곧 수거' : `약 ${minutesLeft(eta.leftMs)}분 후`
  return `수거 예상 ${hhmm(eta.at)} (${left}) · ${COMPLETION_ESTIMATE}`
}
