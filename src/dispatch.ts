// 전 부서 업무 분배표. 조직도와 헌법·SOP 화면이 그대로 보여 주고, 명령창의 분류(commands.ts)도 이 표의 낱말을 따른다.
import type { UnitId } from './data'

export interface Dispatch {
  no: number
  /** 담당의 id. 명령 분류가 쓴다. */
  unit: UnitId
  /** 명령 키워드·유형 */
  keywords: readonly string[]
  /** 담당 실·본부·팀 */
  owner: string
  /** 기본 자동화 경로 */
  automation: string
  /** 승인 게이트 */
  gate: string
}
export const DISPATCH_TITLE = '전 부서 업무 분배표'
export const DISPATCH: readonly Dispatch[] = [
  { no: 1, unit: 'dev', keywords: ['개발', '게임', 'PR', '테스트', '유지보수', '장애', '버그', '패치', '에러', 'Render'], owner: '개발본부 · 개발본부장(Claude Code) · 유지보수팀', automation: 'claude.ai/code Opus 5.6 엑스트라 · PR → GitHub 웹훅·15분 감시 → 검수실 4대 게이트 → 머지·배포(총괄 비서실)', gate: '검수실 통과 후 머지·배포' },
  { no: 2, unit: 'contest', keywords: ['공모전', '마감', '기대값'], owner: '공모전·전략본부', automation: 'Claude Code · 15분 감시 · 마감 D-Day', gate: '소속기관 승인·최종 제출은 대표 승인(무료·온라인 마감 임박은 알림 후 폴백)' },
  { no: 3, unit: 'media', keywords: ['영상', '광고', 'TTS', '자막'], owner: '영상·미디어본부', automation: '클로드 코드 (기획·모션그래픽·ffmpeg 편집 조립) + 내장 AI·Google Flow (클립·음성·음악 생성)', gate: '워터마크·약관 확인, 최종 제출은 대표 승인' },
  { no: 4, unit: 'career', keywords: ['대학원', '이직', '자격증', 'SpeakFlow'], owner: '커리어·학습본부', automation: 'Claude Code · 08:30 아침 브리핑', gate: '지원서·원본서류 제출은 대표 확인' },
  { no: 5, unit: 'intel', keywords: ['공개뉴스', '분쟁징후', '지형', '지구관측', '기상', '재난', '드론 사전 브리핑'], owner: '정보본부 (OSINT팀 · GEOINT·IMINT팀 · 재난정보팀 · 사이버방어팀 4팀 자동 분기)', automation: 'Claude (Opus 5.6 엑스트라 · 심층 공개출처 종합 분석) + RSS · Cloudflare Workers AI · Gemini', gate: '없음(읽기 전용·100% 공개 출처)' },
  { no: 6, unit: 'schedule', keywords: ['캘린더', '교대근무', '모임'], owner: '일정관리본부', automation: 'Google·NAVER 캘린더 · 08:30 브리핑 · 일 20:00 주간 보고', gate: '일정 추가는 자동(되돌릴 수 있음), 외부 초대·전화는 대표 승인' },
  { no: 7, unit: 'cost', keywords: ['한도', '크레딧', '0원'], owner: '비용관리본부', automation: '08:30 아침 브리핑 만료 알림 · 비용 실측', gate: '유료 전환·결제만 대표 승인(0원은 자동)' },
  { no: 8, unit: 'benefits', keywords: ['할인', '쿠폰', '지원금', '만료권'], owner: '실익관리본부 (예하 마케팅팀 예비·휴면)', automation: '08:30 아침 브리핑 만료 알림 · 수동 확인 지시', gate: '유료 결제·구매는 대표 승인, 마케팅팀은 재직 중 조사·초안만' },
  { no: 9, unit: 'security', keywords: ['보안', '웹훅', '원격PC', '침해신고'], owner: '보안실 (원격·인프라팀)', automation: 'GitHub 웹훅 · 15분 감시 · 관리자 콘솔 직행 허브 7곳(Chrome 원격 데스크톱 포함)', gate: '비밀번호·PIN·관리자 키 저장 0, 침해 신고(118·182)는 대표 직접' },
  { no: 10, unit: 'qa', keywords: ['품질', '금지어', '워터마크', '테스트 게이트'], owner: '검수실', automation: '4대 게이트 · Workers AI 보조', gate: '통과 건만 대표 결재(승인 대기), 반려는 원 담당으로 즉시 반환' },
  { no: 11, unit: 'legal', keywords: ['약관', '저작권', '겸직', '고소·고발 초안 보조'], owner: '법무실', automation: 'AI 법무 보조', gate: '공식 법적 의견·소송 대리·고소장 제출 대리 불가, 대표 확인 후 진행' },
]
