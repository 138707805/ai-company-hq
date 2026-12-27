// 부 안 실무 파트의 패널에 채우는 자료. ops.ts와 같은 날(MEASURED) 맞췄고, 확인하지 못한 값은 ‘미확인’으로 적는다.
import { rangeText, sortAwards } from './award'
import { APPS, CONTESTS, type PartOf } from './data'
import { COST, type Order } from './ops'

const UNKNOWN = '미확인'

// 개발부

/** 개발 프로젝트의 배포 현황. 버전과 상태는 프로젝트 보드를, 저장소와 라이브 주소는 APPS를 따른다. */
export const RELEASES = [
  { projectId: 'ironfront', tests: UNKNOWN, deploy: '라이브 응답 200 확인(2026-12-27)' },
  { projectId: 'today-space', tests: UNKNOWN, deploy: '라이브 응답 200 확인(2026-12-27)' },
  { projectId: 'vivi', tests: UNKNOWN, deploy: '라이브 응답 200 확인(2026-12-27)' },
  { projectId: 'ceo-hq', tests: '단위·E2E 전부 통과(2.24.0)', deploy: 'main에 머지하면 Cloudflare Pages가 배포' },
] as const
/** 배포한 앱을 지키는 개발부 산하 팀 */
export const MAINTENANCE = {
  name: '유지보수팀' satisfies PartOf<'dev'>,
  roles: [
    { title: '라이브 상태·헬스 점검', body: `배포된 앱 ${APPS.length}곳이 열리는지, 보안 헤더가 그대로인지 봅니다` },
    { title: '서버·CI 장애 대응', body: 'Render·Cloudflare·GitHub Actions에서 난 장애의 원인을 찾아 고칩니다' },
    { title: '라이브러리·패치 업데이트', body: '의존성과 보안 패치를 PR로 올리고, 테스트를 통과한 것만 검수실로 넘깁니다' },
    { title: '깨진 링크·회귀 버그 수정', body: '끊긴 링크와 되살아난 버그를 고치고, 다시 생기지 않게 테스트를 더합니다' },
  ],
  split: 'PC·계정·콘솔의 접근 권한은 보안실 원격·인프라팀이 관리합니다. 유지보수팀은 앱의 코드와 배포만 고치고, 권한이 필요한 일은 보안실로 넘깁니다.',
} as const
/** 장애가 우리 쪽인지 먼저 가리는 공식 상태 페이지 */
export const STATUS_PAGES = [
  ['Cloudflare', 'https://www.cloudflarestatus.com/'],
  ['GitHub', 'https://www.githubstatus.com/'],
  ['Render', 'https://status.render.com/'],
  ['Vercel', 'https://www.vercel-status.com/'],
] as const

// 공모전·전략부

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

// 영상·미디어부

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

// 커리어·학습부

/** 커리어·학습부 산하 해외 대학원팀 (2026-12-27 CEO 신설) — 해외 석사과정만 다룬다. */
export const GRAD_TEAM = {
  name: '해외 대학원팀',
  scope: '해외 석사과정 전용 (온라인·병행 가능 과정 우선)',
  tracks: ['지원 시기·마감일', '어학(TOEFL·IELTS·DET)', '학비·장학금', '선수과목', '서류 체크리스트'],
  partner: '일정관리부 캘린더 통합팀과 협업 — 시험 접수·추천서·원서 마감을 교대근무·취학추천 일정과 대조해 캘린더 등록 준비',
  gate: '최종 원서 제출·전형료 결제는 CEO 선승인',
  note: '지원 시기·마감일·어학·학비/장학금·선수과목·서류 체크리스트를 전문 용어 없이 쉽게 요약해 보고합니다.',
} as const
/** 해외 대학원팀이 살피는 온라인 석사과정 후보. 학비·마감은 해마다 달라 공식 페이지에서 확인한다. */
export const GRAD_PROGRAMS = [
  { name: 'UT Austin MSAI', school: '텍사스대 오스틴', note: '인공지능 석사 · 100% 온라인', url: 'https://cdso.utexas.edu/msai' },
  { name: '조지아텍 OMSCS', school: '조지아공대', note: '컴퓨터과학 석사 · 100% 온라인', url: 'https://omscs.gatech.edu/' },
  { name: 'UIUC Online MCS', school: '일리노이대 어배너-섐페인', note: '컴퓨터과학 석사 · 100% 온라인', url: 'https://siebelschool.illinois.edu/academics/graduate/professional-mcs/online-master-computer-science' },
] as const

/** 블라인드 PDF로 내기 전에 확인할 것 */
export const BLIND_CHECKS = [
  { id: 'school', name: '출신대학 이름과 로고를 지웠다' },
  { id: 'contact', name: '메일 주소와 개인 연락 수단을 지웠다' },
  { id: 'photo', name: '사진을 뺐다' },
  { id: 'links', name: '이름이 드러나는 링크를 뺐다' },
  { id: 'meta', name: 'PDF 문서 정보의 작성자와 제목을 비웠다' },
  { id: 'pdf', name: '공개 페이지 주소 대신 블라인드 PDF로 제출한다' },
] as const

// 정보부

