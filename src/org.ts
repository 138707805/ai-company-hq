// 조직도 카드와 부 상세 화면에 보여 주는 산하 팀과 담당 AI. ai-company/ORG.md(2026-12-27) 기준.
import type { Heartbeat } from './acting'
import type { UnitId } from './data'
import type { ProviderId, ProviderStatus } from './providers'

/** 팀 상태: 가동(기본) 또는 예비·휴면 */
export type TeamState = 'active' | 'reserved'
export interface OrgTeam {
  name: string
  /** 한 줄 설명 — 부 상세 화면과 말풍선(title)에 쓴다. */
  note: string
  state?: TeamState
}

/** 담당 AI 종류 — 실제로 연결된 AI(connected), 서버 시크릿으로 따로 연결된 0원 AI(independent), 실행 도구(tool), 수동(manual), 미연결(unconnected)을 색으로 나눈다. */
export type AiKind = 'connected' | 'independent' | 'tool' | 'manual' | 'unconnected'
export const AI_KINDS: readonly AiKind[] = ['connected', 'independent', 'tool', 'manual', 'unconnected']
export const AI_KIND_LABEL: Record<AiKind, string> = {
  connected: '연결됨',
  independent: '독립 연동',
  tool: '도구',
  manual: '수동',
  unconnected: '미연결',
}
export const AI_KIND_HINT: Record<AiKind, string> = {
  connected: '실제로 연결돼 지시·보고를 주고받는 AI',
  independent: 'Cloudflare 서버 시크릿으로 따로 연결된 0원 AI (피클 볼트와 별개)',
  tool: '0원 실행 도구 (상시 연결 AI 아님)',
  manual: '사람이 직접 실행',
  unconnected: '연동 준비만 됨 (미연결)',
}
export interface OrgAi {
  name: string
  kind: AiKind
  note: string
  /** 비서 AI 연결 상태(live.agents)를 확인할 때 쓰는 id */
  aiId?: 'pickle' | 'claude' | 'muse' | 'dots' | 'aside'
  /** Cloudflare Pages 서버 시크릿으로 따로 연동한 0원 AI의 등록 여부(`/api/providers`)를 확인할 때 쓰는 id */
  provider?: ProviderId
}
export interface OrgStaff {
  teams: readonly OrgTeam[]
  ais: readonly OrgAi[]
  /** ai-company/ORG.md `## 부서별 실제 사용 도구`와 같은 목록. 카드와 부 상세 머리말에 작은 태그로 적는다. */
  tools: readonly string[]
  /** 카드와 상세 화면에 함께 적는 자동 추적 한 줄. 없으면 적지 않는다. */
  auto?: string
}

/** 예비·휴면 팀의 표시 이름 */
export const teamLabel = (team: OrgTeam) => (team.state === 'reserved' ? `${team.name} (예비 · 휴면)` : team.name)

/** 산하 팀이 없는 부에 적는 말 */
export const NO_TEAM = '산하 팀 없음 · 부 자체 수행'

