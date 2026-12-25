// 본부 안 실무 파트의 패널에 채우는 자료. ops.ts와 같은 날(MEASURED) 확인했고, 확인하지 못한 값은 ‘미확인’으로 적는다.
import type { PartOf } from './data'
import { COST, MEASURED, type Order } from './ops'

const UNKNOWN = '미확인'

// 개발본부

/** 개발 프로젝트의 배포 현황. 버전과 상태는 프로젝트 보드를, 저장소와 라이브 주소는 APPS를 따른다. */
export const RELEASES = [
  { projectId: 'ironfront', tests: UNKNOWN, deploy: `라이브 응답 확인(${MEASURED})` },
  { projectId: 'today-space', tests: UNKNOWN, deploy: `라이브 응답 확인(${MEASURED})` },
  { projectId: 'vivi', tests: UNKNOWN, deploy: `라이브 응답 확인(${MEASURED})` },
  { projectId: 'ceo-hq', tests: '단위·E2E 전부 통과(2.4.0)', deploy: 'main에 머지하면 Cloudflare Pages가 배포' },
] as const

// 공모전·전략본부

/** 공모전 화면의 목록에는 없지만 준비 중인 출전 후보 */
export const CANDIDATES: Order[] = [
  { name: 'Orbit-Scientist', at: '2027-01-07T18:00', note: 'Track 2 공개 예비안 83.5점' },
  { name: '사랑의열매 A·B', at: '2027-01-15', note: 'A 82/100 · B 80/100 · 서명 대기' },
  { name: 'KRISS 60초 숏폼', at: '2027-01-29', note: '실사 촬영 대기' },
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
/** 자체 추정 입상 확률(%)의 아래와 위. 주최 쪽이 낸 값이 아니다. */
export const ODDS = [
  ['사랑의열매 A', 10, 20],
  ['Cell-Scientist', 8, 15],
  ['Orbit-Scientist', 7, 14],
  ['상주 삼백야', 5, 12],
  ['대성', 3, 8],
  ['《윤초》', 2, 5],
  ['GenRank', 1, 3],
] as const

// 영상·미디어제작본부

/** video는 제작 파이프라인(VIDEOS)의 id다. */
export const SCRIPTS: { name: string; note: string; video?: string }[] = [
  { name: '《윤초》 v2 1차', note: '112초 22컷 대본·프롬프트 키트' },
  { name: '대성 A 《둥근 집》 콘티', note: 'v3 · 내장 무료 생성으로 교체', video: 'daesung-a' },
  { name: '대성 B 《불을 끄고, 공기를 켜다》 콘티', note: 'v2 · B-09 실영상 교체 완료', video: 'daesung-b' },
  { name: '대성 C 콘티', note: 'v1' },
]
/** 편집본의 규격과 크레딧. qa는 검수 큐의 항목 id다. */
export const CUTS = [
  { name: '대성 A v3', qa: 'daesung-ad', credit: '내장 무료 생성', facts: [['길이', `${UNKNOWN}(이전 판 34.2초)`], ['해상도', `${UNKNOWN}(이전 판 1920×1080)`], ['용량', `${UNKNOWN}(이전 판 26.39MB)`], ['음량', `${UNKNOWN}(이전 판 −15.2 LUFS)`]] },
  { name: '대성 B v2', qa: 'daesung-ad', credit: UNKNOWN, facts: [['길이', '33.8초'], ['해상도', '1920×1080'], ['용량', '48.13MB'], ['음량', '−14.4 LUFS']] },
  { name: '대성 C v1', qa: 'daesung-ad', credit: UNKNOWN, facts: [['길이', UNKNOWN], ['해상도', UNKNOWN], ['용량', UNKNOWN], ['음량', UNKNOWN]] },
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
  '보안·CVE': ['cyber'],
  '국제안보·방산': ['world'],
  'AI·우주': ['ai', 'space'],
  '공개 우주영상': ['space'],
}

// 일정관리본부

/** 등록해 둔 자동 예약. 이 앱이 실행하는 것은 아니다. */
export const AUTOMATIONS: Order[] = [
  { name: '아침 브리핑', note: '매일 08:30' },
  { name: '주간 CEO 보고', note: '매주 일 20:00' },
  { name: 'GenRank 6차 재제출', note: '2026-12-26 00:05, 1회', at: '2026-12-26T00:05' },
  { name: '새벽 4시 대기 작업 자동 재개', note: '매일 04:05' },
  { name: 'CEO HQ 명령큐·PR 자동 감지', note: '15분마다' },
  { name: '지메일 스팸함 감시', note: '8시간마다' },
  { name: '모두의AI 답변 확인', note: '8시간마다' },
]

// 토큰·API 비용관리본부

/** 기한이 지나면 사라지거나 멈추는 것 */
export const EXPIRIES: Order[] = [
  { name: `${COST.key.name} 키`, note: '교체 시 대표 승인 필요', at: COST.key.until },
  { name: `프로모션 크레딧 $${COST.console.credit}`, note: '만료 전 소진 계획 필요', at: COST.console.creditUntil },
  { name: 'Fable 초기화권', note: '2027-03-09 만료', at: '2027-03-09' },
]
