// 검수실의 5대 독립 검수 게이트와 검수 큐, 판정. 화면, 요약 보고, 저장소 검사, functions/api/hq.ts가 함께 쓴다.
// ④ 탈AI·자연스러움 게이트(제10조)는 검수실 산하 탈AI·자연스러움 검수팀이 본부와 따로 판정한다.
import { STATUSES, UNITS, type Status, type UnitId } from './data'
import { cleanText, isRecord, kstMinute, mergeProjects, type ProjectOverlay } from './logic'

/** 순서는 data.ts의 QA_DIRECT.parts와 같다. */
export const QA_GATES = [
  { id: 'rule', name: '규정·금지어 0건' },
  { id: 'facts', name: '수치·출처·테스트 통과' },
  { id: 'look', name: '화면·워터마크·양식 육안 확인' },
  { id: 'anti', name: '탈AI·자연스러움 기준 통과(제10조)' },
  { id: 'ceo', name: '제출/배포 전 CEO 선승인 확인' },
] as const
export type GateId = (typeof QA_GATES)[number]['id']

const VERDICTS = ['pass', 'reject'] as const
export type Verdict = (typeof VERDICTS)[number]
export const isVerdict = (v: unknown): v is Verdict => VERDICTS.some((x) => x === v)
export const MAX_REASON = 200
/** 한 번 눌러 바로 반려하는 사유 */
export const REJECT_PRESETS = ['디자인/여백 수정', '수치·근거 보완', '보안/규정 재확인']
export const CHECKER = '검수실(피클)'
export const UNMEASURED = '아직 실측 검수 전'
/** 영상·음성은 AI가 미세한 뉘앙스까지 다 듣지 못하므로 보고에 빠뜨리지 않는 정직 배지 */
export const LISTEN_BADGE = '청취 확인 필요'

/** 게이트의 실측 근거. ok는 확인을 마쳐 처음부터 체크해 두고, part는 일부만 확인했고, wait는 아직 남은 일이다. */
export type Proof = readonly [state: 'ok' | 'part' | 'wait', text: string]
export interface QaItem {
  id: string
  name: string
  division: UnitId
  /** 마감. `YYYY-MM-DD` 또는 `YYYY-MM-DDTHH:mm`(KST) */
  at?: string
  note: string
  /** 판정에 따라 상태가 함께 바뀌는 프로젝트의 id */
  linkedProject?: string
  /** 큐에만 있다. 없으면 아직 실측하지 않은 것이다. */
  proof?: Record<GateId, Proof>
  /** 영상·음성이라 귀로 들어야 하는 항목. 카드와 보고서에 ‘청취 확인 필요’ 배지를 붙인다. */
  listen?: boolean
}
/** 항목마다 남기는 확인과 판정 */
export interface QaMark {
  gates: GateId[]
  verdict?: Verdict
  /** 판정한 시각(ISO) */
  at?: string
  /** 반려 사유 */
  reason?: string
  /** 판정하면서 바꾼 프로젝트의 원래 상태. 재검수하면 되돌린다. */
  from?: Status
}
export interface QaState {
  /** 화면의 [검수 요청]으로 더한 항목 */
  requests: QaItem[]
  marks: Record<string, QaMark>
}

