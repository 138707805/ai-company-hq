// 조직진단. 11개 조직의 가동 상태, 기여 점수, 권고를 아래 근거와 기준으로만 계산한다. 화면과 테스트가 함께 쓴다.
import { DIRECTS, DIVISIONS, type UnitId } from './data'
import { LEGAL_CHECKS } from './legal'
import { CONSOLES, COST, GRANTS, SECURITY_DONE } from './ops'
import { QA_QUEUE } from './qa'

/** 근거를 모은 날과 실적을 센 기간 */
export const DIAGNOSED = '2026-12-27'
export const PERIOD = '2026-12-21~27'

export const STATES = ['실전 가동', '반자동', '점검 필요', '휴면'] as const
export type OrgState = (typeof STATES)[number]
export const VERDICTS = ['유지', '보강', '통폐합 후보'] as const
export type OrgVerdict = (typeof VERDICTS)[number]

interface Evidence {
  /** 실제로 이어져 도는 자동화. 하나에 10점, 최대 30점 */
  automations: string[]
  /** 최근 7일에 확인한 산출물. 하나에 10점, 최대 40점 */
  outputs: string[]
  /** 테스트나 검수실이 통과시켰으면 20, 자체 확인뿐이면 10, 확인한 기록이 없으면 0 */
  verified: 0 | 10 | 20
  /** 진단한 날(DIAGNOSED)에 쓰거나 고쳤으면 10, 이번 주면 5, 아니면 0 */
  fresh: 0 | 5 | 10
  /** 끝나지 않았거나 확인하지 못한 것. 하나에 5점을 뺀다 */
  minus: string[]
  /** 사람이 손을 대야만 도는 까닭. 있으면 반자동이다 */
  manual?: string
  /** 왜 이 점수인지 한 줄 */
  why: string
}

