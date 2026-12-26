// 본부 안 실무 파트의 패널에 채우는 자료. ops.ts와 같은 날(MEASURED) 맞췄고, 확인하지 못한 값은 ‘미확인’으로 적는다.
import { rangeText, sortAwards } from './award'
import { CONTESTS, type PartOf } from './data'
import { COST, type Order } from './ops'

const UNKNOWN = '미확인'

// 개발본부

/** 개발 프로젝트의 배포 현황. 버전과 상태는 프로젝트 보드를, 저장소와 라이브 주소는 APPS를 따른다. */
export const RELEASES = [
  { projectId: 'ironfront', tests: UNKNOWN, deploy: '라이브 응답 확인(2026-12-25)' },
  { projectId: 'today-space', tests: UNKNOWN, deploy: '라이브 응답 확인(2026-12-25)' },
  { projectId: 'vivi', tests: UNKNOWN, deploy: '라이브 응답 확인(2026-12-25)' },
  { projectId: 'ceo-hq', tests: '단위·E2E 전부 통과(2.11.0)', deploy: 'main에 머지하면 Cloudflare Pages가 배포' },
] as const

// 공모전·전략본부

/** 공모전 화면의 목록에는 없지만 준비 중인 출전 후보 */
export const CANDIDATES: Order[] = [
  { name: 'Orbit-Scientist', at: '2027-01-07T18:00', note: 'Track 2 공개 예비안 83.5점' },
  { name: '사랑의열매 A·B', at: '2027-01-15', note: 'A 82/100 · B 80/100 · 서명 대기' },
  { name: '스토리리그 AI 예고편 《윤초》', at: '2027-01-30T23:59', note: '112초 22컷 1차 컷' },
]
/** 폴리싱을 마친 문서 다섯 종. qa는 검수 큐의 항목 id다. */
export const DOCS = [
  { name: 'Cell-Scientist v3', note: '모의심사 84.5점 · pytest 35/35', qa: 'cell-scientist-v3' },
  { name: 'Orbit-Scientist', note: 'Track 2 공개 예비안 83.5점 · pytest 통과', qa: 'orbit-scientist' },
  { name: '상주 삼백야 v3 서식2·3', note: '서식2 3쪽 65%·여유 12줄 · 금지어 0건 · 손글씨 서명 대기', qa: 'sangju-v3' },
  { name: '사랑의열매 A 「복지 누락 영수증」', note: '82/100 · 서명 대기', qa: 'lovefruit-ab' },
  { name: '사랑의열매 B 「수면 부채 상환소」', note: '80/100 · 서명 대기', qa: 'lovefruit-ab' },
] as const
/** 자체 추정 입상 확률을 높은 순서로. 주최 쪽이 낸 값이 아니다. */
export const ODDS = sortAwards('odds')

// 영상·미디어제작본부

/** video는 제작 파이프라인(VIDEOS)의 id다. */
export const SCRIPTS: { name: string; note: string; video?: string }[] = [
  { name: '《윤초》 v2 1차', note: '112초 22컷 대본·프롬프트 키트' },
  { name: '대성 D 《원이 온다, D-ON!》 콘티', note: 'v2' },
  { name: '대성 C 《물의 전쟁》 콘티', note: 'v1' },
  { name: '대성 A 《둥근 집》 콘티', note: 'v4 · 내장 무료 생성으로 교체', video: 'daesung-a' },
  { name: '대성 B 《불을 끄고, 공기를 켜다》 콘티', note: 'v3 · B-09 실영상 교체 완료', video: 'daesung-b' },
]
/** 편집본의 규격과 크레딧. qa는 검수 큐의 항목 id다. */
export const CUTS = [
  { name: '대성 D v2', qa: 'daesung-ad', credit: UNKNOWN, facts: [['길이', '31.875초(956f)'], ['해상도', '1920×1080 · 30fps'], ['용량', '22.59MB'], ['음량', '−14.6 LUFS']] },
  { name: '대성 C v1', qa: 'daesung-ad', credit: UNKNOWN, facts: [['길이', '33.000초(990f)'], ['해상도', '1920×1080 · 30fps'], ['용량', '26.85MB'], ['음량', '−14.6 LUFS']] },
  { name: '대성 A v4', qa: 'daesung-ad', credit: '내장 무료 생성', facts: [['길이', '34.200초(1026f)'], ['해상도', '1920×1080 · 30fps'], ['용량', '26.69MB'], ['음량', '−15.2 LUFS']] },
  { name: '대성 B v3', qa: 'daesung-ad', credit: UNKNOWN, facts: [['길이', '35.000초(1050f)'], ['해상도', '1920×1080 · 30fps'], ['용량', '50.09MB'], ['음량', '−14.5 LUFS']] },
  { name: '《윤초》 v2 1차', qa: 'yuncho-v2', credit: UNKNOWN, facts: [['길이', '112초 22컷'], ['해상도', UNKNOWN], ['용량', UNKNOWN], ['음량', UNKNOWN]] },
] as const
/** Veo 3.1 Lite가 화면에 남기는 표식. 출품본에 있으면 안 된다. */
export const WATERMARK = 'Veo 40×22px 워터마크 금지'
/** Veo 3.1 Lite로 한 번 만들 때 드는 크레딧 */
export const VEO_COST = 10

// 커리어·학습본부