/** 2026-12-26에 확인한 검수 큐. 그 뒤의 항목은 [검수 요청]으로 들어온다. */
export const QA_QUEUE: QaItem[] = [
  { id: 'cell-scientist-v3', name: 'Cell-Scientist v3 폴리싱', division: 'contest', at: '2027-01-07T18:00', note: '모의심사 84.5점 · pytest 35/35 · 익명 팀명·소속 승인·최종 승인 대기', linkedProject: 'cell-scientist', proof: {
    rule: ['ok', '금지어·소속 문구 0건 · 블라인드 유지'],
    facts: ['ok', 'pytest 35/35 · 모의심사 84.5/100 · 순열검정 p<0.01'],
    look: ['ok', '공식 6쪽 PDF · 9.5pt/140% · 5장·참고문헌 분리 육안 확인'],
    anti: ['wait', '문서 탈AI 검수 전 — 번역투·1~2글자 고립 줄바꿈·템플릿 문구 확인 대기'],
    ceo: ['wait', '익명 팀명 확정 · 소속 승인 · 최종 제출 승인 필요'],
  } },
  { id: 'orbit-scientist', name: 'Orbit-Scientist 폴리싱', division: 'contest', at: '2027-01-07T18:00', note: 'Track 2 공개 예비안 83.5점 · pytest 통과', proof: {
    rule: ['ok', '공개 데이터 전용 · 금지어 0건'],
    facts: ['ok', 'pytest 48/48 · 모의 83.5/100'],
    look: ['ok', '공식 6쪽 PDF 육안 확인'],
    anti: ['wait', '문서 탈AI 검수 전 — 번역투·1~2글자 고립 줄바꿈·템플릿 문구 확인 대기'],
    ceo: ['wait', '예비안 채택 여부 · 익명 팀명 · 최종 제출 승인'],
  } },
  { id: 'sangju-v3', name: '상주 삼백야 v3 서식2·3', division: 'contest', at: '2027-01-15T18:00', note: '서식2 3쪽 65%·여유 12줄 · 금지어 0건 · 손글씨 서명 대기', linkedProject: 'sangju', proof: {
    rule: ['ok', '금지어 0건'],
    facts: ['ok', '방문객 12만 명 · 예산 11억 원 현실화'],
    look: ['ok', '서식 2 3쪽(여유 12줄) · 서식 3 23쪽 육안 확인'],
    anti: ['wait', '문서 탈AI 검수 전 — 번역투·1~2글자 고립 줄바꿈·템플릿 문구 확인 대기'],
    ceo: ['wait', '흰 종이 손글씨 서명 사진 1장 · 서식 1/4/5/6 확인'],
  } },
  { id: 'lovefruit-ab', name: '사랑의열매 A·B 폴리싱', division: 'contest', at: '2027-01-15', note: 'A 복지 누락 영수증 82/100 · B 수면 부채 상환소 80/100 · 서명 대기', proof: {
    rule: ['ok', '금지어 0건'],
    facts: ['ok', '모의 82/100 · 80/100 · 출처 검증'],
    look: ['ok', 'A4 정확히 2쪽 양식 폴리싱 완료'],
    anti: ['wait', '문서 탈AI 검수 전 — 번역투·1~2글자 고립 줄바꿈·템플릿 문구 확인 대기'],
    ceo: ['wait', '흰 종이 손글씨 서명 사진 1장'],
  } },
  { id: 'daesung-ad', name: '대성 AI 광고 4편 (D v2 · C v1 · A v4 · B v3)', division: 'media', at: '2027-01-17T23:59', note: '4편 최종 QA FAIL 0건 · 제출 패키지 완성 · 청취·상업적 약관 확인 대기', linkedProject: 'daesung-ad', listen: true, proof: {
    rule: ['ok', '워터마크 0건 · 공식 CI·제품 이미지 반영 · 복수 출품 제한 없음'],
    facts: ['part', 'D v2 81.8 · C v1 81.5 · A v4 77.8 · B v3 76.8 · 1920×1080 30fps · 30초 이상'],
    look: ['ok', '4편 규격·CI·고지·각주·워터마크 FAIL 0건'],
    anti: ['wait', '청취 확인 필요 · TTS 낭독체·컷 리듬 2.5~5초·색 보정 탈AI 검수 대기'],
    ceo: ['wait', '청취 확인·상업적 약관 확인 후 유튜브 + Google Form 최종 제출 승인'],
  } },
  { id: 'yuncho-v2', name: '《윤초》 v2 1차', division: 'media', at: '2027-01-30T23:59', note: '스토리리그 AI 예고편 112초 22컷 1차 컷', listen: true },
]

export type QaEntry = QaItem & QaMark & { /** 판정 시각. 마감(at)과 이름이 겹쳐 따로 둔다. */ judgedAt?: string }
/** 큐와 요청에 지금까지의 확인과 판정을 합친 목록. 저장한 것이 없으면 실측을 마친 게이트가 체크된 채로 시작한다. */
export const qaItems = (qa?: QaState): QaEntry[] =>
  [...QA_QUEUE, ...(qa?.requests ?? [])].map((item) => {
    const { at: judgedAt, ...mark } = qa?.marks[item.id] ?? { gates: QA_GATES.flatMap(({ id }) => (item.proof?.[id][0] === 'ok' ? id : [])) }
    return { ...item, ...mark, judgedAt }
  })
export const isOpen = (item: QaEntry) => !item.verdict
/** 확인을 마친 게이트의 수 */
export const gateCount = ({ gates }: Pick<QaMark, 'gates'>) => QA_GATES.filter((g) => gates.includes(g.id)).length
export const isCleared = ({ gates }: Pick<QaMark, 'gates'>) => QA_GATES.every((g) => gates.includes(g.id))
/** 통과했고 CEO의 결재가 남은 항목. 연결된 프로젝트가 있으면 그 결재를 따른다. */
export function qaWaiting(qa: QaState | undefined, overlay: ProjectOverlay) {
  const projects = mergeProjects(overlay)
  return qaItems(qa).filter((i) => i.verdict === 'pass' && (projects.find((p) => p.id === i.linkedProject)?.status ?? 'review') === 'review')
}
/** 조직도 칸에 적는 반려 한 줄. 없으면 undefined. */
export function rejection(qa: QaState | undefined, id: UnitId) {
  const all = qaItems(qa).filter((i) => i.division === id && i.verdict === 'reject')
  return all.length ? `반려${all.length > 1 ? ` ${all.length}건` : ''}: ${all[0].reason}` : undefined
}