const EVIDENCE: Record<UnitId, Evidence> = {
  security: {
    automations: ['GitHub 웹훅', '15분 감시기', 'Workers AI'],
    outputs: ['1차 방어 감사(높음 0·보통 4·낮음 5)', 'Pages 6곳 보안 헤더', `조치 완료 ${SECURITY_DONE.length}건`, `산하 원격·인프라팀·관리자 콘솔 ${CONSOLES.length}곳`, '공개 앱 8곳 응답 200·보안 헤더 재확인(12-27)'],
    verified: 10,
    fresh: 10,
    minus: ['Dependabot 31개 저장소 꺼짐(12-27 재확인 불가)', 'NCP STS 임시 키 미확인'],
    why: '조치는 끝냈지만 감사가 자체 점검이고, 저장소 31개의 취약점 알림이 아직 꺼져 있습니다.',
  },
  qa: {
    automations: ['5대 게이트', '탈AI·자연스러움 검수팀', 'Workers AI 보조'],
    outputs: ['범용 비서실 v2.12.0(단위 1042/1042·E2E 325/325·라이브 18/18)', '대성 4편 최종 QA FAIL 0건', 'SafeLease 96/96', '오늘우주 184/184', 'SpeakFlow 585/585'],
    verified: 20,
    fresh: 10,
    minus: [`검수 큐 ${QA_QUEUE.length}건 대기`],
    why: '끝낸 검수마다 테스트 수치가 남아 있지만, 큐에 대기가 쌓여 있습니다.',
  },
  legal: {
    automations: [],
    outputs: [`점검 항목 ${LEGAL_CHECKS.length}개 목록`],
    verified: 0,
    fresh: 5,
    minus: [`점검 0/${LEGAL_CHECKS.length}`],
    why: '목록만 있고 실제로 점검한 항목이 하나도 없으며, 이어진 자동화도 없습니다.',
  },
  dev: {
    automations: ['클로드 코드 Opus 5.6 엑스트라', 'GitHub PR', 'Cloudflare Pages'],
    outputs: ['범용 비서실 v2.1→v2.12', '오늘우주 PR #5(184/184·190/190)', 'SpeakFlow PR #11(585/585·418/418)', 'IRONFRONT v0.4.0·v0.5.0(200/200·드로우콜 75~81)', 'SafeLease 8cd0c05(96/96)', '비비 v6', '산하 유지보수팀 신설(12-27)'],
    verified: 20,
    fresh: 10,
    minus: ['비비 v6 테스트 수치 미확인'],
    why: '앱마다 테스트를 통과하고 배포까지 갔습니다. 비비 v6만 수치를 확인하지 못했습니다.',
  },
  contest: {
    automations: ['클로드 코드', '15분 감시기', '마감 D-Day'],
    outputs: ['SafeLease 제출', 'Cell-Scientist v3(모의 84.5·pytest 35/35)', 'Orbit-Scientist 예비안(83.5·48/48)', '상주 삼백야 v3 서식 2·3', '사랑의열매 A·B(82·80점)', '대성 4편 제출 패키지'],
    verified: 10,
    fresh: 5,
    minus: ['GenRank 6차 47.5/80·164위/225로 Tier 3 종료', '서명·소속 승인·최종 제출 대기'],
    why: '원고는 많지만 점수가 자체 모의 채점이고, 공식 순위가 나온 GenRank는 하위권으로 끝났습니다.',
  },
  media: {
    automations: ['Google Flow 무료 크레딧', '클로드 코드'],
    outputs: ['대성 D v2(81.8)', 'C v1(81.5)', 'A v4(77.8)', 'B v3(76.8)', '《윤초》 v2 1차 컷'],
    verified: 20,
    fresh: 5,
    minus: ['대성 4편 청취·상업적 약관 확인 대기', '《윤초》 재롤·검수 전'],
    manual: 'Google Flow 생성과 청취 확인은 사람이 직접 합니다',
    why: '대성 4편은 FAIL 0건이지만 내보내기 전 확인이 남았고, 생성이 사람 손과 하루 무료 크레딧에 묶여 있습니다.',
  },
  career: {
    automations: ['클로드 코드', '08:30 아침 브리핑'],
    outputs: ['SpeakFlow v11(585/585·418/418)', 'Orbit Academy(221/221)', '아주대 정보통신대학원 합격·서류/등록 일정'],
    verified: 20,
    fresh: 5,
    minus: ['포트폴리오 최근 갱신 미확인'],
    why: '학습 앱은 검증됐지만 포트폴리오를 이번 주에 고친 기록이 없습니다.',
  },
  intel: {
    automations: ['Workers AI 요약', 'Gemini 공개 조사'],
    outputs: ['공개 OSINT 4묶음(RSS)', '예하 4팀(12-27)'],
    verified: 10,
    fresh: 10,
    minus: ['수집 Workers 미연결(미확인)', '실제 수집 건수 미확인'],
    manual: '수집기가 이어지지 않아 피드를 사람이 직접 엽니다',
    why: '화면과 네 팀은 갖췄지만 자동으로 모으는 수집기가 없어 쌓인 자료를 확인할 수 없습니다.',
  },
  schedule: {
    automations: ['08:30 아침 브리핑', '일요일 20:00 주간 보고', '15분 감시기'],
    outputs: ['교대근무 4주 주기 캘린더', '아주대 12/30·등록 1/4~6 일정', '공모전 마감 알림'],
    verified: 10,
    fresh: 5,
    minus: ['스케줄 실행 기록을 앱에서 확인 못 함'],
    why: '정해진 시각에 도는 스케줄이 가장 많지만, 실제로 돌았는지는 이 앱에서 확인하지 못합니다.',
  },
  cost: {
    automations: ['08:30 아침 브리핑 스케줄'],
    outputs: [`비용·한도 실측(Console $${COST.console.spent}/$${COST.console.limit}·Claude 주간 ${COST.claude.week}%)`, `만료 경보(크레딧 $${COST.console.credit} 1/4·Fable 초기화 3/9)`, '0원 방어 체크리스트'],
    verified: 10,
    fresh: 5,
    minus: ['Console 월 한도 95%', `GitHub Actions ${COST.actions.used}/${COST.actions.limit} 초과`],
    manual: '사용량을 사람이 읽어 손으로 옮깁니다',
    why: '값이 손으로 옮긴 것이라 Claude 주간 사용률 말고는 12-25 실측이고, 한도 두 곳이 차거나 넘었습니다.',
  },
  benefits: {
    automations: [],
    outputs: ['만료 임박 무료 혜택 2건', `지원금·학비감면 ${GRANTS.length}건`, '공모전 상금 비교'],
    verified: 10,
    fresh: 5,
    minus: ['04:10 자동 소진 예약 없음(아침 알림·수동)', '할인·쿠폰·멤버십 미확인', '복지포인트 미청구·소멸 여부 미확인'],
    manual: '혜택과 만료일을 대표가 확인해야 채워집니다',
    why: '12-26에 신설돼 아직 받아 낸 혜택이 없고, 할인·멤버십 자료가 비어 있습니다.',
  },
}

