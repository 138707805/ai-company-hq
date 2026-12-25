// 여러 AI를 한 회사처럼 다룬다: 권한대행 서열, 지시를 맡은 AI, AI가 서버로 올린 보고. 화면과 functions/api/agent가 함께 쓴다.
import type { Command } from './commands'
import { isUrgent, modeOf, type ModeId } from './data'
import { isRecord } from './logic'

/** 순서가 총괄 비서실의 권한대행 서열이다. 앞의 AI가 토큰을 다 썼는지는 앱이 알 수 없어, 대표가 운영 모드를 바꾼다. */
export const AIS = [
  { id: 'pickle', name: '피클' },
  { id: 'claude', name: '클로드 듀엣' },
  { id: 'muse', name: '뮤즈' },
] as const
export type AiId = (typeof AIS)[number]['id']
export const ORDER = AIS.map((a) => a.name).join(' → ')
export const isAi = (v: unknown): v is AiId => AIS.some((a) => a.id === v)

/** 서버가 대신 부르는 AI에는 연결 코드와 권한대행 서열이 없다. Gemini는 공개 자료를 조사하고, GPT는 지시를 맡지 않고 보고만 검수한다. */
export const TASK_AIS = [...AIS, { id: 'gemini', name: 'Gemini' }] as const
export type TaskAi = (typeof TASK_AIS)[number]['id']
export type Reporter = TaskAi | 'gpt'
const isTaskAi = (v: unknown): v is TaskAi => TASK_AIS.some((a) => a.id === v)
export const isAis = (v: unknown) => v === undefined || (Array.isArray(v) && v.every(isTaskAi))
export const aiName = (id: TaskAi) => TASK_AIS.find((a) => a.id === id)!.name
/** 지금 총괄 비서실을 맡은 AI */
export const headOf = (mode?: ModeId): AiId => modeOf(mode).head

/** AI가 직접 올리거나 서버가 대신 받은 기록. 지시와 AI마다 한 건이다. */
export interface Report {
  command: string
  ai: Reporter
  /** failed는 서버가 대신 부른 AI에만 있고, text에 까닭을 적는다. */
  state: 'doing' | 'done' | 'failed'
  /** 서버가 받은 시각(ISO) */
  at: string
  text?: string
}
export const isReports = (v: unknown) =>
  v === undefined ||
  (Array.isArray(v) && v.every((r) => isRecord(r) && typeof r.command === 'string' && (isTaskAi(r.ai) || r.ai === 'gpt') && ['doing', 'done', 'failed'].includes(String(r.state)) && typeof r.at === 'string' && !Number.isNaN(Date.parse(r.at)) && (r.text === undefined || typeof r.text === 'string')))
export const reportId = (command: string, ai: Reporter) => `${command}/${ai}`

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
    'CEO HQ의 업무 게시판을 커스텀 커넥터로 연결해 줘.',
    '',
    '- 인증: 모든 요청에 `Authorization: Bearer 연결코드`를 붙여. 연결 코드는 대화에 적지 않을 테니 보안 저장소에 따로 입력받아 줘.',
    '- 모든 요청에 `User-Agent: ceo-hq-agent/1.0`도 붙여. 없으면 Cloudflare가 막을 수 있어.',
    `- 읽기: GET ${origin}/api/agent/work → brief(현황, 헌법, 대행 경계)와 work(맡은 지시 목록)`,
    `- 시작: POST ${origin}/api/agent/report 에 {"id": "지시 id", "state": "doing"}. 409가 오면 이미 시작했거나 다른 AI가 맡은 일이니 건너뛰어.`,
    '- 보고: 같은 주소에 {"id": "지시 id", "state": "done", "text": "결과 요약, 2000자 이내"}',
    '- 규칙: brief의 헌법과 대행 경계를 지켜. 돈, 전화, 외부 발송, 제출, 머지, 계정 변경은 하지 말고 보고에 승인 요청으로 적어. 하지 못한 일과 확인하지 못한 것도 그대로 적어.',
    '- 내가 정하는 시간마다 읽어 보고, 맡은 지시가 있으면 처리해서 보고해 줘.',
  ].join('\n')