/** 실무 파트가 보는 공개 피드 묶음(OSINT_GROUPS의 id) */
export const FEEDS_OF: Record<PartOf<'intel'>, readonly string[]> = {
  OSINT팀: ['world', 'space', 'ai'],
  'GEOINT·IMINT팀': ['space'],
  재난정보팀: ['space'],
  사이버방어팀: ['cyber'],
}
/** 예하 네 팀이 하는 일과 모으는 것, 공식 무료 공개 출처, 넘지 않는 선 */
export const INTEL_TEAMS: { name: PartOf<'intel'>; role: string; output: string; collects: string; sources: [name: string, url: string][]; limit: string }[] = [
  {
    name: 'OSINT팀',
    role: '공개 출처로 국제분쟁과 위기징후를 분석합니다. AI·우주/발사·외교/안보 공개 뉴스와 공개 지표를 함께 봅니다.',
    output: '분쟁·위기징후 브리프',
    collects: '외신, UN·공식 브리핑, 제재, 항공/해상 공개 공지, 에너지/원자재 지표를 날짜순으로 모읍니다. 출처 이름과 날짜가 없는 소식은 넣지 않습니다.',
    sources: [['UN News', 'https://news.un.org/en/news/topic/peace-and-security'], ['IAEA', 'https://www.iaea.org/feeds/topnews'], ['CFR', 'https://www.cfr.org/'], ['BBC World', 'https://www.bbc.com/news/world']],
    limit: '공개 보도·공식 발표만 다룹니다. 첩보·비공개 자료는 없고, 추측·선동은 배제합니다.',
  },
  {
    name: 'GEOINT·IMINT팀',
    role: '무료로 공개된 지구관측·지형 데이터를 분석해 요약합니다.',
    output: '공개 지형·영상 브리프',
    collects: 'Sentinel-2, Landsat 8/9, NASA Worldview, FIRMS, OSM의 공개 영상과 지형을 촬영일과 함께 모읍니다.',
    sources: [['Copernicus Data Space', 'https://dataspace.copernicus.eu/'], ['USGS EarthExplorer', 'https://earthexplorer.usgs.gov/'], ['NASA Worldview', 'https://worldview.earthdata.nasa.gov/'], ['NASA FIRMS', 'https://firms.modaps.eosdis.nasa.gov/'], ['OpenStreetMap', 'https://www.openstreetmap.org/']],
    limit: '무료 공개 자료만 다룹니다. 비공개·상업 정찰 영상, 실시간 추적·표적 식별은 절대 다루지 않습니다.',
  },
  {
    name: '재난정보팀',
    role: '공공 재난·안전 소식을 살피고 생활권과 이동 경로의 안전을 요약합니다.',
    output: '재난·안전 알림 요약',
    collects: '기상특보, 지진(기상청/USGS), 호우/태풍/폭설/산불/미세먼지, 공공 재난 알림을 발표 시각과 함께 모읍니다.',
    sources: [['기상청 날씨누리', 'https://www.weather.go.kr'], ['USGS Earthquakes', 'https://earthquake.usgs.gov/'], ['NOAA NWS', 'https://www.weather.gov/'], ['에어코리아', 'https://www.airkorea.or.kr/'], ['재난안전포털', 'https://www.safekorea.go.kr/']],
    limit: '공식 발표만 정리하며 현장 확인은 아닙니다. 긴급 상황은 119·112 등 공식 기관에 연락합니다.',
  },
  {
    name: '사이버방어팀',
    role: '공개 위협을 브리프로 정리하고 방어 체크리스트를 만듭니다.',
    output: '방어 대응 체크리스트',
    collects: '공개 CVE/NVD, KISA/CISA, 클라우드 보안 공지마다 우리가 쓰는 것인지, 패치가 있는지, 언제까지 막을지를 모읍니다.',
    sources: [['NVD', 'https://nvd.nist.gov/'], ['CISA KEV', 'https://www.cisa.gov/known-exploited-vulnerabilities-catalog'], ['KISA 보호나라', 'https://www.boho.or.kr/main.do'], ['KISA 인터넷침해대응센터', 'https://www.krcert.or.kr']],
    limit: '방어 목적만 다룹니다. 선제 공격·역공격·사이버전은 하지 않습니다.',
  },
]
export const INTEL_BOUNDS = '100% 공개 출처만 · 방어 한정 — 비공개·기밀 자료, 실제 작전·운용 실무 자료, 비공개·상업 정찰 영상, 선제 공격·역공격·사이버전은 다루지 않습니다.'

// 일정관리부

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

// 비용관리부

/** 기한이 지나면 사라지거나 멈추는 것 */
export const EXPIRIES: Order[] = [
  { name: `프로모션 크레딧 $${COST.console.credit}`, note: '만료 전 소진 계획 필요', at: COST.console.creditUntil },
  { name: 'Fable 초기화권', note: '2027-03-09 만료', at: COST.claude.fable },
]

// 실익관리부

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
  { title: '재직 중(겸직 안전선)', body: '수익·영업·판매는 하지 않습니다. 시장조사, 타깃·가격 가설, 무료 콘텐츠 기획, 앱 소개·랜딩 카피 초안만 준비합니다.' },
  { title: '퇴직·사업자 등록 후', body: '‘실전 가동’으로 전환할 예정입니다. 광고 소재는 영상·미디어부와 연계합니다.' },
] as const
