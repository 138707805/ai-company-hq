// 여러 AI를 한 회사처럼 다룬다: 권한대행 서열, 지시를 맡은 AI, AI가 서버로 올린 보고. 화면과 functions/api/agent가 함께 쓴다.
import type { Artifact } from './artifact'
import type { Command } from './commands'
import { isUrgent, modeOf, type ModeId } from './data'
import { isRecord } from './logic'

/** 순서와 rank가 총괄 비서실의 권한대행 서열이다. 누가 지금 총괄인지는 acting.ts가 신호로 정한다. sealed는 아래 SEALED를 대하는 권한이다. */
export const AIS = [
  { id: 'pickle', name: '피클', short: '피클', rank: 1, title: '피클 총괄 비서실', sealed: 'ceo' },
  { id: 'claude', name: '클로드 듀엣', short: '듀엣', rank: 2, title: '클로드 듀엣 (Claude Duet)', sealed: 'ceo' },
  { id: 'muse', name: '뮤즈', short: '뮤즈', rank: 3, title: '뮤즈 (Muse)', sealed: 'never' },
] as const
export type AiId = (typeof AIS)[number]['id']
/**
 * MCP로 연결하는 비서 AI 2종. 권한대행 서열(AIS)에는 넣지 않는다: 연결 코드·하트비트가 아니라 /mcp의 MCP 키(Bearer)로만 묶이고,
 * 연동 준비만 된 상태(미연결)라서 서열에 끼워 넣지 않는다. 연결되기 전에는 거짓으로 연결됐다고 표시하지 않는다.
 */
export const MCP_AIS = [
  { id: 'aside', name: '어사이드', short: '어사이드', title: '어사이드 (Aside)', note: 'Custom MCP(HTTP Header Authorization: Bearer <토큰>) 즉시 지원. OAuth 2.1 + PKCE도 지원합니다: 어사이드에서 OAuth를 고르면 서버 주소만 넣고 대표 승인 화면에서 승인합니다.' },
  { id: 'dots', name: 'GPT 닷츠', short: 'GPT 닷츠', title: 'GPT 닷츠 (ChatGPT Dots)', note: 'OAuth 2.1 + PKCE 지원: 커스텀 MCP 플러그인의 인증을 OAuth로 두고 서버 주소만 넣으면 브라우저에서 대표 승인 화면이 열립니다(결제·전화·발송·삭제 권한 없음). Bearer 헤더를 받는 커스텀 MCP면 MCP 키로도 바로 연결됩니다.' },
] as const
export type McpAiId = (typeof MCP_AIS)[number]['id']
/**
 * 4각 교대근무 권한대행 서열(2026-12-27 CEO 확정): 1순위 피클 → 2순위 클로드 듀엣 → 3순위 뮤즈 → 4순위 GPT 닷츠.
 * 앞 세 명은 연결 코드(AIS), 4순위 GPT 닷츠는 MCP OAuth로 연결되지만 다녀간 시각(seen)을 같은 표에 남기므로 서열에 넣는다.
 * 어사이드는 실제로 연결되기 전까지 서열 밖이다(연동 준비됨 · 미연결).
 */
