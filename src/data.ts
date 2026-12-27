// 공개 가능한 샘플만 둔다. 개인 메모는 사용자가 브라우저에서 직접 추가한다.

export const STATUSES = ['active', 'review', 'done'] as const
export type Status = (typeof STATUSES)[number]
export const STATUS_LABEL: Record<Status, string> = {
  active: '가동 중',
  review: '검수·승인 대기',
  done: '완료',
}

export const TAGS = ['게임', '웹앱', '공모전', '영상', '학습'] as const
export type Tag = (typeof TAGS)[number]

export const CONTEST_TAGS = ['0원', '승인 필요', '재제출 가능'] as const
export type ContestTag = (typeof CONTEST_TAGS)[number]

/** 실무 본부 8개. 이름은 직속이 ~실, 실무가 ~본부, 그 산하가 ~팀이다. work와 tool은 총괄 비서실의 배정표다. */
export const DIVISIONS = [
  { id: 'dev', name: '개발본부', leader: '개발본부장 (Claude Code)', short: '개발', role: '앱과 게임을 구현·테스트하고, 배포한 앱을 유지보수합니다', parts: ['앱/웹', '게임/3D', '테스트/PR/배포', '유지보수팀'], work: '개발·웹앱·게임·PR·유지보수·장애 대응', tool: 'Claude Code Opus 5.6 엑스트라' },
  { id: 'contest', name: '공모전·전략본부', leader: '공모전·전략본부장', short: '공모전', role: '공모전을 고르고 제안서를 만듭니다', parts: ['리서치·스캔', '제안서·HWPX', '모의심사'], work: '공모전·제안서·출품', tool: 'Claude Code Opus 5.6 엑스트라' },
  { id: 'media', name: '영상·미디어본부', leader: '영상·미디어본부장', short: '미디어', role: '기획부터 렌더링까지 영상을 만듭니다', parts: ['콘티·대본', 'Google Flow', '편집·믹싱'], work: '영상·숏폼·광고·키프레임', tool: '클로드 코드 (기획·모션그래픽·ffmpeg 편집 조립) + 내장 AI·Google Flow (클립·음성·음악 생성)' },
  { id: 'career', name: '커리어·학습본부', leader: '커리어·학습본부장', short: '커리어', role: '학습 도구와 교육 콘텐츠를 키웁니다', parts: ['SpeakFlow', '포트폴리오·이직', '시험·자격'], work: '커리어·학습·영어·포트폴리오', tool: 'Claude Code Opus 5.6 엑스트라' },
  { id: 'intel', name: '정보본부', leader: '정보본부장', short: '정보', role: '공개 뉴스와 공개 지표·지형·재난·CVE를 모아 방어 관점으로 요약합니다', parts: ['OSINT팀', 'GEOINT·IMINT팀', '재난정보팀', '사이버방어팀'], work: '공개 OSINT·국제분쟁 징후·공개 지형·재난·CVE', tool: 'Claude (Opus 5.6 엑스트라 · 심층 공개출처 종합 분석) + RSS · Cloudflare Workers AI · Gemini' },
  { id: 'schedule', name: '일정관리본부', leader: '일정관리본부장', short: '일정', role: '일정과 교대근무 충돌을 살피고 마감을 알립니다', parts: ['캘린더·교대', '마감 D-Day', '자동 알림'], work: '일정·교대근무 충돌·마감 알림', tool: 'Google·NAVER 캘린더 + 스케줄 자동화' },
  { id: 'cost', name: '비용관리본부', leader: '비용관리본부장', short: '비용', role: '0원을 지키고 토큰·API 한도와 비용을 추적합니다', parts: ['Claude/API', 'GH Actions', 'CF/Flow'], work: '토큰·API 한도·0원 방어', tool: 'Claude 콘솔·GitHub Actions·Cloudflare KV·Google Flow' },
  { id: 'benefits', name: '실익관리본부', leader: '실익관리본부장', short: '실익', role: '할인·쿠폰·적립/포인트·멤버십 혜택과 만료 임박 무료 혜택·지원금·공모전 상금 기대값을 챙깁니다', parts: ['할인·쿠폰·적립', '멤버십 혜택', '만료 임박 무료 혜택', '지원금·학비감면', '공모전 상금 비교', '마케팅팀 (예비)'], work: '할인·포인트·지원금·무료 혜택·상금 비교', tool: 'Workers AI·캘린더·구독 혜택 추적' },
] as const satisfies readonly Unit[]
/** 본부가 아니라 총괄 비서실 직속이다. */
export const SECURITY_DIRECT = {
  id: 'security', name: '보안실', leader: '보안실장 (직속)', short: '보안', role: '전 앱·저장소·계정 방어 보안과 로컬 포렌식·암호학 분석, KV 명령 큐 보안 검문을 맡습니다', parts: ['계정 점검', '헤더·시크릿', 'Dependabot/CVE', '로컬 포렌식', 'KV 검문', '원격·인프라'], work: '취약점·시크릿·헤더·포렌식·암호학', tool: '브라우저 100% 로컬 분석',
} as const satisfies Unit
/** 보안실과 같은 총괄 비서실 직속. parts는 검수 게이트 네 개이고 순서가 qa.ts의 QA_GATES와 같다. */
export const QA_DIRECT = {
  id: 'qa', name: '검수실', leader: '검수실장 (직속)', short: '검수', role: '본부의 결과물을 따로 검수해, 네 게이트를 모두 통과한 것만 CEO 결재로 올립니다', parts: ['규정·금지어', '수치·출처·테스트', '화면·워터마크·양식', 'CEO 선승인'], work: '독립 검수·4대 게이트·반려', tool: '브라우저 로컬 검수 + KV',
} as const satisfies Unit
/** 셋째 직속. parts는 Legal 화면의 파트 버튼이고 순서가 legal.ts의 LEGAL_PANELS와 같다. */
export const LEGAL_DIRECT = {
  id: 'legal', name: '법무실', leader: '법무실장 (직속)', short: '법무', role: '제출과 배포 전에 복무·겸직, 약관·저작권, 개인정보를 점검하고 분쟁 초안을 돕습니다', parts: ['공무원 복무·겸직', 'AI 약관·저작권·초상권', '개인정보·라이선스', '분쟁·고소·고발 초안'], work: '복무·겸직·저작권·약관·개인정보·분쟁 초안', tool: '브라우저 100% 로컬 법무 보조',
} as const satisfies Unit
export const DIRECTS = [SECURITY_DIRECT, QA_DIRECT, LEGAL_DIRECT] as const
/** short는 좁은 화면의 ‘본부 이동’에서, leader는 요약 보고와 본부 안 조직도에서 쓰는 이름이다. parts는 그 아래 실무 파트다. */
interface Unit { id: string; name: string; leader: string; short: string; role: string; parts: readonly string[]; work: string; tool: string }
export type DivisionId = (typeof DIVISIONS)[number]['id']
/** 일을 맡는 곳: 본부 8개와 직속 보안실·검수실·법무실 */
export const UNITS = [...DIVISIONS, ...DIRECTS]
export type UnitId = (typeof UNITS)[number]['id']
/** 그 본부나 실의 실무 파트 이름 */
export type PartOf<I extends UnitId> = Extract<(typeof UNITS)[number], { id: I }>['parts'][number]
export const SECRETARIAT = { id: 'secretary', name: '총괄 비서실', leader: '총괄 비서실장' } as const
/** 실익관리본부 예하의 휴면 팀. 조직 수와 조직도의 칸에는 넣지 않는다. */
export const MARKETING = { name: '마케팅팀', state: '예비 · 휴면', reason: '공무원 겸직 안전선' } as const
/** 요약 보고를 올리는 열두 자리 */
export const LEADERS = [SECRETARIAT, ...UNITS]
export type LeaderId = (typeof LEADERS)[number]['id']

