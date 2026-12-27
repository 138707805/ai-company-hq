// 제안·개선함. 회사 운영에서 나온 제안과 개선점을 앱 안에서 모아, 대표가 채택·보류·완료로 바로 바꾼다.
// 화면(views/Proposals.tsx)과 서버(functions/api/hq.ts)가 함께 쓴다. 저장은 KV `hq:proposals`에 최대 40건.
import { cleanText, isRecord } from './logic'

export const PROPOSALS_KEY = 'hq:proposals'
export const MAX_PROPOSALS = 40
export const PROPOSAL_CATEGORIES = ['보안', '자동화', '품질/탈AI', '실익', '조직'] as const
export const PROPOSAL_STATUSES = ['제안', '채택', '보류', '완료'] as const
export const PROPOSAL_IMPACTS = ['높음', '보통'] as const
export type ProposalCategory = (typeof PROPOSAL_CATEGORIES)[number]
export type ProposalStatus = (typeof PROPOSAL_STATUSES)[number]
export type ProposalImpact = (typeof PROPOSAL_IMPACTS)[number]

export interface Proposal {
  id: string
  title: string
  category: ProposalCategory
  /** 맡을 부서·팀 */
  dept: string
  impact: ProposalImpact
  /** 0원 모드: 비용은 늘 0원이다. */
  cost: '0원'
  summary: string
  status: ProposalStatus
  createdAt: string
  updatedAt: string
}

export const isProposalCategory = (v: unknown): v is ProposalCategory => typeof v === 'string' && (PROPOSAL_CATEGORIES as readonly string[]).includes(v)
export const isProposalStatus = (v: unknown): v is ProposalStatus => typeof v === 'string' && (PROPOSAL_STATUSES as readonly string[]).includes(v)
export const isProposalImpact = (v: unknown): v is ProposalImpact => typeof v === 'string' && (PROPOSAL_IMPACTS as readonly string[]).includes(v)

/** KV에 저장하기 전과 화면에 그리기 전에 형식을 맞춘다. */
export function cleanProposal(value: unknown): Proposal | null {
  if (!isRecord(value)) return null
  const id = cleanText(value.id, 80)
  const title = cleanText(value.title, 120)
  if (!id || !title) return null
  const category = isProposalCategory(value.category) ? value.category : '조직'
  const impact = isProposalImpact(value.impact) ? value.impact : '보통'
  const status = isProposalStatus(value.status) ? value.status : '제안'
  const createdAt = typeof value.createdAt === 'string' && !Number.isNaN(Date.parse(value.createdAt)) ? value.createdAt : new Date(0).toISOString()
  const updatedAt = typeof value.updatedAt === 'string' && !Number.isNaN(Date.parse(value.updatedAt)) ? value.updatedAt : createdAt
  return {
    id,
    title,
    category,
    dept: cleanText(value.dept, 60) || '총괄 비서실',
    impact,
    cost: '0원',
    summary: cleanText(value.summary, 600),
    status,
    createdAt,
    updatedAt,
  }
}

/** 저장된 값에서 형식이 맞는 제안만 오래된 순으로, 최대 40건 남긴다. */
export function cleanProposals(value: unknown): Proposal[] {
  if (!Array.isArray(value)) return []
  const seen = new Set<string>()
  return value
    .map(cleanProposal)
    .filter((p): p is Proposal => p !== null && !seen.has(p.id) && Boolean(seen.add(p.id)))
    .slice(-MAX_PROPOSALS)
}

/** 실제 현황에 기반한 첫 제안. 과장·없는 일은 적지 않는다. KV가 비어 있을 때 이 목록에서 시작한다. */
export const SEED_PROPOSALS: Proposal[] = [
  {
    id: 'seed-private-repo',
    title: '공개 저장소(ai-company-hq) Private 전환 여부 결정 (P1-8)',
    category: '보안',
    dept: '보안실',
    impact: '높음',
    cost: '0원',
    summary: 'v2.19.0 감사 P1-8입니다. ai-company-hq 저장소가 지금 공개 상태라 소스·문서·테스트가 누구나 읽을 수 있습니다. 보안실 점검으로 공개돼도 되는 것과 아닌 것을 가른 뒤 저장소 Private 전환 여부를 대표가 결정합니다.',
    status: '제안',
    createdAt: '2026-12-27T08:02:00.000Z',
    updatedAt: '2026-12-27T08:02:00.000Z',
  },
  {
    id: 'seed-instant-trigger',
    title: '비서실 채팅 → 0원 즉시 실행 트리거 확대',
    category: '자동화',
    dept: '개발본부',
    impact: '높음',
    cost: '0원',
    summary: 'v2.20.0에서 채팅의 배포 앱 9곳 헬스 체크를 0원 서버가 바로 실행해 결과 말풍선을 돌려주고, 현황·제안 질문에는 제안 건수·AI 연결·검수실 대기·대기 지시를 실시간 컨텍스트로 답하게 했습니다. 지시는 15분 자동 수거 대기로 정직하게 안내하며, 즉시 실행할 수 있는 0원 점검을 더 늘립니다.',
    status: '완료',
    createdAt: '2026-12-27T08:02:00.000Z',
    updatedAt: '2026-12-27T08:25:00.000Z',
  },
  {
    id: 'seed-anti-ai-video',
    title: '영상·음성 탈AI 제10조 체크리스트 실전 적용 및 육성 더빙 안내',
    category: '품질/탈AI',
    dept: '검수실·탈AI·자연스러움 검수팀',
    impact: '높음',
    cost: '0원',
    summary: '제10조 탈AI 기준을 대성 AI 광고 4편·《윤초》 v2 같은 영상·음성 산출물 검수에 실제로 적용하고, 기계적인 TTS 대신 육성 더빙·자연스러운 억양·호흡을 안내합니다. 청취 확인 필요 항목은 귀로 확인한 뒤 판정합니다.',
    status: '제안',
    createdAt: '2026-12-27T08:02:00.000Z',
    updatedAt: '2026-12-27T08:02:00.000Z',
  },
  {
    id: 'seed-aside-oauth',
    title: '어사이드(Aside) MCP 최종 연결 및 24시간 OAuth 자동 갱신 UX',
    category: '자동화',
    dept: '총괄 비서실',
    impact: '보통',
    cost: '0원',
    summary: 'GPT 닷츠는 OAuth 2.1 + PKCE로 연결돼 있지만 어사이드는 아직 연동 준비됨 (미연결)입니다. 어사이드 Custom MCP 연결을 마치고, 24시간 액세스 토큰이 만료될 때 대표가 다시 승인하지 않아도 되도록 갱신 흐름을 안내합니다.',
    status: '제안',
    createdAt: '2026-12-27T08:02:00.000Z',
    updatedAt: '2026-12-27T08:02:00.000Z',
  },
]

export type ProposalCounts = Record<ProposalStatus, number>
export function proposalCounts(list: Proposal[]): ProposalCounts {
  const counts: ProposalCounts = { 제안: 0, 채택: 0, 보류: 0, 완료: 0 }
  for (const p of list) counts[p.status]++
  return counts
}
export const proposalSummary = (list: Proposal[]) => {
  const c = proposalCounts(list)
  return `제안 ${c.제안} · 채택 ${c.채택} · 보류 ${c.보류} · 완료 ${c.완료}`
}
