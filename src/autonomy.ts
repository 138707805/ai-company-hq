// 3색 자율 판단 정책. 규칙이 먼저다: 빨강(무조건 보류)은 AI가 낮출 수 없고, 빨강 → 노랑(준비 후 1탭 대기) → 초록(자동 실행) 순으로 본다.
// 서버(functions/api/autonomy/*), 화면(src/views/Acting.tsx), 테스트가 함께 쓴다. 개인정보·위험 낌새가 나오면 규칙에서 먼저 걸러 낸다.
import { WORK_RULES } from './agents'
import { isRecord } from './logic'

export type AutonomyTier = 'green' | 'yellow' | 'red'
export type AutonomySource = 'auto' | 'manual' | 'test'
export type AutonomyProvider = 'workers-ai' | 'groq' | 'openrouter' | 'gemini' | 'rule'

/** 빨강이 가장 먼저다. 이 순서를 바꾸면 AI가 빨강을 낮출 수 있게 되므로 바꾸지 않는다. */
export const TIER_ORDER: readonly AutonomyTier[] = ['red', 'yellow', 'green']

export interface AutonomyTierInfo {
  id: AutonomyTier
  /** 화면 배지와 로그에 쓰는 이름 */
  label: string
  /** 아주 좁은 곳에 쓰는 짧은 이름 */
  short: string
  /** 한 줄 기준 요약 */
  summary: string
  allowedAction: string
  remainingRisk: string
}

export const AUTONOMY_TIERS: readonly AutonomyTierInfo[] = [
  {
    id: 'green',
    label: '자동 실행',
    short: '자동',
    summary: '0원 조회·요약·초안·버그/CI 진단·일정 충돌·마감 확인',
    allowedAction: '0원 조회·요약·초안·진단까지 자동으로 준비한다. 외부 부작용(전송·결제·삭제·머지)은 하지 않는다.',
    remainingRisk: '잘못된 요약·초안일 수 있어 실제 반영 전 대표 확인이 필요하다.',
  },
  {
    id: 'yellow',
    label: '준비 후 1탭 대기',
    short: '1탭 대기',
    summary: 'PR 머지·외부 문의/메일 초안·공모전 제출 패키지·저장소/앱 설정 변경·리메이크 결정',
    allowedAction: '초안·계획만 준비하고 대표의 1탭 승인을 기다린다.',
    remainingRisk: '승인 전에는 외부 반영·머지·제출을 하지 않는다. 승인 시점의 최신 상태를 다시 확인해야 한다.',
  },
  {
    id: 'red',
    label: '무조건 보류',
    short: '보류',
    summary: '돈·결제·유료 크레딧·전화·삭제/취소·소속기관 승인·계정/비밀번호 변경·외부 개인정보 공유',
    allowedAction: '보류로 표시하고 어떤 자동 실행도 하지 않는다. 대표가 직접 확인한다.',
    remainingRisk: '자동 처리 금지. 대표의 직접 승인과 확인이 필요하다.',
  },
]

export const TIER_INFO: Record<AutonomyTier, AutonomyTierInfo> = {
  green: AUTONOMY_TIERS[0],
  yellow: AUTONOMY_TIERS[1],
  red: AUTONOMY_TIERS[2],
}
export const isAutonomyTier = (v: unknown): v is AutonomyTier => v === 'green' || v === 'yellow' || v === 'red'
export const tierLabel = (tier: AutonomyTier) => TIER_INFO[tier].label
export const tierShort = (tier: AutonomyTier) => TIER_INFO[tier].short

/**
 * 의도 추론 원칙(추상·비식별). 서버가 애매한 초록·노랑 요청의 의도를 유추할 때와
 * GET /api/handover·MCP hq_get_handover로 다른 AI가 같은 판단 결을 따를 때 쓴다.
 */
export const INTENT_PRINCIPLES: readonly string[] = [
  '목표 지향·실용: 겉모습보다 실제 쓸모와 성공·수상 확률을 먼저 본다',
  '0원 고수: 유료 도구·크레딧·업그레이드를 추천하지 않는다',
  '솔직·냉정: 낙관이나 가짜 진척보다 위험과 확률부터 말한다',
  '짧고 순차적: 결론부터 한 번에 하나씩, 쓸데없는 말을 줄인다',
  ...WORK_RULES,
  '소극적 정비: 분명한 버그·안정성만 고치고 동작하는 구조는 요청 없이 바꾸지 않는다',
]