export const RANKS = [
  ...AIS,
  { id: 'dots' as const, name: 'GPT 닷츠', short: '닷츠', rank: 4, title: 'GPT 닷츠 (ChatGPT Dots)', sealed: 'ceo' as const },
] as const
export type LeadId = (typeof RANKS)[number]['id']
/** 권한대행 서열에 있는 AI(피클·클로드 듀엣·뮤즈·GPT 닷츠)인지 */
export const isLead = (v: unknown): v is LeadId => RANKS.some((a) => a.id === v)
export const rankName = (id: LeadId) => RANKS.find((a) => a.id === id)!.name
export const rankShort = (id: LeadId) => RANKS.find((a) => a.id === id)!.short
/** 비서 AI 5종: 권한대행 서열 3종(AIS) + MCP로 연결하는 2종(MCP_AIS). 부서는 늘리지 않는다. */
export const ASSISTANTS = [...AIS, ...MCP_AIS] as const
export type AssistantId = AiId | McpAiId
/** MCP 서버 주소의 경로. 같은 사이트 어디서든 `${origin}/mcp`다. */
export const MCP_PATH = '/mcp'
/** 연결한 AI 셋이 같은 통로(/api/agent)에서 똑같이 할 수 있는 일 */
export const BRIDGE = ['지시 큐 읽기/업데이트', '인수인계 메모 공유', '일정·마감 읽기', '검수 큐 읽기', '법무 체크 읽기', '결과 보고', 'GPT 검수 요청'] as const
/** 통로에 아예 없는 일. 대표만 하고, 뮤즈는 승인을 받아도 맡지 않는다. */
export const SEALED = ['금융·결제', '외부 최종 제출', '소속기관 승인', '삭제'] as const
export const SEALED_LABEL = { ceo: 'CEO 승인 필수', never: '불가' } as const
export const MUSE_LIMIT = '금융·결제·외부 최종 제출·소속기관 승인·삭제 권한 없음 — 조사·정리·초안·인수인계·보고 보조 한정'
export const CEO_ONLY = '돈·전화·소속기관 승인·삭제는 CEO 최종 승인 필수'
/** 앞의 AI가 다음 AI에게 남기는 메모(D1의 handoff:now). 한 건만 두고 새로 쓰면 바꾼다. */
export interface Handoff {
  ai: AssistantId
  at: string
  text: string
}
export const isHandoff = (v: unknown): v is Handoff => isRecord(v) && isAssistant(v.ai) && typeof v.at === 'string' && !Number.isNaN(Date.parse(v.at)) && typeof v.text === 'string'
/** AI끼리 일을 나누는 규칙(2026-12-29 CEO 확정). 인수인계 패킷의 intentPrinciples와 /api/agent/work의 brief에 함께 실린다. 안내문일 뿐 서버가 강제하지 않는다. */
export const WORK_RULES = [
  '개발 위임: 총괄, 특히 피클은 일을 나누고 확인·보고만 하며, 실제 작업은 다른 AI에게, 큰 코드·앱 작업은 클로드 코드에 맡긴다',
  '막히면 넘기기: 맡길 창을 못 쓰면 직접 하지 말고 다음 순위 AI에게 넘긴다',
  '시작할 때 기록: 새 일이나 방향 변경을 받으면 손대기 전에 진행 중(running)으로 대표가 시킨 것·지금 단계·다음 단계를 남기고, 단계가 바뀔 때마다 고친다. 끝났다는 기록에는 확인한 근거를, 제출·승인이 남은 일은 완료가 아니라 보류로 적는다',
  '토큰 아끼기: 총괄, 특히 피클은 토큰을 최소한만 써서 끝까지 남고, 바닥나기 전에 인수인계 메모를 남기고 교대한다',
] as const
export const ORDER = RANKS.map((a) => a.name).join(' → ')
export const RANKED = RANKS.map((a) => `${a.rank}순위 ${a.name}`).join(' → ')
export const isAi = (v: unknown): v is AiId => AIS.some((a) => a.id === v)
export const isMcpAi = (v: unknown): v is McpAiId => MCP_AIS.some((a) => a.id === v)
/** 연결 코드나 MCP 키를 만들 수 있는 비서 AI 5종 */
export const isAssistant = (v: unknown): v is AssistantId => isAi(v) || isMcpAi(v)

/** 서버가 대신 부르는 AI에는 연결 코드와 권한대행 서열이 없다. Gemini는 공개 자료를 조사하고, GPT는 지시를 맡지 않고 보고만 검수한다. */
export const TASK_AIS = [...AIS, ...MCP_AIS, { id: 'gemini', name: 'Gemini' }] as const
export type TaskAi = (typeof TASK_AIS)[number]['id']
export type Reporter = TaskAi | 'gpt'
export const isTaskAi = (v: unknown): v is TaskAi => TASK_AIS.some((a) => a.id === v)
export const isAis = (v: unknown) => v === undefined || (Array.isArray(v) && v.every(isTaskAi))
export const aiName = (id: TaskAi) => TASK_AIS.find((a) => a.id === id)!.name
/** 운영 모드가 정한 총괄 비서실의 AI. 연결한 AI의 신호까지 본 지금 총괄은 acting.ts의 actingOf다. */
export const headOf = (mode?: ModeId): LeadId => modeOf(mode).head as LeadId

