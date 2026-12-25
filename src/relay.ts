// 지시 한 건이 CEO 결재까지 거치는 다섯 단계. 화면(views/Relay.tsx)과 저장 검사가 함께 쓰는 순수 로직이다.
import { opinionOf, taskReports, type Opinion } from './agents'
import type { Command } from './commands'
import { doneIn, relatedChecks } from './legal'
import { cleanText, isRecord } from './logic'
import { QA_GATES, gateCount, isCleared, qaItems, type QaEntry, type QaItem, type QaState } from './qa'
import type { State } from './storage'

export const RELAY = ['① CEO 지시', '② 비서실 배정', '③ 담당 AI 실행', '④ 검수·법무 검문', '⑤ CEO 결재/완료'] as const
/** 검문하는 단계. 여기서 결재로 넘어갈 때만 막는다. */
export const CHECKPOINT = 4
export interface RelayMark {
  /** 1부터 5까지 */
  stage: number
  /** 그 단계로 넘긴 시각(ISO) */
  at?: string
}
export type Relay = Record<string, RelayMark>
export const isRelay = (v: unknown): v is Relay =>
  isRecord(v) && Object.values(v).every((m) => isRecord(m) && Number.isInteger(m.stage) && Number(m.stage) >= 1 && Number(m.stage) <= RELAY.length && (m.at === undefined || (typeof m.at === 'string' && !Number.isNaN(Date.parse(m.at)))))

/** 그 지시를 검수 큐에 넣을 항목. 담당을 정하지 못한 지시는 검수팀이 맡아, 검문을 지날 길이 막히지 않게 한다. */
export const qaItemOf = ({ id, text, division }: Command, note: string): QaItem => ({ id: `command-${id}`, name: cleanText(text, 80), division: division ?? 'qa', note })
/** 그 지시에 연결된 검수 항목. 지시에서 바로 넘긴 것이 먼저이고, 없으면 같은 프로젝트의 항목이다. */
export function linkedQa(command: Command, qa?: QaState): QaEntry | undefined {
  const items = qaItems(qa)
  return items.find((i) => i.id === `command-${command.id}`) ?? items.find((i) => i.linkedProject && i.linkedProject === command.projectId)
}

export interface RelayView {
  stage: number
  item?: QaEntry
  /** GPT 검수의 첫 줄 판정. 참고 의견이라 결재를 막지는 않고 경고만 한다. */
  opinion: Opinion | null
  warned: boolean
  /** 관련 법무 항목의 확인 수 */
  legal: { done: number; all: number }
  /** 결재로 넘기지 못하는 까닭. 비어 있으면 넘길 수 있다. */
  reasons: { from: 'qa' | 'legal'; text: string }[]
  /** 검문 단계에 와 있는데 막힌 것 */
  blocked: boolean
}
export function relayOf(command: Command, state: Pick<State, 'relay' | 'qa' | 'legal' | 'reports'>): RelayView {
  const stage = state.relay?.[command.id]?.stage ?? 1
  const item = linkedQa(command, state.qa)
  const opinion = opinionOf(state.reports?.find((r) => r.command === command.id && r.ai === 'gpt')?.text)
  const reasons: RelayView['reasons'] = []
  if (!item) reasons.push({ from: 'qa', text: '연결된 검수 항목이 없습니다. 검수를 요청하세요' })
  else {
    if (item.verdict === 'reject') reasons.push({ from: 'qa', text: `검수팀이 반려했습니다: ${item.reason}` })
    if (!isCleared(item)) reasons.push({ from: 'qa', text: `검수 게이트 ${gateCount(item)}/${QA_GATES.length}만 확인했습니다` })
  }
  const checks = relatedChecks(command)
  const legal = { done: doneIn(checks, state.legal), all: checks.length }
  const left = checks.filter((c) => !state.legal?.includes(c.id))
  if (left.length) reasons.push({ from: 'legal', text: `법무 체크 ${legal.done}/${legal.all}: ${left[0].name}${left.length > 1 ? ` 외 ${left.length - 1}건` : ''} 남음` })
  return { stage, item, opinion, warned: opinion === '보완 필요' || opinion === '확인 필요', legal, reasons, blocked: stage === CHECKPOINT && reasons.length > 0 }
}
export const canAdvance = ({ stage, reasons }: RelayView) => stage < RELAY.length && !(stage === CHECKPOINT && reasons.length)

/** 한 단계만 넘긴다. 막혔거나 끝났으면 그대로 돌려준다. */
export function advanced(command: Command, state: Parameters<typeof relayOf>[1], now: number): Relay {
  const view = relayOf(command, state)
  return canAdvance(view) ? { ...state.relay, [command.id]: { stage: view.stage + 1, at: new Date(now).toISOString() } } : { ...state.relay }
}

/** 보고를 마친 AI. 실행 단계의 근거로 보여 준다. */
export const reportedBy = (command: Command, reports: State['reports']) => taskReports(command.id, reports).filter((r) => r.state === 'done').map((r) => r.ai)