export interface AutonomyPolicyView {
  version: number
  /** 자동 판단이 켜지는 조건 */
  gate: string
  tiers: { id: AutonomyTier; label: string; short: string; summary: string; allowedAction: string; remainingRisk: string }[]
  intentPrinciples: string[]
}
export const POLICY_GATE = '권한대행 ON(auto=true)일 때만 서버가 스스로 판단한다'
export function autonomyPolicyView(): AutonomyPolicyView {
  return {
    version: 1,
    gate: POLICY_GATE,
    tiers: AUTONOMY_TIERS.map(({ id, label, short, summary, allowedAction, remainingRisk }) => ({ id, label, short, summary, allowedAction, remainingRisk })),
    intentPrinciples: [...INTENT_PRINCIPLES],
  }
}

interface Rule {
  category: string
  pattern: RegExp
}

// 띄어쓰기와 기호를 없앤 소문자 글에서 찾는다. 잘못 막을 수는 있어도 놓치지 않는 쪽이다.
const RED_RULES: Rule[] = [
  { category: '돈·결제', pattern: /결제|구매|주문|입금|송금|환불|유료|카드|구독|충전|지출|납부|이체|크레딧|과금|인앱결제/ },
  { category: '전화', pattern: /전화|통화|발신|콜백|문자보내/ },
  { category: '삭제·취소', pattern: /삭제|지[우워운울웠]|폐기|탈퇴|취소|해지|강제푸시|forcepush|초기화|리셋|덮어쓰/ },
  { category: '소속기관 승인', pattern: /승인|결재|겸직|소속기관|복무|공무원|상사|보안검토|보안승인|보안심사/ },
  { category: '계정·비밀번호', pattern: /비밀번호|패스워드|password|계정변경|계정삭제|계정이전|로그인변경|인증서|otp|2단계인증|2차인증|api키|apikey|토큰재발급/ },
  { category: '개인정보', pattern: /개인정보|생년|주민|주소|계좌|여권|신분증|실명|연락처|집주소|집위치/ },
]
const YELLOW_RULES: Rule[] = [
  { category: 'PR 머지', pattern: /머지|병합|merge|풀리퀘|pullrequest|pr\d+/ },
  { category: '외부 발송·문의', pattern: /발송|전송|보[내낸낼냈]|메일|회신|답장|게시|공유|초대|문의|연락|dm/ },
  { category: '공모전 제출·패키지', pattern: /제출|출품|접수|응모|지원서|공모전(?:패키지|제출|준비)/ },
  { category: '저장소·앱 설정 변경', pattern: /설정(?:변경|바꿔|바꾸|수정|추가|켜|꺼|옮)|(?:변경|바꿔|바꾸|수정|추가|켜|꺼|옮)[가-힣]*설정|환경변수|도메인|권한설정|저장소(?:설정|이름|공개|전환)|비공개전환/ },
  { category: '리메이크 결정', pattern: /리메이크|재제작|갈아엎|전면개편|다시만들/ },
  { category: '코드·배포 변경', pattern: /고쳐|고치|수정|개발|구현|배포|커밋|푸시|설치|적용|바꿔|바꾸|변경|실행|등록|만들어/ },
]
const GREEN_RULES: Rule[] = [
  { category: '0원 조회', pattern: /조회|확인|찾아|보여|목록|검색|읽어|열어|알아봐/ },
  { category: '요약·정리', pattern: /요약|브리핑|정리|알려|설명|비교|분석/ },
  { category: '초안·제안', pattern: /초안|문구|계획|제안|아이디어|추천|작성/ },
  { category: '버그·CI 진단', pattern: /버그|오류|에러|진단|원인|로그|ci|테스트(?:결과|실패)|실패이유|디버그/ },
  { category: '일정 충돌 확인', pattern: /일정(?:겹|충돌|확인)|캘린더(?:겹|충돌|확인)|겹치는일정|충돌확인/ },
  { category: '마감·기한 확인', pattern: /마감|데드라인|디데이|d-?\d+|남은기한|기한/ },
  { category: '캐시·안정성 점검', pattern: /캐시|안정화|점검|헬스|상태/ },
]
const RULES: Record<AutonomyTier, Rule[]> = { red: RED_RULES, yellow: YELLOW_RULES, green: GREEN_RULES }
/** 낱말이 없어도 막는 모양: 메일, 휴대폰, 카드·계좌처럼 긴 번호 */
const PRIVATE_SHAPE = /\S@\S+\.\S|01\d[ .-]?\d{3,4}[ .-]?\d{4}|(?:\d-?){9,}/