/** 권한대행 모드의 안전 경계. 안내일 뿐이고 이 앱이 실제로 실행하는 일은 없다. */
export const ACTING = [
  { title: '대행 가능', note: '0원이고 되돌릴 수 있는 일', items: ['공개 OSINT 수집·요약', '코드 분석·테스트·PR 초안', '로컬 보안·취약점 사전 탐지', '보고서·비교 시트', '기존 위임된 무료·온라인 공모전 마감 임박 폴백 제출'] },
  { title: '절대 보류', note: '대표 승인 필수', items: ['돈 지출·결제', '모든 전화', '외부 메일·문자·게시물 발송', '계정·비밀번호 변경·삭제', '소속·기관 승인 필요 제출'] },
] as const

/** 총괄 비서실의 운영 모드. 고른 적이 없으면 첫 번째다. short는 헤더 배지에, head는 그때 총괄 비서실을 맡은 AI(agents.ts)에 쓴다. */
export const MODES = [
  { id: 'lead', head: 'pickle', name: '피클 총괄 모드', short: '피클 총괄', desc: '피클이 배정·검수·일정·보고를 총괄합니다' },
  { id: 'claude', head: 'claude', name: '클로드 메인 · 피클 보조 모드', short: '클로드 메인', desc: '무거운 개발·실행은 클로드 코드와 듀엣이 맡고, 피클은 조율·마감·검수만 해 토큰을 아낍니다' },
  { id: 'duet', head: 'claude', name: '듀엣 단독 비상 모드', short: '듀엣 비상', desc: '피클 토큰이 0일 때 씁니다. KV에 연결하면 지시마다 무료 Workers AI가 답하고, 큰일은 클로드 듀엣에 넘깁니다' },
  { id: 'muse', head: 'muse', name: '뮤즈 단독 비상 모드', short: '뮤즈 비상', desc: '피클과 클로드의 토큰이 모두 0일 때 씁니다. 뮤즈를 연결해 두면 AI를 정하지 않은 지시와 앞의 AI가 끝내지 못한 지시를 뮤즈가 맡습니다' },
] as const
export type ModeId = (typeof MODES)[number]['id']
export const isMode = (v: unknown): v is ModeId => MODES.some((m) => m.id === v)
/** 피클이 토큰을 다 써 다른 AI가 총괄 비서실을 대신하는 모드 */
export const isUrgent = (id?: ModeId) => id === 'duet' || id === 'muse'
export const modeOf = (id?: ModeId) => MODES.find((m) => m.id === id) ?? MODES[0]