const mark = (qa: QaState | undefined, id: string, change: QaMark): QaState => ({ requests: qa?.requests ?? [], marks: { ...qa?.marks, [id]: change } })
export const checkGate = (qa: QaState | undefined, { id, gates }: QaEntry, gate: GateId) =>
  mark(qa, id, { gates: gates.includes(gate) ? gates.filter((g) => g !== gate) : [...gates, gate] })
export const judged = (qa: QaState | undefined, { id, gates }: QaEntry, verdict: Verdict, now: number, reason: string, from?: Status) =>
  mark(qa, id, { gates, verdict, at: new Date(now).toISOString(), ...(verdict === 'reject' && { reason: cleanText(reason, MAX_REASON) }), ...(from && { from }) })
/** 큐에 더한다. 이미 있으면 저장한 확인과 판정을 지워 처음 상태에서 다시 검수한다. */
export function requested(qa: QaState | undefined, { id, name, division, note, linkedProject }: QaItem): QaState {
  const { [id]: _, ...marks } = qa?.marks ?? {}
  const requests = qa?.requests ?? []
  return { marks, requests: qaItems(qa).some((i) => i.id === id) ? requests : [...requests, { id, name, division, note, linkedProject }] }
}
/** 판정에 맞춘 연결 프로젝트의 상태. 통과는 결재 대기로 올리고, 반려는 결재 대기였을 때만 내린다. */
export const statusAfter = (verdict: Verdict, status: Status): Status => (verdict === 'pass' ? 'review' : status === 'review' ? 'active' : status)