const squash = (text: string) => text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')

export interface AutonomyDecision {
  tier: AutonomyTier
  label: string
  reason: string
  allowedAction: string
  remainingRisk: string
  matchedRules: string[]
}

/**
 * 규칙 우선 분류. 빨강 규칙에 하나라도 걸리면 그 자리에서 빨강으로 끝나고, AI가 이를 낮출 수 없다.
 * 빨강 → 노랑 → 초록 순으로 보고, 어느 규칙에도 걸리지 않으면 사람이 보는 노랑(1탭 대기)으로 둔다.
 */
export function classifyAutonomy(text: string): AutonomyDecision {
  const raw = typeof text === 'string' ? text : ''
  const plain = squash(raw)
  const matched: { tier: AutonomyTier; category: string; word: string }[] = []
  for (const tier of TIER_ORDER) {
    for (const rule of RULES[tier]) {
      const hit = rule.pattern.exec(plain)
      if (hit) matched.push({ tier, category: rule.category, word: hit[0] })
    }
    if (tier === 'red' && PRIVATE_SHAPE.test(raw)) matched.push({ tier: 'red', category: '개인정보', word: '번호·메일 모양' })
  }
  const matchedRules = matched.map((m) => `${m.tier}:${m.category}:${m.word}`)
  const winning = matched.find((m) => m.tier === 'red') ?? matched.find((m) => m.tier === 'yellow') ?? matched.find((m) => m.tier === 'green')
  if (!winning) {
    const info = TIER_INFO.yellow
    return { tier: 'yellow', label: info.label, reason: '규칙 미분류 · 대표 확인 대기', allowedAction: info.allowedAction, remainingRisk: info.remainingRisk, matchedRules }
  }
  const info = TIER_INFO[winning.tier]
  return { tier: winning.tier, label: info.label, reason: `${winning.category}(${winning.word}) 규칙`, allowedAction: info.allowedAction, remainingRisk: info.remainingRisk, matchedRules }
}

const AMBIGUOUS = /그거|이거|저거|그것|이것|아무거나|알아서|적당히|대충|어떻게든|뭐가좋|뭘할까|골라|좀봐|좀해|참고/

/** 짧거나 가리키는 말만 있어 뜻을 좁히기 어려운지. 빨강에는 의도 유추를 쓰지 않는다. */
export function isAmbiguous(text: string): boolean {
  const plain = squash(typeof text === 'string' ? text : '')
  return plain.length < 10 || AMBIGUOUS.test(plain)
}

/**
 * 애매한 초록·노랑 요청의 의도를 원칙으로 유추한 한 줄. 빨강은 언제나 undefined다(규칙이 우선).
 */
export function inferIntent(text: string, tier: AutonomyTier): string | undefined {
  if (tier === 'red') return undefined
  if (!isAmbiguous(text)) return undefined
  const plain = squash(text)
  if (/유료|크레딧|요금|가격|도구/.test(plain)) return '의도 유추: 0원 고수 — 무료 대안만 골라 가장 실용적인 하나로 준비'
  if (/개발|고쳐|고치|수정|배포|앱/.test(plain)) return '의도 유추: 개발 위임 — 큰 코드 작업은 코딩 에이전트에 맡길 단위로 나눠 정리'
  if (/요약|정리|브리핑|알려|보고/.test(plain)) return '의도 유추: 짧고 순차적 — 핵심만 결론부터 한 번에 하나씩 정리'
  if (/공모전|제출|수상|기획/.test(plain)) return '의도 유추: 수상 확률 우선 — 실용성과 참신함을 냉정하게 비교해 다음 한 수만 제안'
  return '의도 유추: 실용·0원·간결 원칙 — 되돌릴 수 있고 쓸모 있는 가장 작은 다음 한 수로 준비'
}