export const ORG_STAFF: Record<UnitId, OrgStaff> = {
  security: {
    teams: [{ name: '원격·인프라팀', note: 'Chrome 원격 데스크톱과 GitHub·Cloudflare·Render·Google·Anthropic·NCP 관리자 콘솔 직행 허브 (비밀번호·PIN·관리자 키는 웹앱에 저장 0)' }],
    tools: ['Vault', 'GitHub Webhook', 'Chrome 원격 데스크톱', 'privacy.test.ts'],
    ais: [
      { name: '브라우저 로컬 분석', kind: 'tool', note: '계정·헤더·시크릿·포렌식 점검을 브라우저 안에서만 실행' },
      { name: '클로드 듀엣', kind: 'connected', aiId: 'claude', note: '보안 감사 보조 — 연결 코드, 연결 시에만 동작' },
    ],
  },
  qa: {
    teams: [{ name: '탈AI·자연스러움 검수팀', note: '음성·영상·디자인·자막·카피의 AI 티를 잡아 반려·재작업 — 제작 부와 분리해 셀프 통과를 막음 (제10조)' }],
    tools: ['Playwright', 'vitest', '탈AI 5대 게이트', 'FFmpeg 오디오/프레임 확인'],
    ais: [
      { name: 'GPT 닷츠', kind: 'connected', aiId: 'dots', note: '만든 AI와 다른 뇌의 교차 검수 — MCP OAuth 연결' },
      { name: 'Workers AI', kind: 'tool', note: '0원 보조 검수' },
      { name: 'OpenRouter :free', kind: 'independent', provider: 'openrouter', note: '교차 검수 · Venice 대체 오픈웨이트 백업 · 0원 폴백 3순위 (:free 모델만)' },
      { name: '어사이드', kind: 'unconnected', aiId: 'aside', note: '교차 검수 후보 — 연동 준비됨 (미연결)' },
      { name: '클로드 듀엣', kind: 'connected', aiId: 'claude', note: '피클·클로드 코드가 만든 결과 재확인 — 연결 코드, 연결 시에만 동작' },
    ],
  },
  legal: {
    teams: [{ name: '0원 법률 허브', note: '법제처 국가법령정보센터 무료 오픈 API 연동 준비 + 로톡 무료 공개 검색·상담 링크 (슈퍼로이어 유료 MCP 제외)' }],
    tools: ['국가법령정보센터 무료 API', '로톡 공개 검색 링크'],
    ais: [
      { name: '브라우저 로컬 분석', kind: 'tool', note: '법령·약관·개인정보 점검을 브라우저 안에서만 실행' },
      { name: '클로드 듀엣', kind: 'connected', aiId: 'claude', note: '약관·리스크 감사 보조 — 연결 코드' },
    ],
  },
  dev: {
    teams: [{ name: '유지보수팀', note: '배포한 앱 8곳 라이브 상태·헬스 점검, 서버/CI 장애 대응, 라이브러리·패치 업데이트, 깨진 링크·회귀 버그 수정' }],
    tools: ['GitHub', 'Cloudflare Pages/Workers/KV/D1', 'Playwright', 'TypeScript'],
    ais: [{ name: 'Claude Code', kind: 'tool', note: 'Opus 5.6 엑스트라 · 클라우드 세션 (월정액)' }],
  },
  contest: {
    teams: [],
    tools: ['HWP/HWPX·PDF 생성기', 'Google Form', 'YouTube Studio', '투명 서명 PNG'],
    ais: [
      { name: 'Claude Code', kind: 'tool', note: 'Opus 5.6 엑스트라 · 공모전 탐색·제안서·모의심사' },
      { name: 'Gamma', kind: 'independent', provider: 'gamma', note: '발표 자료(프레젠테이션) 생성 (Cloudflare 서버 시크릿)' },
      { name: '클로드 듀엣', kind: 'connected', aiId: 'claude', note: '자료 조사·제안서 초안·마감 알림 — 연결 코드, 연결 시에만 동작' },
    ],
  },
  media: {
    teams: [],
    tools: ['FFmpeg', 'Python(Pillow·NumPy)', 'Google Flow(수동)', 'Google Drive'],
    ais: [
      { name: '클로드 코드', kind: 'tool', note: '기획·대본·모션그래픽·ffmpeg 자동 편집 조립' },
      { name: '내장 AI', kind: 'tool', note: '이미지·영상 클립·TTS·음악 생성 (0원)' },
      { name: 'Google Flow', kind: 'manual', note: '일 무료 50크레딧 · 사람이 직접 만들어 옴' },
      { name: 'Groq', kind: 'independent', provider: 'groq', note: '자막·오타 점검 보조 · 공개 요약 · 0원 폴백 2순위 (Cloudflare 서버 시크릿)' },
    ],
  },
  career: {
    teams: [{ name: '해외 대학원팀', note: '해외 석사과정 자동 추적 — UT Austin MSAI · 조지아텍 OMSCS · UIUC Online MCS (온라인·병행 가능 우선). 지원 시기·마감·어학·학비·장학금·서류를 쉬운 말로 정리하고 일정관리부 캘린더 통합팀과 협업' }],
    tools: ['Cloudflare Pages', 'PDF 생성기', '공식 대학원 요강 링크', 'SpeakFlow'],
    ais: [
      { name: 'Claude Code', kind: 'tool', note: 'Opus 5.6 엑스트라 · 포트폴리오·학습 도구' },
      { name: '피클', kind: 'connected', aiId: 'pickle', note: '메일·캘린더·Drive 직접 접근 (실시간 자동 연동)' },
      { name: 'Gamma', kind: 'independent', provider: 'gamma', note: '해외 대학원·포트폴리오 발표 자료 생성 (Cloudflare 서버 시크릿)' },
    ],
  },
  intel: {
    teams: [
      { name: 'OSINT팀', note: 'AI·우주/발사·외교/국제안보 공개 뉴스·외신·보도자료·정책 요약과 공개 출처 기반 국제분쟁·위기징후 분석' },
      { name: 'GEOINT·IMINT팀', note: 'Sentinel-2·Landsat 8/9·NASA Worldview·FIRMS·OSM의 공개 영상과 지형을 촬영일과 함께 분석 (비공개·상업 정찰 영상 제외)' },
      { name: '재난정보팀', note: '기상특보·지진(기상청/USGS)·호우/태풍/폭설/산불/미세먼지·공공 재난 알림 모니터링과 생활권·이동 경로 안전 요약' },
      { name: '사이버방어팀', note: '공개 CVE/NVD 취약점·KISA/CISA·클라우드 보안 공지 추적과 방어 체크리스트' },
    ],
    tools: ['RSS·공개 뉴스', '기상청·재난문자', '공개 OSINT', 'Apple Weather·AirKorea'],
    ais: [
      { name: 'Claude', kind: 'tool', note: 'Opus 5.6 엑스트라 · 심층 공개출처 종합 분석' },
      { name: 'Workers AI', kind: 'tool', note: '0원 공개 피드 요약' },
      { name: 'Gemini', kind: 'independent', provider: 'gemini', note: '공개 자료 조사 · 0원 폴백 4순위 (Cloudflare 서버 시크릿)' },
      { name: 'Groq', kind: 'independent', provider: 'groq', note: '공개 요약 · 0원 폴백 2순위 (Cloudflare 서버 시크릿)' },
      { name: '클로드 듀엣', kind: 'connected', aiId: 'claude', note: '뉴스·공개 자료 조사와 요약 — 연결 코드, 연결 시에만 동작' },
    ],
  },
  schedule: {
    teams: [
      { name: '캘린더 통합팀', note: 'Google·NAVER·TimeTree(Wonderful 3) 3중 일정 동기화·충돌 탐지·교대근무 대조·D-day 알림' },
      { name: '대외협력·예약팀', note: '식당·병원·모임 예약, 장소 탐색, 문의/민원 초안, 주문/배송 추적 (전화·결제·외부 최종 발송은 CEO 선승인)' },
      { name: '건강관리팀', note: '국가건강검진·치과 스케일링·교대근무 수면/컨디션 점검·병원 방문 일정 (웨어러블 API 미연결)' },
    ],
    tools: ['Google Calendar', 'NAVER Calendar', 'TimeTree (Wonderful 3)', 'Maps'],
    ais: [{ name: '피클', kind: 'connected', aiId: 'pickle', note: 'Google·NAVER·TimeTree 3중 캘린더 직접 접근 (실시간 자동 연동)' }],
  },
  cost: {
    teams: [],
    tools: ['Cloudflare 한도 알림', 'GitHub Actions 사용량', '0원 모드 게이트'],
    ais: [
      { name: 'Workers AI', kind: 'tool', note: '0원 집계·브리핑 보조' },
      { name: '클로드 듀엣', kind: 'connected', aiId: 'claude', note: '앱별 오류·사용 한도 점검 — 연결 코드, 연결 시에만 동작' },
    ],
  },
  benefits: {
    teams: [{ name: '마케팅팀', state: 'reserved', note: '재직 중(겸직 안전선)에는 시장조사·가격 가설·소개 문구 초안만 준비하고, 퇴직·사업자 등록 후 실전 가동' }],
    tools: ['무료·할인·청년/안양시 혜택 추적', '공모전 상금 기대값 표'],
    auto: '무료 증정·할인·쿠폰·청년/안양시/지원 혜택 자동 추적',
    ais: [
      { name: '피클', kind: 'connected', aiId: 'pickle', note: '혜택·캘린더 추적 (실시간 자동 연동)' },
      { name: 'Workers AI', kind: 'tool', note: '혜택 정리·브리핑 보조' },
    ],
  },
}