export interface Project {
  id: string
  name: string
  version?: string
  desc: string
  tags: Tag[]
  division: DivisionId
  status: Status
  progress: number
  url?: string
}

export const PROJECTS: Project[] = [
  { id: 'ironfront', name: 'IRONFRONT', version: 'v0.5.0', desc: '브라우저에서 바로 즐기는 3D 거점전 FPS · ‘해안 상륙작전’ 진행 중', tags: ['게임'], division: 'dev', status: 'active', progress: 45, url: 'https://ironfront-fps.pages.dev' },
  { id: 'speakflow', name: 'SpeakFlow', version: 'v11.0', desc: '듣고 따라 말하고 AI와 대화하는 영어 학습 앱', tags: ['웹앱', '학습'], division: 'career', status: 'active', progress: 90, url: 'https://speakflow-en.pages.dev' },
  { id: 'today-space', name: '오늘우주', desc: '우주정거장 관측과 로켓 발사 일정을 보는 웹앱', tags: ['웹앱'], division: 'dev', status: 'done', progress: 100, url: 'https://space-intel-chi.vercel.app' },
  { id: 'vivi', name: '비비의 찻잎 언덕', version: 'v6', desc: '여덟 스테이지를 달리는 2D 액션 플랫포머', tags: ['게임'], division: 'dev', status: 'done', progress: 100, url: 'https://vivi-tea-leaf-hill.pages.dev' },
  { id: 'orbit', name: 'Orbit Academy', desc: '궤도 원리를 배우는 학습 앱 · 테스트 221/221 통과', tags: ['학습'], division: 'career', status: 'done', progress: 100, url: 'https://satellite-attitude-classroom.vercel.app' },
  { id: 'cell-scientist', name: 'Cell-Scientist', version: 'v2', desc: '모의심사 84.5점 · pytest 35/35 통과', tags: ['공모전'], division: 'contest', status: 'review', progress: 90 },
  { id: 'daesung-ad', name: '대성 AI 광고 4편', version: 'D v2', desc: 'AI로 만든 광고 영상 4편(D v2 · C v1 · A v4 · B v3) · 최종 QA FAIL 0건', tags: ['영상'], division: 'media', status: 'review', progress: 85 },
  { id: 'genrank', name: 'GenRank 동네 호명부', desc: '공모전 출품작 · 6차 제출 완료 · Tier 3 종료', tags: ['공모전'], division: 'contest', status: 'done', progress: 100 },
  { id: 'sangju', name: '상주시 대표축제 HWPX', desc: '축제 공모전 제안서 문서', tags: ['공모전'], division: 'contest', status: 'review', progress: 80 },
  { id: 'ceo-hq', name: '범용 비서실', version: 'v2.16', desc: '지금 보고 있는 경영 대시보드', tags: ['웹앱'], division: 'dev', status: 'active', progress: 75 },
]