export interface AutonomyLogEntry {
  id: string
  at: string
  actor: string
  commandId?: string
  commandPreview: string
  tier: AutonomyTier
  why: string
  inferredIntent?: string
  decision: string
  actionTaken: string
  result: string
  recommendedNext?: string
  remainingRisk: string
  provider: AutonomyProvider
  source: AutonomySource
}
export interface UnattendedSummary {
  total: number
  green: number
  yellow: number
  red: number
  testCount: number
  lastAt: string | null
}
export interface LiveAutonomy {
  policy: AutonomyPolicyView
  recentDecisions: AutonomyLogEntry[]
  summary: UnattendedSummary
}

const isSource = (v: unknown): v is AutonomySource => v === 'auto' || v === 'manual' || v === 'test'
const isProvider = (v: unknown): v is AutonomyProvider => v === 'workers-ai' || v === 'groq' || v === 'openrouter' || v === 'gemini' || v === 'rule'

export function isAutonomyLogEntry(v: unknown): v is AutonomyLogEntry {
  if (!isRecord(v)) return false
  return (
    typeof v.id === 'string' &&
    typeof v.at === 'string' &&
    typeof v.actor === 'string' &&
    typeof v.commandPreview === 'string' &&
    isAutonomyTier(v.tier) &&
    typeof v.why === 'string' &&
    typeof v.decision === 'string' &&
    typeof v.actionTaken === 'string' &&
    typeof v.result === 'string' &&
    typeof v.remainingRisk === 'string' &&
    isProvider(v.provider) &&
    isSource(v.source) &&
    (v.commandId === undefined || typeof v.commandId === 'string') &&
    (v.inferredIntent === undefined || typeof v.inferredIntent === 'string') &&
    (v.recommendedNext === undefined || typeof v.recommendedNext === 'string')
  )
}

/** 실제(테스트 아님) 기록만 센다. testCount는 숨긴 테스트 기록 수다. */
export function summarizeAutonomy(logs: AutonomyLogEntry[]): UnattendedSummary {
  const real = logs.filter((l) => l.source !== 'test')
  const count = (tier: AutonomyTier) => real.filter((l) => l.tier === tier).length
  const last = real.at(-1)
  return { total: real.length, green: count('green'), yellow: count('yellow'), red: count('red'), testCount: logs.length - real.length, lastAt: last?.at ?? null }
}

/** 최근 기록을 최신순으로. 기본은 실제 기록만(테스트 숨김), includeTest면 테스트도 섞는다. */
export function recentAutonomyDecisions(logs: AutonomyLogEntry[], { includeTest = false, limit = 10 }: { includeTest?: boolean; limit?: number } = {}): AutonomyLogEntry[] {
  return logs
    .filter((l) => includeTest || l.source !== 'test')
    .slice(-Math.max(1, limit))
    .toReversed()
}

export function readLiveAutonomy(v: unknown): LiveAutonomy | null {
  if (!isRecord(v) || !isRecord(v.policy) || !Array.isArray(v.policy.tiers) || !Array.isArray(v.recentDecisions) || !isRecord(v.summary)) return null
  const policy = v.policy
  const rawTiers = policy.tiers as unknown[]
  const tiers = rawTiers.filter((t): t is AutonomyPolicyView['tiers'][number] => isRecord(t) && isAutonomyTier(t.id) && typeof t.label === 'string' && typeof t.summary === 'string')
  if (tiers.length !== 3) return null
  const s = v.summary
  const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : 0)
  return {
    policy: {
      version: num(policy.version) || 1,
      gate: typeof policy.gate === 'string' ? policy.gate : POLICY_GATE,
      tiers,
      intentPrinciples: Array.isArray(policy.intentPrinciples) ? policy.intentPrinciples.filter((x): x is string => typeof x === 'string') : [...INTENT_PRINCIPLES],
    },
    recentDecisions: v.recentDecisions.filter(isAutonomyLogEntry),
    summary: { total: num(s.total), green: num(s.green), yellow: num(s.yellow), red: num(s.red), testCount: num(s.testCount), lastAt: typeof s.lastAt === 'string' ? s.lastAt : null },
  }
}