export interface AiState {
  kind: AiKind
  label: string
  note: string
}

/** 담당 AI의 지금 상태. 실시간 연결 목록(live.agents)이 있으면 실제 신호를 따르고, 없으면 ORG.md 기준 값을 쓴다.
 * 서버 시크릿으로 따로 연동한 0원 AI(provider)는 `/api/providers`로 확인한 등록 여부(providers)를 따른다. */
export function aiStateOf(ai: OrgAi, agents: readonly Heartbeat[] = [], providers: ProviderStatus | null = null): AiState {
  if (ai.provider) {
    if (providers) {
      if (providers[ai.provider]) return { kind: 'independent', label: '독립 연동됨', note: ai.note }
      return { kind: 'unconnected', label: AI_KIND_LABEL.unconnected, note: `${ai.note} · 서버 시크릿 미등록` }
    }
    return { kind: 'independent', label: '확인 전', note: `${ai.note} · 로그인하면 서버 등록 상태를 확인합니다` }
  }
  if (ai.aiId && agents.length) {
    const agent = agents.find((a) => a.id === ai.aiId)
    if (agent) {
      if (agent.seen) return { kind: 'connected', label: AI_KIND_LABEL.connected, note: ai.note }
      if (ai.kind === 'connected') return { kind: 'unconnected', label: AI_KIND_LABEL.unconnected, note: `${ai.note} · 아직 실시간 신호 없음` }
    } else if (ai.kind === 'connected') {
      return { kind: 'unconnected', label: AI_KIND_LABEL.unconnected, note: `${ai.note} · 이 기기의 실시간 연결 목록에 없음` }
    }
  }
  return { kind: ai.kind, label: AI_KIND_LABEL[ai.kind], note: ai.note }
}