export interface Contest {
  id: string
  name: string
  /** KST 기준 `YYYY-MM-DDTHH:mm` */
  deadline: string
  tags: ContestTag[]
  memo: string
  // 아래는 2.0에서 더한 선택 항목이다. 예전 데이터에는 없다.
  host?: string
  field?: string
  prize?: string
  stage?: string
  score?: number | null
  /** 만점, 순위처럼 점수를 읽는 데 필요한 설명 */
  scoreNote?: string
  status?: string
  idea?: string
  approach?: string
  nextStep?: string
}

/** 진행 상태 입력칸의 추천 값. 다른 말도 적을 수 있다. */
export const CONTEST_STATUSES = ['준비', '작성', '검수', '검수 대기', '서명 대기', '제출 준비', '제출 완료', '재제출 가능']

export const CONTESTS: Contest[] = [
  {
    id: 'cell-scientist', name: 'Cell-Scientist 사전제안서', deadline: '2027-01-07T18:00', tags: ['0원', '승인 필요'], memo: '',
    host: '과기정통부 AI Co-Scientist Track 2', field: 'AI·연구 자동화', prize: '확인 필요',
    status: '제출 준비', stage: '사전제안서 v2 완성', score: 84.5, scoreNote: '모의심사 100점 만점, 70→84.5',
    idea: '세포 이미지 분석 실험 자동 설계·검증 보조', approach: 'PDF 6쪽+HWPX, pytest 35/35 공개 저장소로 방어하기', nextStep: '소속기관 승인 확인 대기(오늘) → 익명 팀명 확정 → 대표 최종 승인 후 제출',
  },
  {
    id: 'genrank', name: 'GenRank 동네 호명부', deadline: '2027-01-11T23:59', tags: ['0원', '재제출 가능'], memo: '',
    host: 'GenRank.com', field: '개발·영상 공모전', prize: '총 1,000만 원(개발 1위 300만 원)',
    status: '제출 완료', stage: '6차 제출 완료 · 47.5/80 · 164위/225 · Tier 3 종료', score: 47.5, scoreNote: '80점 만점 · 164위/225 · 평균 55.1 · 안정성 6.5→9.0',
    idea: '지역 호명·검색 노출을 견주는 Cite-Map', approach: 'AI 심사 피드백을 반영해 6차까지 재제출', nextStep: 'Tier 3 종료 — 추가 재제출 중단, Tier 1 집중',
  },
  {
    id: 'sangju', name: '상주시 대표축제', deadline: '2027-01-15T18:00', tags: ['0원', '승인 필요'], memo: '',
    host: '상주시', field: '축제 기획·아이디어', prize: '총 6,000만 원(대상 3,000만 원)',
    status: '서명 대기', stage: '공식 HWPX 1~6 작성 완료',
    idea: '상주 삼백야(三白夜)', approach: '공식 서식 2·3(3쪽·22쪽) 기획서로 정면 승부', nextStep: '주소·날짜·서명·동의 체크 후 제출 승인',
  },
  {
    id: 'daesung-ad', name: '대성 AI 광고', deadline: '2027-01-17T23:59', tags: ['0원', '승인 필요'], memo: '',
    host: '대성', field: 'AI 영상 광고', prize: '총 2,000만 원',
    status: '제출 준비', stage: '4편 최종 QA FAIL 0건 · 제출 패키지 완성', score: 81.8, scoreNote: '모의 4편: D v2 81.8 · C v1 81.5 · A v4 77.8 · B v3 76.8',
    idea: '원이 온다 D-ON! / 물의 전쟁 / 둥근 집 / 불을 끄고 공기를 켜다', approach: '0원 도구로 만든 4편, 공식 Google Form 확보(~2027-01-17 23:59)', nextStep: '청취·상업적 약관 확인 → 유튜브 업로드 + Google Form 4건 제출(대표 승인)',
  },
]

