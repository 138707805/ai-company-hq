// 검수팀의 4대 게이트와 검수 큐, 판정. 화면, 요약 보고, 저장소 검사, functions/api/hq.ts가 함께 쓴다.
import { DIVISIONS, STATUSES, type DivisionId, type Status, type UnitId } from './data'
import { cleanText, isRecord, mergeProjects, type ProjectOverlay } from './logic'

/** 순서는 data.ts의 QA_DIRECT.parts와 같다. */
export const QA_GATES = [
  { id: 'rule', name: '규정·금지어 0건' },
  { id: 'facts', name: '수치·출처·테스트 통과' },
  { id: 'look', name: '화면·워터마크·양식 육안 확인' },
  { id: 'ceo', name: '제출/배포 전 CEO 선승인 확인' },
] as const
export type GateId = (typeof QA_GATES)[number]['id']

const VERDICTS = ['pass', 'reject'] as const
export type Verdict = (typeof VERDICTS)[number]
export const isVerdict = (v: unknown): v is Verdict => VERDICTS.some((x) => x === v)
export const MAX_REASON = 200

export interface QaItem {
  id: string
  name: string
  division: DivisionId
  /** 마감. `YYYY-MM-DD` 또는 `YYYY-MM-DDTHH:mm`(KST) */
  at?: string
  note: string
  /** 판정에 따라 상태가 함께 바뀌는 프로젝트의 id */
  linkedProject?: string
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

/** 2026-12-25에 확인한 검수 큐. 그 뒤의 항목은 [검수 요청]으로 들어온다. */
export const QA_QUEUE: QaItem[] = [
  { id: 'cell-scientist-v3', name: 'Cell-Scientist v3 폴리싱', division: 'contest', at: '2027-01-07T18:00', note: '모의심사 84.5점 · pytest 35/35 · 익명 팀명·소속 승인·최종 승인 대기', linkedProject: 'cell-scientist' },
  { id: 'orbit-scientist', name: 'Orbit-Scientist 폴리싱', division: 'contest', at: '2027-01-07T18:00', note: 'Track 2 공개 예비안 83.5점 · pytest 통과' },
  { id: 'sangju-v3', name: '상주 삼백야 v3 서식2·3', division: 'contest', at: '2027-01-15T18:00', note: '서식2 3쪽 65%·여유 12줄 · 금지어 0건 · 손글씨 서명 대기', linkedProject: 'sangju' },
  { id: 'lovefruit-ab', name: '사랑의열매 A·B 폴리싱', division: 'contest', at: '2027-01-15', note: 'A 복지 누락 영수증 82/100 · B 수면 부채 상환소 80/100 · 서명 대기' },
  { id: 'daesung-ad', name: '대성 AI 광고 A v3 / B v2 / C v1', division: 'media', at: '2027-01-17T23:59', note: 'A v3 내장 무료 생성 교체 · B v2 33.8초 −14.4 LUFS · C v1 · Veo 워터마크 게이트 확인', linkedProject: 'daesung-ad' },
  { id: 'yuncho-v2', name: '《윤초》 v2 1차', division: 'media', at: '2027-01-30T23:59', note: '스토리리그 AI 예고편 112초 22컷 1차 컷' },
]

export type QaEntry = QaItem & QaMark & { /** 판정 시각. 마감(at)과 이름이 겹쳐 따로 둔다. */ judgedAt?: string }
/** 큐와 요청에 지금까지의 확인과 판정을 합친 목록 */
export const qaItems = (qa?: QaState): QaEntry[] =>
  [...QA_QUEUE, ...(qa?.requests ?? [])].map((item) => {
    const { at: judgedAt, ...mark } = qa?.marks[item.id] ?? { gates: [] }
    return { ...item, ...mark, judgedAt }
  })
export const isOpen = (item: QaEntry) => !item.verdict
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
/** 큐에 더한다. 이미 있으면 확인과 판정을 지워 처음부터 다시 검수한다. */
export function requested(qa: QaState | undefined, { id, name, division, note, linkedProject }: QaItem): QaState {
  const { [id]: _, ...marks } = qa?.marks ?? {}
  const requests = qa?.requests ?? []
  return { marks, requests: qaItems(qa).some((i) => i.id === id) ? requests : [...requests, { id, name, division, note, linkedProject }] }
}
/** 판정에 맞춘 연결 프로젝트의 상태. 통과는 결재 대기로 올리고, 반려는 결재 대기였을 때만 내린다. */
export const statusAfter = (verdict: Verdict, status: Status): Status => (verdict === 'pass' ? 'review' : status === 'review' ? 'active' : status)

const isText = (v: unknown) => typeof v === 'string'
const isItem = (v: unknown) =>
  isRecord(v) && [v.id, v.name, v.note].every(isText) && DIVISIONS.some((d) => d.id === v.division) && v.at === undefined && (v.linkedProject === undefined || isText(v.linkedProject))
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
