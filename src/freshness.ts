// 손으로 적은 현황이 언제 것인지. 화면과 functions/api가 함께 쓰는 순수 계산이고, 서버에서 실제로 받은 ‘실시간’ 값에는 쓰지 않는다.
import { APPS_CHECKED } from './data'
import { deadlineMs } from './logic'
import { MEASURED } from './ops'

export const SNAPSHOT_STALE_MS = 24 * 3600 * 1000

export interface Freshness {
  /** 기준 날짜가 시작한 때(ms). `YYYY-MM-DD`는 한국 시간 그날 0시로 읽는다. */
  at: number
  ageMs: number
  stale: boolean
  label: '최신' | '갱신 필요'
}
/** 기준 날짜의 다음 날 0시(KST)부터 ‘갱신 필요’다. 읽을 수 없는 날짜도 믿지 않는다. */
export function freshnessOf(date: string, now: number): Freshness {
  const at = deadlineMs(`${date}T00:00`)
  const ageMs = now - at
  const stale = !(ageMs < SNAPSHOT_STALE_MS)
  return { at, ageMs, stale, label: stale ? '갱신 필요' : '최신' }
}

/** 손으로 적은 값이 있는 화면과 그 값을 확인한 날. 보안센터는 앱을 점검한 날을 따른다. */
const SNAPSHOTS = { overview: MEASURED, schedule: MEASURED, cost: MEASURED, contest: MEASURED, security: APPS_CHECKED, intel: MEASURED, legal: MEASURED } as const
type FreshId = keyof typeof SNAPSHOTS
export const measuredOf = (id: string): string => SNAPSHOTS[id as FreshId] ?? MEASURED

/** updatedAt은 브라우저가 마지막으로 KV에 동기화한 시각이다. 동기화해도 손으로 적은 값은 그대로라 stale에는 넣지 않는다. */
export type UnitFreshness = Record<FreshId, { measured: string; updatedAt: string | null; stale: boolean }>
export const unitFreshness = (now: number, updatedAt: string | null = null) =>
  Object.fromEntries(Object.entries(SNAPSHOTS).map(([id, measured]) => [id, { measured, updatedAt, stale: freshnessOf(measured, now).stale }])) as UnitFreshness