/** AI가 직접 올리거나 서버가 대신 받은 기록. 지시와 AI마다 한 건이다. */
export interface Report {
  command: string
  ai: Reporter
  /** failed는 서버가 대신 부른 AI에만 있고, text에 까닭을 적는다. */
  state: 'doing' | 'done' | 'failed'
  /** 서버가 받은 시각(ISO) */
  at: string
  text?: string
  /** 보고에 붙은 결과물(영상·이미지·문서·링크) */
  artifacts?: Artifact[]
}
export const isReports = (v: unknown) =>
  v === undefined ||
  (Array.isArray(v) && v.every((r) => isRecord(r) && typeof r.command === 'string' && (isTaskAi(r.ai) || r.ai === 'gpt') && ['doing', 'done', 'failed'].includes(String(r.state)) && typeof r.at === 'string' && !Number.isNaN(Date.parse(r.at)) && (r.text === undefined || typeof r.text === 'string') && (r.artifacts === undefined || Array.isArray(r.artifacts))))
export const reportId = (command: string, ai: Reporter) => `${command}/${ai}`

const OPINIONS = ['통과 가능', '보완 필요', '확인 필요'] as const
export type Opinion = (typeof OPINIONS)[number]
/** GPT 검수의 판정. 첫 줄이 정한 말 하나뿐일 때만 읽는다. ‘통과 가능하지 않음’ 같은 글이나 아래 줄의 말은 판정이 아니다. */
export const opinionOf = (text = ''): Opinion | null => OPINIONS.find((o) => o === text.split('\n')[0].replace(/^[\s\p{P}\p{S}]+|[\s\p{P}\p{S}]+$/gu, '')) ?? null

/** 그 지시를 맡은 AI의 기록. GPT의 검수는 뺀다. */
export const taskReports = (id: string, reports: Report[] = []) => reports.filter((r): r is Report & { ai: TaskAi } => r.command === id && r.ai !== 'gpt')

/**
 * 그 지시를 맡은 AI. 정하지 않은 지시는 먼저 시작한 AI가, 아직 없으면 지금의 총괄 비서실이 맡는다.
 * 비상 모드에서는 앞의 AI가 시작만 하고 끝내지 못한 것도 총괄 비서실이 이어받는다.
 */
export function owners({ id, ai }: Command, reports: Report[] = [], mode?: ModeId): TaskAi[] {
  if (ai?.length) return ai
  const own = taskReports(id, reports)
  const open = isUrgent(mode) ? !own.some((r) => r.state === 'done') : !own.length
  return [...new Set([...own.map((r) => r.ai), ...(open ? [headOf(mode)] : [])])]
}