/** 확인: 직접 봤음, 주의: 봤고 고칠 점이 있음, 나머지는 아직 모르는 것이다. */
type Check = [state: 'ok' | 'warn' | 'todo' | 'unknown', note?: string]
export interface HostedApp {
  id: string
  name: string
  live: string
  /** 보조 주소 */
  mirror?: string
  host: 'Cloudflare' | 'Vercel'
  repo: string
  division: DivisionId
  /** 연결된 프로젝트. 없으면 진행률을 보이지 않는다. */
  projectId?: string
  headers: Check
  dependabot: Check
  visibility: string
  secrets: Check
}
/** 여덟 앱의 응답(200)과 보안 헤더를 직접 확인한 날. 실시간 값이 아니다. Dependabot 상태는 이날 다시 보지 못해(403) 앞서 확인한 값을 그대로 둔다. */
export const APPS_CHECKED = '2026-12-27'
const GITHUB = 'https://github.com/138707805/'
export const APPS: HostedApp[] = [
  { id: 'speakflow', name: 'SpeakFlow', live: 'https://speakflow-en.pages.dev', host: 'Cloudflare', repo: `${GITHUB}speakflow-en`, division: 'career', projectId: 'speakflow', headers: ['ok', '_headers 실측: CSP·HSTS·Permissions-Policy. X-Frame-Options 대신 CSP frame-ancestors none'], dependabot: ['todo', '알림 꺼짐'], visibility: '비공개', secrets: ['todo'] },
  { id: 'today-space', name: '오늘우주', live: 'https://space-intel-chi.vercel.app', host: 'Vercel', repo: `${GITHUB}Algorithm`, division: 'dev', projectId: 'today-space', headers: ['ok', 'CSP·HSTS·X-Frame-Options 실측'], dependabot: ['todo', '알림 꺼짐'], visibility: '비공개', secrets: ['todo'] },
  { id: 'ironfront', name: 'IRONFRONT', live: 'https://ironfront-fps.pages.dev', host: 'Cloudflare', repo: `${GITHUB}ironfront-fps`, division: 'dev', projectId: 'ironfront', headers: ['ok', '_headers 실측: CSP·HSTS·X-Frame-Options'], dependabot: ['todo', '알림 꺼짐'], visibility: '공개', secrets: ['todo'] },
  { id: 'vivi', name: '비비의 찻잎 언덕', live: 'https://vivi-tea-leaf-hill.pages.dev', host: 'Cloudflare', repo: `${GITHUB}vivi-tea-leaf-hill`, division: 'dev', projectId: 'vivi', headers: ['ok', '_headers 실측: CSP·HSTS·X-Frame-Options'], dependabot: ['todo', '알림 꺼짐'], visibility: '비공개', secrets: ['todo'] },
  { id: 'judo-pulse', name: 'judo-pulse', live: 'https://just-judo-news.pages.dev', mirror: 'https://judo-pulse.pages.dev', host: 'Cloudflare', repo: `${GITHUB}judo-pulse`, division: 'dev', headers: ['ok', '_headers 적용·위반 0건(1차 감사)'], dependabot: ['todo', '알림 꺼짐'], visibility: '공개', secrets: ['todo'] },
  { id: 'orbit', name: 'Orbit Academy', live: 'https://satellite-attitude-classroom.vercel.app', host: 'Vercel', repo: `${GITHUB}satellite-attitude-training`, division: 'career', projectId: 'orbit', headers: ['warn', 'CSP 없음. HSTS·X-Frame-Options·Permissions-Policy 실측'], dependabot: ['todo', '알림 꺼짐'], visibility: '비공개(확인 필요)', secrets: ['todo'] },
  { id: 'portfolio', name: 'beomyong-portfolio', live: 'https://beomyong-portfolio.pages.dev', host: 'Cloudflare', repo: `${GITHUB}beomyong-portfolio`, division: 'career', headers: ['ok', '_headers 적용·위반 0건(1차 감사)'], dependabot: ['todo', '알림 꺼짐'], visibility: '공개', secrets: ['todo'] },
  { id: 'ceo-hq', name: '범용 비서실', live: 'https://ai-company-hq-3y8.pages.dev', host: 'Cloudflare', repo: `${GITHUB}ai-company-hq`, division: 'dev', projectId: 'ceo-hq', headers: ['ok', '_headers 적용·위반 0건(1차 감사). CSP·HSTS·microphone=(self)'], dependabot: ['todo', '알림 꺼짐'], visibility: '공개', secrets: ['ok', 'privacy.test.ts 통과'] },
]
/** 위에 없는 앱. 공개 저장소만 적는다. 비공개 앱은 이름도 여기 적지 말고 보안실에서 직접 추가한다. */
export const MORE_APPS: { name: string; note?: string; repo: string }[] = [
  { name: 'claude-approver', repo: `${GITHUB}claude-approver` },
  { name: 'genrank-cite-map', note: '브랜드의 AI 추천 격차 진단', repo: `${GITHUB}genrank-cite-map` },
  { name: 'safe-lease-check', note: '자취·전월세 계약 함정 판독 · 8cd0c05 배포(96/96)', repo: `${GITHUB}safe-lease-check` },
  { name: 'submitcheck', note: '제출 전 규정·누락·감점 점검', repo: `${GITHUB}submitcheck` },
  { name: 'contest-doc-agent', note: '공모전·제출 서류 관리', repo: `${GITHUB}contest-doc-agent` },
  { name: 'wonseo-reader', note: '원서 읽기 공부 도우미', repo: `${GITHUB}wonseo-reader` },
]

