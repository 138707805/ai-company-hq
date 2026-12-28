// v2.26.1 다음 지시 수거 예정 시각(예상). 피클 명령큐 감시기가 15분 간격으로 대기 지시를 수거한다.
import { kstMinute } from './logic'

export const PICKUP_EVERY_MS = 15 * 60_000

export interface PickupEta {
  /** 다음 수거까지 남은 ms. 1분 미만이면 '곧 수거'다. */
  leftMs: number
  /** 예상 수거 시각(ms) */
  at: number
  /** 피클의 마지막 신호(heartbeat=수거) 기준인지, 다음 15분 경계 기준인지 */
  basis: 'heartbeat' | 'boundary'
}

/**
 * 마지막 피클 신호가 있으면 그 뒤 15분을 다음 수거로 본다.
 * 없거나 이미 지났으면 다음 15분 경계로 추정한다(감시기가 멈췄을 수 있어 '예상'으로만 적는다).
 */
export function nextPickup(now: number, seen: string | null | undefined): PickupEta {
  const last = seen ? Date.parse(seen) : NaN
  if (Number.isFinite(last)) {
    const at = last + PICKUP_EVERY_MS
    if (at > now) return { leftMs: at - now, at, basis: 'heartbeat' }
  }
  const boundary = Math.ceil(now / PICKUP_EVERY_MS) * PICKUP_EVERY_MS
  return { leftMs: Math.max(0, boundary - now), at: boundary, basis: 'boundary' }
}

/** '다음 수거 약 7분 후 (14:52 예상)' 또는 1분 미만이면 '다음 수거 곧 수거' */
export function pickupLabel(eta: PickupEta): string {
  if (eta.leftMs < 60_000) return '다음 수거 곧 수거'
  const minutes = Math.ceil(eta.leftMs / 60_000)
  return `다음 수거 약 ${minutes}분 후 (${kstMinute(eta.at).slice(11, 16)} 예상)`
}