export interface QaLog {
  id: string
  name: string
  division: UnitId
  verdict: Verdict
  /** 근거나 반려 사유 한 줄 */
  note: string
  tests: string
  /** 판정한 시각 `YYYY-MM-DD HH:mm`(KST) */
  at: string
  by: string
}
/** 이미 끝나 배포까지 한 검수 */
export const QA_HISTORY: QaLog[] = [
  { id: 'ceo-hq-v2.15.0', name: '범용 비서실 v2.15.0', division: 'dev', verdict: 'pass', note: '0원 Web Push(BY 알림) · 홈 최상단 비서실 보고 · AI 업무 게시판 반영 수리 · 정보본부 Claude · PR #29 · main 7861177 배포', tests: '단위 1187/1187 · E2E 357/357 · 라이브 15/15', at: '2026-12-27 11:42', by: CHECKER },
  { id: 'ceo-hq-v2.14.0', name: '범용 비서실 v2.14.0', division: 'dev', verdict: 'pass', note: '30일 로그인 유지 세션 쿠키 · 구버전 캐시 자동 차단 · 버전 배지 · PR #28 · main fe16954 배포', tests: '단위 1112/1112 · E2E 345/345 · 라이브 13/13', at: '2026-12-27 10:23', by: CHECKER },
  { id: 'ceo-hq-v2.13.0', name: '범용 비서실 v2.13.0', division: 'dev', verdict: 'pass', note: '명령창 모바일 중복 렌더 수리 · 서버 전송 상태·1탭 토큰 연결 · 개발본부 유지보수팀 · PR #27 · main ea54b07 배포', tests: '단위 1066/1066 · E2E 333/333 · 라이브 20/20', at: '2026-12-27 08:59', by: CHECKER },
  { id: 'ceo-hq-v2.12.0', name: '범용 비서실 v2.12.0', division: 'dev', verdict: 'pass', note: '실→본부→팀 명칭 통일 · 보안실 원격·인프라팀 · 정보본부 4팀 · 업무 분배표 · PR #26 · main 30b3413 배포', tests: '단위 1042/1042 · E2E 325/325 · 라이브 18/18', at: '2026-12-27 04:55', by: CHECKER },
  { id: 'ceo-hq-v2.11.0', name: '범용 비서실 v2.11.0', division: 'dev', verdict: 'pass', note: '실익관리본부·4×2 대칭 조직도·정보본부 2팀·관리자 콘솔 허브·조직진단·서버 자동 대행 · PR #25 · main 1554103 배포', tests: '단위 993/993 · E2E 309/309 · 라이브 17/17', at: '2026-12-27 00:25', by: CHECKER },
  { id: 'ceo-hq-v2.10.0', name: '범용 비서실 v2.10.0', division: 'dev', verdict: 'pass', note: '연결 확인 토큰 검증 · GET /api/state 인증 · 대칭 조직도 · PR #24 · main 677ba6c 배포', tests: '단위 928/928 · E2E 291/291 · 라이브 13/13', at: '2026-12-26 23:21', by: CHECKER },
  { id: 'ceo-hq-v2.9.0', name: '범용 비서실 v2.9.0', division: 'dev', verdict: 'pass', note: '명령 조회·상태 API, 명령창 처리 상태, 범용 비서실·BY 로고 · PR #23 · main 7313b34 배포', tests: '단위 919/919 · E2E 279/279 · 라이브 9/9', at: '2026-12-26 17:42', by: CHECKER },
  { id: 'safelease-fix', name: 'SafeLease 수정본', division: 'dev', verdict: 'pass', note: 'main 8cd0c05 배포 · 라이브 3항목 검증 · Workers AI+규칙 엔진 3회 연속', tests: '단위 96/96', at: '2026-12-26 07:08', by: CHECKER },
  { id: 'ceo-hq-v2.3.1', name: '범용 비서실 v2.3.1', division: 'dev', verdict: 'pass', note: '모바일 5탭·첫 화면 KPI 맞춤 · PR #12 · main 2cb0c43 배포', tests: '단위 604/604 · E2E 220/220 · 라이브 29/29', at: '2026-12-25 20:42', by: CHECKER },
  { id: 'today-space-pr5', name: '오늘우주 PR #5', division: 'dev', verdict: 'pass', note: '필터 모순 0 · 390×844 라이브 검증 · Vercel 반영', tests: '단위 184/184 · E2E 190/190', at: '2026-12-25 16:58', by: CHECKER },
  { id: 'ironfront-pr6', name: 'IRONFRONT v0.4.0+PR #6', division: 'dev', verdict: 'pass', note: '그래픽 후처리·질감 · Cloudflare Pages 배포', tests: '단위 200/200', at: '2026-12-25 16:47', by: CHECKER },
  { id: 'speakflow-v11', name: 'SpeakFlow v11', division: 'career', verdict: 'pass', note: '실시간 단어 초록 점등 · 라이브 반영', tests: '단위 585/585 · E2E 418/418', at: '2026-12-25 16:17', by: CHECKER },
]
/** 저장된 판정을 최근 것부터 놓고, 그 아래에 끝난 검수를 잇는다. 재검수하면 그 판정은 빠진다. */
export const qaLog = (qa?: QaState): QaLog[] => [
  ...qaItems(qa)
    .flatMap((i) => (i.verdict ? [{ ...i, verdict: i.verdict, ms: Date.parse(i.judgedAt!) }] : []))
    .sort((a, b) => b.ms - a.ms)
    .map(({ id, name, division, verdict, reason, note, proof, ms }) => ({
      id, name, division, verdict, note: verdict === 'reject' ? `반려: ${reason}` : (proof?.rule[1] ?? note), tests: proof?.facts[1] ?? UNMEASURED, at: kstMinute(ms), by: proof ? CHECKER : '검수실',
    })),
  ...QA_HISTORY,
]

const isText = (v: unknown) => typeof v === 'string'
const isItem = (v: unknown) =>
  isRecord(v) && [v.id, v.name, v.note].every(isText) && UNITS.some((u) => u.id === v.division) && v.at === undefined && v.proof === undefined && (v.linkedProject === undefined || isText(v.linkedProject)) && (v.listen === undefined || typeof v.listen === 'boolean')
const isMark = (v: unknown) =>
  isRecord(v) &&
  Array.isArray(v.gates) &&
  v.gates.every((g) => QA_GATES.some(({ id }) => id === g)) &&
  (v.verdict === undefined || (isVerdict(v.verdict) && isText(v.at) && !Number.isNaN(Date.parse(v.at as string)))) &&
  (v.verdict !== 'pass' || isCleared(v as unknown as QaMark)) &&
  (v.verdict !== 'reject' || (isText(v.reason) && cleanText(v.reason, MAX_REASON) !== '')) &&
  (v.from === undefined || STATUSES.some((s) => s === v.from))
/** 저장된 값과 가져온 파일을 함께 검사한다. 게이트를 다 채우지 않은 통과와 사유 없는 반려도 거른다. */
export const isQa = (v: unknown): v is QaState => isRecord(v) && Array.isArray(v.requests) && v.requests.every(isItem) && isRecord(v.marks) && Object.values(v.marks).every(isMark)
