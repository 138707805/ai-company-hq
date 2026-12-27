// 공모전 최종 승인 게이트. 0원 모드와 승인 원칙을 항목마다 배지로 나눠 보여 준다.
// 0원 모드: 등록비·유료 크레딧이 드는 유료 공모전은 내지 않는다.
// 승인 원칙: 소속기관 승인이 필요한 공모전은 자동으로 제출하지 않고 대표 승인을 받는다.
import type { Contest } from './data'

export interface ContestGate {
  /** 0원 · 온라인 — 무료 온라인 공모전만 출전한다 */
  freeOnline: boolean
  /** 소속기관 승인 필수 · 자동 제출 금지 */
  workApproval: boolean
  /** 유료 불가 — 0원이 아니어서 출전하지 않는다 */
  paidBlocked: boolean
  /** 마감 임박 대리제출 대상 — 0원·온라인이고 소속기관 승인이 필요 없어 마감이 임박하면 알린 뒤 대리 제출한다 */
  proxyTarget: boolean
}

export const gateOf = (free: boolean, work: boolean): ContestGate => ({ freeOnline: free, workApproval: work, paidBlocked: !free, proxyTarget: free && !work })

/** 공모전 태그로 승인 게이트를 정한다. `0원`은 무료·온라인, `승인 필요`는 소속기관 승인 필수다. */
export const contestGate = (c: Pick<Contest, 'tags'>) => gateOf(c.tags.includes('0원'), c.tags.includes('승인 필요'))

/** 공모전 목록(CONTESTS)에 없는 Track 2 예비안 Orbit-Scientist — 무료 온라인이지만 소속기관 승인이 필요하다. */
export const TRACK2_GATE = gateOf(true, true)

export const GATE_LABEL = {
  freeOnline: '0원 · 온라인',
  workApproval: '소속기관 승인 필수 · 자동 제출 금지',
  paidBlocked: '유료 불가',
  proxyTarget: '마감 임박 대리제출 대상',
} as const
export type GateKey = keyof typeof GATE_LABEL
const TONE: Record<GateKey, string> = { freeOnline: 'on', workApproval: 'wait', paidBlocked: 'warn', proxyTarget: 'on' }
const KEYS = Object.keys(GATE_LABEL) as GateKey[]

export const gateList = (gate: ContestGate | null | undefined) => (gate ? KEYS.filter((k) => gate[k]).map((key) => ({ key, label: GATE_LABEL[key], tone: TONE[key] })) : [])

/** 공모전 카드·검수 항목·수상 목록·프로젝트 카드의 id에서 게이트를 찾는다. 모르는 항목은 null이다. */
const ALIAS: Record<string, string> = { 'cell-scientist-v3': 'cell-scientist', 'sangju-v3': 'sangju' }
export function gateFor(key: string | undefined, contests: Pick<Contest, 'id' | 'tags'>[]): ContestGate | null {
  if (!key) return null
  if (key === 'orbit-scientist') return TRACK2_GATE
  const contest = contests.find((c) => c.id === (ALIAS[key] ?? key))
  return contest ? contestGate(contest) : null
}