const PENALTY = 5
export const CRITERIA = [
  ['산출물 40', '최근 7일에 확인한 산출물 하나에 10점, 최대 4건'],
  ['자동화 30', '실제로 이어진 자동화 하나에 10점, 최대 3개'],
  ['검증·검수 20', '테스트·검수 통과 20, 자체 확인 10, 기록 없음 0'],
  ['최신성·사용 10', `${DIAGNOSED.slice(5)}에 쓰거나 고침 10, 이번 주 5, 아니면 0`],
  ['감점', `끝나지 않았거나 확인하지 못한 것 하나에 ${PENALTY}점`],
  ['상태', '검증 0점이면 점검 필요, 사람이 손대야 돌면 반자동, 나머지는 실전 가동. 휴면은 일부러 쉬는 조직에만 씁니다'],
  ['권고', '75점 이상 유지, 40점 이상 보강, 그 아래 통폐합 후보'],
] as const

export interface Org extends Evidence {
  id: UnitId
  name: string
  parts: Record<'output' | 'auto' | 'verified' | 'fresh' | 'minus', number>
  score: number
  state: OrgState
  verdict: OrgVerdict
}
const verdictOf = (score: number): OrgVerdict => (score >= 75 ? '유지' : score >= 40 ? '보강' : '통폐합 후보')

function diagnose(id: UnitId, name: string): Org {
  const e = EVIDENCE[id]
  const parts = { output: Math.min(e.outputs.length, 4) * 10, auto: Math.min(e.automations.length, 3) * 10, verified: e.verified, fresh: e.fresh, minus: e.minus.length * PENALTY }
  const score = Math.max(0, parts.output + parts.auto + parts.verified + parts.fresh - parts.minus)
  return { ...e, id, name, parts, score, state: e.verified === 0 ? '점검 필요' : e.manual ? '반자동' : '실전 가동', verdict: verdictOf(score) }
}
/** 직속 세 실 다음에 여덟 본부 */
export const ORGS = [...DIRECTS, ...DIVISIONS].map(({ id, name }) => diagnose(id, name))

export const kpiOf = (orgs: Pick<Org, 'state' | 'verdict'>[]) => ({
  live: orgs.filter((o) => o.state === '실전 가동').length,
  semi: orgs.filter((o) => o.state === '반자동').length,
  care: orgs.filter((o) => o.verdict !== '유지').length,
})
export const kpiText = ({ live, semi, care }: ReturnType<typeof kpiOf>) => `실전 ${live} · 반자동 ${semi} · 보강/주의 ${care}`
export const basisOf = ({ parts, score }: Org) => `산출물 ${parts.output} + 자동화 ${parts.auto} + 검증 ${parts.verified} + 최신성 ${parts.fresh} − 감점 ${parts.minus} = ${score}점`