export const STAGES = ['기획', '콘티', '키프레임', '클립 생성', '믹싱/렌더링', '검수', '완료'] as const

export const VIDEOS = [
  { id: 'daesung-a', name: '대성 AI 광고 A', stage: 5 },
  { id: 'daesung-b', name: '대성 AI 광고 B', stage: 5 },
  { id: 'genrank-demo', name: 'GenRank 시연 영상', stage: 3 },
  { id: 'sangju-promo', name: '상주시 홍보 영상', stage: 1 },
]

export const TOOL_GROUPS = [
  {
    id: 'builtin', title: '내장 0원', badge: '사용 가능', note: '추가 비용 없이 바로 씁니다',
    tools: [
      ['이미지 생성', '키프레임과 콘티 이미지를 만듭니다'],
      ['영상 생성', '키프레임을 짧은 클립으로 바꿉니다'],
      ['TTS/보이스', '내레이션과 대사 음성을 만듭니다'],
      ['BGM/사운드', '배경음악과 효과음을 만듭니다'],
      ['ffmpeg 렌더링', '클립·음성·자막을 합쳐 최종 파일로 냅니다'],
    ],
  },
  {
    id: 'pending', title: '연동 승인 대기', badge: '승인 대기', note: '대표가 승인한 뒤에 연결합니다',
    tools: [
      ['무료 영상 편집기', '컷 편집과 자막을 손으로 다듬을 때 씁니다'],
      ['오픈소스 이미지 워크플로', '내 컴퓨터에서 이미지 생성 과정을 세밀하게 조절합니다'],
      ['오픈소스 음성 인식', '음성에서 자막 초안을 뽑습니다'],
      ['무료 음원 라이브러리', '사용 조건을 확인한 배경음악을 가져옵니다'],
    ],
  },
  {
    id: 'avoid', title: '비추천', badge: '사용 안 함', note: '0원 모드나 약관에 어긋날 수 있습니다',
    tools: [
      ['크레딧 결제형 영상 생성', '만들 때마다 유료 크레딧이 듭니다'],
      ['월 구독형 음성 복제', '구독료가 들고 목소리 권리 문제가 생길 수 있습니다'],
      ['비공식 자동화·우회 도구', '서비스 약관 위반으로 계정이 막힐 수 있습니다'],
      ['출처 불명 음원·폰트', '상업적 이용 권리를 확인할 수 없습니다'],
    ],
  },
] as const