/** 블라인드 PDF로 내기 전에 확인할 것 */
export const BLIND_CHECKS = [
  { id: 'school', name: '출신대학 이름과 로고를 지웠다' },
  { id: 'contact', name: '메일 주소와 개인 연락 수단을 지웠다' },
  { id: 'photo', name: '사진을 뺐다' },
  { id: 'links', name: '이름이 드러나는 링크를 뺐다' },
  { id: 'meta', name: 'PDF 문서 정보의 작성자와 제목을 비웠다' },
  { id: 'pdf', name: '공개 페이지 주소 대신 블라인드 PDF로 제출한다' },
] as const

// 정보센터

/** 실무 파트가 보는 공개 피드 묶음(OSINT_GROUPS의 id) */
export const FEEDS_OF: Record<PartOf<'intel'>, readonly string[]> = {
  '공개 안보·방산 OSINT팀': ['world', 'space', 'ai'],
  '사이버 방어·위협 브리프팀': ['cyber'],
}
/** 예하 두 팀이 하는 일과 모으는 것 */
export const INTEL_TEAMS: { name: PartOf<'intel'>; role: string; output: string; collects: string }[] = [
  { name: '공개 안보·방산 OSINT팀', role: '외신·공개 보도자료·공개 우주/발사 동향·지정학·억지력 공개 리포트를 요약하고 정세 타임라인을 정리합니다.', output: '정세 타임라인', collects: '공개된 보도와 발표를 날짜순으로 모읍니다. 출처 이름과 날짜가 없는 소식은 넣지 않습니다.' },
  { name: '사이버 방어·위협 브리프팀', role: '공개 CVE/NVD 취약점과 KISA/CISA·클라우드 보안 공지를 추적하고 방어 대응 체크리스트를 만듭니다.', output: '방어 대응 체크리스트', collects: '공지마다 우리가 쓰는 것인지, 패치가 있는지, 언제까지 막을지를 모읍니다.' },
]
export const INTEL_BOUNDS = '100% 공개 출처만 · 방어 한정 — 비공개·기밀 자료, 실제 작전·운용 실무 자료, 선제 공격·역공격·사이버전은 다루지 않습니다.'

// 일정관리본부

/** 등록해 둔 자동 예약. 이 앱이 실행하는 것은 아니다. */
export const AUTOMATIONS: Order[] = [
  { name: '아침 브리핑', note: '매일 08:30' },
  { name: '주간 CEO 보고', note: '매주 일 20:00' },
  { name: 'GenRank 6차 재제출', note: '1회 · 2026-12-26 07:10 제출 완료로 종료', at: '2026-12-26T00:05' },
  { name: '새벽 4시 대기 작업 자동 재개', note: '매일 04:05' },
  { name: '범용 비서실 명령큐·PR 자동 감지', note: '15분마다' },
  { name: '지메일 스팸함 감시', note: '8시간마다' },
  { name: '모두의AI 답변 확인', note: '8시간마다' },
]

// 토큰·API 비용관리본부

/** 기한이 지나면 사라지거나 멈추는 것 */
export const EXPIRIES: Order[] = [
  { name: `${COST.key.name} 키`, note: '교체 시 대표 승인 필요', at: COST.key.until },
  { name: `프로모션 크레딧 $${COST.console.credit}`, note: '만료 전 소진 계획 필요', at: COST.console.creditUntil },
  { name: 'Fable 초기화권', note: '2027-03-09 만료', at: COST.claude.fable },
]

// 실익관리본부

/** 아직 실측하지 못한 혜택. 대표가 확인한 값만 채운다. */
export const UNCHECKED: { part: PartOf<'benefits'>; name: string; note: string }[] = [
  { part: '할인·쿠폰·적립', name: '카드 포인트·적립금', note: `잔액·만료일 ${UNKNOWN}` },
  { part: '할인·쿠폰·적립', name: '할인·쿠폰', note: `가진 쿠폰과 사용 기한 ${UNKNOWN}` },
  { part: '멤버십 혜택', name: '통신사 멤버십', note: `등급·포인트 만료일 ${UNKNOWN}` },
  { part: '멤버십 혜택', name: '구독·제휴 멤버십', note: `혜택과 만료일 ${UNKNOWN}` },
]
/** 상금을 확인한 공모전(CONTESTS의 id). 나머지는 금액을 적지 않는다. */
const PRIZE_CHECKED = ['sangju', 'genrank']
/** 입상 추정이 높은 순서의 상금 비교. 이미 심사를 기다리는 SafeLease는 뺀다. */
export const PRIZES: Order[] = sortAwards('odds')
  .filter((a) => a.id !== 'safelease')
  .map(({ name, contestId = '', odds, score, submitted, at }) => ({
    name,
    note: [`상금 ${PRIZE_CHECKED.includes(contestId) ? CONTESTS.find((c) => c.id === contestId)!.prize : '확인 필요'}`, `입상 ${rangeText(odds)}`, score, submitted].filter(Boolean).join(' · '),
    at,
  }))
/** 예하 마케팅팀이 지킬 선 */
export const MARKETING_RULES = [
  { title: '재직 중(공무원 겸직 안전선)', body: '수익·영업·판매는 하지 않습니다. 시장조사, 타깃·가격 가설, 무료 콘텐츠 기획, 앱 소개·랜딩 카피 초안만 준비합니다.' },
  { title: '퇴직·사업자 등록 후', body: '‘실전 가동’으로 전환할 예정입니다. 광고 소재는 영상·미디어제작본부와 연계합니다.' },
] as const