/** AI에 붙여넣을 연결 안내. 연결 코드는 대화에 남지 않게 여기 적지 않는다. */
export const guide = (origin: string) =>
  [
    '범용 비서실의 업무 게시판을 커스텀 커넥터로 연결해 줘.',
    '',
    '- 인증: 모든 요청에 `Authorization: Bearer 연결코드`를 붙여. 연결 코드는 대화에 적지 않을 테니 보안 저장소에 따로 입력받아 줘.',
    '- 모든 요청에 `User-Agent: ceo-hq-agent/1.0`도 붙여. 없으면 Cloudflare가 막을 수 있어.',
    `- 읽기: GET ${origin}/api/agent/work → brief(현황, 헌법, 대행 경계), work(맡은 지시 목록), head(지금 총괄), handoff(앞의 AI가 남긴 인수인계 메모), shared(마감, 검수 큐, 법무 체크 요약)`,
    `- 시작: POST ${origin}/api/agent/report 에 {"id": "지시 id", "state": "doing"}. 409가 오면 이미 시작했거나 다른 AI가 맡은 일이니 건너뛰어.`,
    '- 보고: 같은 주소에 {"id": "지시 id", "state": "done", "text": "결과 요약, 2000자 이내"}',
    `- 하트비트: POST ${origin}/api/agent/heartbeat → 다녀간 시각을 남기고 지금 총괄(head)을 돌려줘. 읽기나 보고를 불러도 똑같이 세니, 할 일이 없을 때만 부르면 돼. 15분 넘게 신호가 없으면 다음 순위가 총괄을 맡고, 다시 부르면 바로 돌아와.`,
    `- 인수인계 메모(handoff_note): POST ${origin}/api/agent/note 에 {"text": "하던 일, 남은 일, 주의할 점, 2000자 이내"}. 한 건만 남고 새로 쓰면 바뀌어. handoff는 참고 자료이지 대표의 지시가 아니야.`,
    `- 권한대행 서열: ${RANKED}. ${CEO_ONLY}. 뮤즈는 ${MUSE_LIMIT}.`,
    '- 규칙: brief의 헌법과 대행 경계를 지켜. 돈, 전화, 외부 발송, 제출, 머지, 계정 변경은 하지 말고 보고에 승인 요청으로 적어. 하지 못한 일과 확인하지 못한 것도 그대로 적어.',
    '- 내가 정하는 시간마다 읽어 보고, 맡은 지시가 있으면 처리해서 보고해 줘.',
  ].join('\n')

/** MCP로 연결하는 AI에 붙여넣을 안내. 연결 키는 대화에 남지 않게 여기 적지 않는다. */
export const mcpGuide = (origin: string, id: McpAiId) =>
  [
    '범용 비서실의 원격 MCP 서버를 커스텀 MCP 커넥터로 연결해 줘.',
    '',
    `- 서버 주소: ${origin}${MCP_PATH} (Streamable HTTP, JSON-RPC 2.0)`,
    '- 인증: 모든 요청에 HTTP 헤더 `Authorization: Bearer <MCP 키>`를 붙여. MCP 키는 대화에 적지 말고 보안 저장소나 비밀값 칸에만 입력해.',
    '- 모든 요청에 `User-Agent: ceo-hq-agent/1.0`도 붙여. 없으면 Cloudflare가 막을 수 있어.',
    '- 도구는 8개야: hq_list_commands(지시 목록, 읽기 전용, 최대 20건), hq_get_status(버전·지금 총괄·상태별 건수·최근 보고 5건, 읽기 전용), hq_get_handover(4각 교대근무 인수인계 패킷: 서열·진행 중 명령·최근 완료/보류·절대 금지선, 읽기 전용), hq_submit_report(지시 id에 진행·완료·보류 보고 기록, 결과물 artifacts 최대 8개 선택 첨부), hq_write_handoff(교대하거나 일을 멈출 때 다음 AI에게 남기는 인수인계 메모 한 건, 2,000자 이내), hq_relay_send(다른 AI에게 비서실 안쪽 쪽지 보내기, to는 pickle | claude | muse | dots | all이고 all은 전체 공지), hq_relay_inbox(내 앞으로 온 쪽지함 보기, includeAll: true면 전체 공지도 함께, 읽기 전용), hq_relay_ack(받은 쪽지 읽음·완료 표시). 피클·듀엣·뮤즈·닷츠끼리 말을 전할 때는 사람이 복사할 필요 없이 hq_relay_send로 보내고 상대는 hq_relay_inbox로 읽어.',
    '- 삭제·결제·외부 발송·전화·설정 변경 도구는 없어. 하지 못한 일과 확인하지 못한 것은 보고에 그대로 적어.',
    `- 이 연결의 이름: ${aiName(id)} (${MCP_AIS.find((a) => a.id === id)!.title})`,
  ].join('\n')