export const LAWS = [
  { title: '0원 모드', body: '유료 API·크레딧·에셋 없이 일합니다. 비용이 생길 일은 멈추고 승인부터 받습니다.' },
  { title: '클로드 코드 우선 원칙', body: '구현·테스트·디버깅은 Claude Code(Opus 5.6 엑스트라)에 맡깁니다. 비서실은 검수·머지·배포만 합니다.' },
  { title: '보안 & 겸직 게이트', body: '대외 산출물에 민감 분야, 소속, 개인정보를 0건으로 유지합니다. 내보내기 전에 반드시 검사합니다.' },
  { title: '승인 게이트', body: '돈, 전화, 외부 승인이 필요한 건은 먼저 승인받습니다.', exception: '무료·온라인이고 외부 승인이 필요 없는 공모전은 마감이 임박하면 알린 뒤 대리 제출합니다.' },
  { title: '냉정한 보고 원칙', body: '근거와 수치, 한계를 있는 그대로 보고합니다. 안 된 것은 안 됐다고 씁니다.' },
]

/** RULES.md 제7~9조. 제6조(권한대행)는 views/Acting.tsx가 보여 준다. */
export const RULES = [
  { title: '무료 혜택·만료권 자동 소진(Use-It-or-Lose-It)', body: '버려지면 손해이고 비용 0원·계정 손실 0건인 만료 예정 무료 혜택은 따로 지시가 없어도 만료 전에 자동으로 소진·활용하고 사후에 보고합니다. 만료 전날 또는 만료일 04:10(토큰 충전 직후)에 자동 실행을 등록합니다. 유료 전환 위험·자동 결제·약관 동의·전화·소속기관 승인·데이터 삭제는 절대 자동으로 실행하지 않습니다. 예외는 없습니다.' },
  { title: '신규 사이트 Google 로그인 우선 & 무응답 시 선행 처리', body: '처음 이용하거나 가입하는 사이트는 Google 로그인(대표 Google 계정)을 기본 원칙으로 하고, Google 로그인이 없을 때만 다른 방법을 확인합니다. 승인·본인 확인 질문에 답이 늦어지면 전체를 세우지 않고, 승인이 필요 없는 0원·안전 작업부터 먼저 처리합니다.' },
  { title: 'PC 의존 제거 & 클라우드 우선', body: '대표가 PC 앞에 없어도 개발·테스트·배포·감시·보고가 끊기지 않게 claude.ai/code·GitHub·Cloudflare·볼트·클라우드 API 기준으로 설계하고 실행합니다. 폰에서 바로 못 끝내거나 PC가 빠른 항목은 헤매지 않고 즉시 [PC 대기] 묶음으로 분리해 보고합니다. 핵심 산출물·문서·제출 패키지는 클라우드/워크스페이스에 보관합니다.' },
]

export const DAILY = [
  { time: '00:00~04:00', title: '야간 배치', body: '테스트, 렌더링처럼 오래 걸리는 작업을 돌립니다' },
  { time: '08:30', title: '모닝 브리핑', body: '야간 결과, 다가오는 마감, 승인 대기 건을 보고합니다' },
  { time: '주간·수시', title: '실행', body: '대표 지시와 본부별 작업을 처리합니다' },
]

export const WEEKLY = [
  { time: '일요일', title: '한 주 정리', body: '진행률과 완료 건을 맞추고 다음 마감을 확인합니다' },
  { time: '월요일', title: '우선순위 확정', body: '이번 주에 끝낼 일과 본부별 담당을 정합니다' },
]

export const CHECKLIST = [
  { id: 'night', label: '야간 배치 결과 확인' },
  { id: 'briefing', label: '모닝 브리핑 읽기' },
  { id: 'deadline', label: 'D-7 이내 마감 확인' },
  { id: 'approval', label: '검수·승인 대기 건 처리' },
  { id: 'cost', label: '지출 0원 유지 확인' },
  { id: 'security', label: '대외 산출물 보안 점검' },
]
