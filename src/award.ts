// 출품작의 수상 가능성. 화면의 확률·약점·액션은 모두 여기에서만 가져온다. 2026-12-26에 정한 자체 추정이고 주최 쪽이 낸 값이 아니다.
import { closing } from './ops'

/** 추정 구간의 아래와 위(%) */
export type Range = readonly [low: number, high: number]
export const rangeText = ([low, high]: Range) => `${low}~${high}%`
/** 확률을 적는 자리마다 함께 적는다. */
export const ESTIMATE = '자체 추정 · 공식 확률 아님'

export const TIERS = [1, 2, 3] as const
export interface Award {
  id: string
  name: string
  /** 검수 항목 하나에 출품작이 둘일 때 서로를 가르는 이름 */
  tag?: string
  tier: (typeof TIERS)[number]
  /** 입상 추정 */
  odds: Range
  /** 본선 추정 */
  finals?: Range
  /** 짝(A+B)과 함께 냈을 때의 입상 추정 */
  both?: Range
  score?: string
  /** 마감(KST). 시각이 없으면 그날 23:59까지다. */
  at?: string
  /** 검수 큐(QA_QUEUE)의 항목 id. 없으면 같은 id로 [검수 요청]이 들어온 것을 찾는다. */
  itemId?: string
  /** 공모전 화면(CONTESTS)의 id */
  contestId?: string
  /** 출전 후보(CANDIDATES)의 이름 */
  candidate?: string
  /** 이미 제출한 것의 상태 */
  submitted?: string
  weak: string
  action: string
}

const BOTH: Range = [14, 25]
export const AWARDS: Award[] = [
  { id: 'lovefruit-a', name: '사랑의열매 A 「복지 누락 영수증」', tag: 'A', tier: 1, odds: [10, 20], both: BOTH, score: '모의 82/100', at: '2027-01-15', itemId: 'lovefruit-ab', candidate: '사랑의열매 A·B', weak: '서명 사진 미첨부', action: `B 동시 응모(${rangeText(BOTH)}) + 서명 사진 1장 즉시 제출` },
  { id: 'lovefruit-b', name: '사랑의열매 B 「수면 부채 상환소」', tag: 'B', tier: 1, odds: [8, 15], both: BOTH, score: '모의 80/100', at: '2027-01-15', itemId: 'lovefruit-ab', candidate: '사랑의열매 A·B', weak: '서명 사진 미첨부', action: `A와 동일 서명 사진 첨부(A와 동시 응모 시 ${rangeText(BOTH)})` },
  { id: 'cell-scientist', name: 'Cell-Scientist v3', tier: 1, odds: [8, 15], score: '모의 84.5/100', at: '2027-01-07T18:00', itemId: 'cell-scientist-v3', contestId: 'cell-scientist', weak: '익명 팀명·소속 승인 미완', action: '팀명 확정 + 승인 후 최종 제출' },
  { id: 'orbit-scientist', name: 'Orbit-Scientist', tier: 1, odds: [7, 14], score: '모의 83.5/100', at: '2027-01-07T18:00', itemId: 'orbit-scientist', candidate: 'Orbit-Scientist', weak: 'Track 2 공개 예비안(소속 승인 확인 필요)', action: '승인 나면 Cell 대신 또는 병행 판단' },
  { id: 'sangju', name: '상주 삼백야(三白夜) v3', tier: 1, odds: [5, 12], at: '2027-01-15T18:00', itemId: 'sangju-v3', contestId: 'sangju', weak: '서식 1/4/5/6 확인·손글씨 서명 미첨부', action: '18만→12만 현실화 완료, 서명 사진만 추가' },
  { id: 'daesung-ad', name: '대성 AI 광고 4편 (D v2 · C v1 · A v4 · B v3)', tier: 2, odds: [4, 8], finals: [18, 28], score: '모의 D v2 81.8 · C v1 81.5 · A v4 77.8 · B v3 76.8', at: '2027-01-17', itemId: 'daesung-ad', contestId: 'daesung-ad', weak: '청취 미확인 · 상업적 약관 확인 남음(A v4 AI 고지 2.1초 · D v2 AI 비율 82.4%)', action: '청취·약관 확인 후 4편 동시 출품(공식 Google Form 확보)' },
  { id: 'safelease', name: 'SafeLease × 첫선', tier: 3, odds: [3, 7], submitted: '제출 완료·심사 대기', weak: '공식 사례 인용 동의 메일 미회신', action: '수정본 8cd0c05 배포·라이브 3항목 검증 완료, 인용 동의 회신 + 투표/반응 관리' },
  { id: 'yuncho', name: '스토리리그 《윤초》 v2', tier: 2, odds: [2, 5], at: '2027-01-30', itemId: 'yuncho-v2', candidate: '스토리리그 AI 예고편 《윤초》', weak: 'S09·S12 재롤 필요(Flow 크레딧 12/26 17:14 갱신)', action: '재롤 후 예고편 완성' },
  { id: 'genrank', name: 'GenRank 「동네 호명부」', tier: 3, odds: [1, 3], score: '6차 47.5/80 · 164위/225 · 5차 49.5→47.5', submitted: '6차 제출 완료 · Tier 3 종료', contestId: 'genrank', weak: '독창성 0.0 고착', action: 'Tier 3 종료 — 추가 재제출 중단' },
]
/** entries편을 함께 냈을 때 하나라도 입상할 추정. 이미 제출한 것은 세지 않는다. */
export const OVERALL = { entries: 7, odds: [39, 54] as Range }

/** 검수 큐에서 짝이 되는 항목의 id */
export const queueId = ({ itemId, id }: Award) => itemId ?? id
/** 검수 항목 하나에 든 출품작. 없으면 빈 목록이다. */
export const awardsOf = (itemId: string) => AWARDS.filter((a) => queueId(a) === itemId)

/** Tier마다 편수와 추정 구간의 양 끝 */
export const tierMix = TIERS.map((tier) => {
  const odds = AWARDS.filter((a) => a.tier === tier).map((a) => a.odds)
  return { tier, count: odds.length, odds: [Math.min(...odds.map(([low]) => low)), Math.max(...odds.map(([, high]) => high))] as Range }
})

export type AwardSort = 'odds' | 'due' | 'tier'
type Compare = (a: Award, b: Award) => number
const byOdds: Compare = (a, b) => b.odds[1] - a.odds[1] || b.odds[0] - a.odds[0] || a.name.localeCompare(b.name, 'ko')
const due = ({ at }: Award) => (at ? closing(at) : '9999') // 마감이 없으면 맨 뒤
const ORDER: Record<AwardSort, Compare> = {
  odds: byOdds,
  due: (a, b) => due(a).localeCompare(due(b)) || byOdds(a, b),
  tier: (a, b) => a.tier - b.tier || byOdds(a, b),
}
export const sortAwards = (by: AwardSort) => [...AWARDS].sort(ORDER[by])
