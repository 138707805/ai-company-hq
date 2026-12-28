// 비서실 채팅: 대표와 비서실이 말풍선으로 주고받는 대화의 공통 규칙. 화면(views/Chat.tsx)과 서버(functions/api/hq.ts)가 함께 쓴다.
import type { Artifact } from './artifact'
import type { RemoteCommand } from './commandStatus'
import { assignLabel, divisionName } from './commands'
import type { UnitId } from './data'
import { cleanText, isRecord } from './logic'
import { pickupEtaLine } from './pickup'
import { CHAT_PROVIDERS, type ChatProvider } from './providers'
import { memoOf, senderOf } from './sender'

/** KV(`hq:chat`)에 남기는 대화의 상한. 무료 저장 용량을 아끼려고 최근 60건만 둔다. */
export const MAX_CHAT = 60

export type ChatKind = 'question' | 'instruct' | 'reply' | 'approval'
/** 화면에 말풍선으로 그리는 대화 한 건. role이 user면 대표(오른쪽), secretary면 비서실(왼쪽)이다. */
export interface ChatMessage {
  id: string
  /** ISO 시각 */
  at: string
  role: 'user' | 'secretary'
  kind: ChatKind
  text: string
  /** 이 말풍선이 만든 지시(hq:commands)의 id. 지시에서 다시 그릴 때는 같은 id의 말풍선을 건너뛴다. */
  commandId?: string
  /** 즉석 응대의 출처. ai는 무료 AI, rule은 규칙 기반 요약, instant는 0원 서버가 바로 실행·점검한 결과다. */
  via?: 'ai' | 'rule' | 'instant'
  /** 즉석 응대를 답한 0원 AI(폴백 체인). 예전 기록에는 없을 수 있고, 그때는 Workers AI로 본다. */
  provider?: ChatProvider
  model?: string
}

const KINDS: readonly string[] = ['question', 'instruct', 'reply', 'approval']
const isShort = (v: unknown, max: number): v is string => typeof v === 'string' && v.length > 0 && v.length <= max
const isAt = (v: unknown): v is string => typeof v === 'string' && !Number.isNaN(Date.parse(v))

/** 저장된 값이나 서버 응답에서 대화 한 건의 형식을 확인한다. */
export const isChatMessage = (v: unknown): v is ChatMessage =>
  isRecord(v) &&
  isShort(v.id, 80) &&
  isAt(v.at) &&
  (v.role === 'user' || v.role === 'secretary') &&
  typeof v.kind === 'string' &&
  KINDS.includes(v.kind) &&
  typeof v.text === 'string' &&
  v.text.length > 0 &&
  v.text.length <= 2000 &&
  (v.commandId === undefined || isShort(v.commandId, 80)) &&
  (v.via === undefined || v.via === 'ai' || v.via === 'rule' || v.via === 'instant') &&
  (v.provider === undefined || CHAT_PROVIDERS.includes(v.provider as ChatProvider)) &&
  (v.model === undefined || (typeof v.model === 'string' && v.model.length <= 80))

/** 대화 목록을 다듬어 최근 60건만 돌려준다. 목록이 아니면 빈 목록이다. */
export function chatMessages(value: unknown): ChatMessage[] {
  return (Array.isArray(value) ? value : [])
    .filter(isChatMessage)
    .flatMap((m) => {
      const text = cleanText(m.text, 2000)
      return text
        ? [{ id: m.id, at: m.at, role: m.role, kind: m.kind, text, ...(m.commandId && { commandId: m.commandId }), ...(m.via && { via: m.via }), ...(m.provider && { provider: m.provider }), ...(m.model && { model: cleanText(m.model, 80) }) }]
        : []
    })
    .slice(-MAX_CHAT)
}

/** 실행을 시키는 말투인지 본다. 질문이나 지난 일을 묻는 말은 지시로 보지 않는다. */
const ACTION = /(만들어|만들|점검해|점검|정리해|정리|조사해|조사|찾아|보고해|고쳐|고치|수정해|수정|확인해|검토해|작성해|작성|써\s?줘|처리해|분석해|요약해|뽑아|알아봐|올려|업데이트|해\s?줘|해\s?주세요)/
const QUESTION = /(뭐야|뭐지|뭐가|뭐예요|뭐에요|어떻게|어떨까|어때|언제|왜|누가|어디|할까|인가|나요|는가|는지|있어|있나)/
export function isInstruction(input: string): boolean {
  const text = input.trim()
  if (!text || !ACTION.test(text)) return false
  const bare = text.replace(/[\s?？.!]+$/, '')
  if (/(했|됐|왔|갔|였|었|드렸)어$/.test(bare)) return false // "만들었어?" 같은 지난 일 질문
  if (/[?？]$/.test(text) && QUESTION.test(text)) return false
  if (QUESTION.test(text) && /(까|나|가)$/.test(bare)) return false
  return true
}

/** 채팅에서 절대 직접 실행하지 않는 일. 결제·전화·외부 발송·삭제·최종 제출은 지시면 보류로 저장하고, 질문이면 안내만 한다. */
const RISKY = /(결제|송금|입금|이체|전화|발송|메일|문자|카톡|연락해|삭제|지워|지우|제거|최종\s?제출|제출해|출품해|업로드|게시해|비밀번호|계정\s?변경|환불|구독\s?해지)/
export const riskyIntent = (input: string) => RISKY.test(input)
/** 위험 낱말이 든 말을 지시로 남길지. 질문이 아니면 모두 지시로 봐서, 시킨 일이 기록 없이 사라지지 않게 한다. */
export const riskyInstruction = (input: string) => isInstruction(input) || !(QUESTION.test(input) || /[?？]\s*$/.test(input))
/** 위험 낱말이 든 질문에 주는 안내. 아무것도 남기지 않으므로 진행한다고 적지 않는다. */
export const APPROVAL_NOTICE = '승인 필요 · 결제·전화·외부 발송·삭제·최종 제출은 채팅에서 바로 실행하지 않습니다. 질문으로 보여 지시로 남기지 않았습니다. 시키려면 ‘지시로 보내기’를 체크하고 다시 보내 주세요.'
/** 위험 낱말이 든 지시를 보류로 저장할 때의 메모와 말풍선 글 */
export const HELD_NOTICE = '보류로 접수됨 · 결제·전화·외부 발송·삭제·최종 제출에 관한 낱말이 있어 대표 승인이 필요합니다. 아직 아무것도 실행하지 않았습니다.'

/** 지시를 접수했을 때 남기는 말풍선 글. 즉시 실행 트리거가 없으므로 15분 자동 수거 대기라고 정직하게 적는다. */
export const instructAck = (division?: string | null, text = '') => `지시 접수됨 · ${assignLabel((division || null) as UnitId | null, text)} · 15분 자동 수거 대기`

export const statusLabel: Record<string, string> = { queued: '대기', running: '진행 중', done: '완료', blocked: '보류 · 승인 필요', cancelled: '취소', rejected: '반려' }

/** 말풍선 하나. 지시(hq:commands)와 대화(hq:chat)에서 만든다. report는 부서의 진행·완료·보류 보고 말풍선이다. */
export interface Bubble {
  key: string
  at: string
  side: 'right' | 'left'
  kind: ChatKind | 'report'
  text: string
  /** 비서실 말풍선의 발신자(부서·총괄 비서실) */
  sender?: string
  /** 지시의 처리 상태를 적는 배지 */
  status?: string
  department?: string
  artifacts?: Artifact[]
  via?: 'ai' | 'rule' | 'instant'
  provider?: ChatProvider
  model?: string
  /** 이 말풍선이 이어진 명령·보고. 누르면 상세 창(타임라인·전문·결과물)을 연다. */
  detail?: RemoteCommand
  /** v2.26.1 긴급 명령 말풍선이면 ‘긴급’ 배지를 붙인다. */
  urgent?: boolean
}

const unitName = (division?: string) => (division ? divisionName(division as UnitId) : '미분류')
const replyOf = (c: RemoteCommand, at: string, now: number): Bubble => {
  const key = `c-${c.id}-s`
  const note = c.note ?? ''
  const sender = senderOf({ note, division: c.division })
  const memo = memoOf(note)
  const base = { key, at, side: 'left' as const, sender, department: unitName(c.division), detail: c }
  if (c.status === 'done') return { ...base, kind: 'report', status: statusLabel.done, text: memo || '완료되었습니다.', ...(c.artifacts?.length && { artifacts: c.artifacts }) }
  if (c.status === 'blocked') return { ...base, kind: 'report', status: statusLabel.blocked, text: memo || '보류되었습니다. 대표 승인이 필요합니다.', ...(c.artifacts?.length && { artifacts: c.artifacts }) }
  if (c.status === 'running') return { ...base, kind: 'report', status: statusLabel.running, text: memo || `${unitName(c.division)}에서 처리 중입니다.` }
  if (c.status === 'cancelled' || c.status === 'rejected') return { ...base, kind: 'report', status: statusLabel[c.status], text: memo || (c.status === 'cancelled' ? '취소된 지시입니다.' : '반려된 지시입니다.') }
  // v2.26.2 대기 지시 접수 말풍선에 수거 예상 시각·예상 완료를 한 줄 더한다.
  return { ...base, kind: 'instruct', status: statusLabel.queued, text: [instructAck(c.division, c.text), pickupEtaLine(now), memo].filter(Boolean).join('\n') }
}

/**
 * 서버의 지시(hq:commands)와 대화(hq:chat)를 시간순 말풍선으로 합친다.
 * 지시마다 대표 말풍선과 처리 상태 말풍선(대기·진행·완료·보류, 결과물 포함)을 만들고,
 * 같은 지시(commandId)에서 나온 대화 기록은 지시 쪽 말풍선에 이미 담겼으므로 건너뛴다.
 */
export function chatBubbles(commands: RemoteCommand[], messages: ChatMessage[], now: number = Date.now()): Bubble[] {
  const bubbles: Bubble[] = []
  const known = new Set<string>()
  // v2.26.2 commandId 없이 저장된 옛 대표 대화 기록이 같은 지시 말풍선과 겹치지 않게 (시각+글) 서명을 모은다.
  const asked = new Set<string>()
  const sign = (at: string, text: string) => `${at}|${text}`
  for (const c of commands) {
    known.add(c.id)
    asked.add(sign(c.at, c.text))
    const urgent = c.priority === 'urgent' ? { urgent: true } : {}
    bubbles.push({ key: `c-${c.id}-q`, at: c.at, side: 'right', kind: 'question', text: c.text, detail: c, ...urgent })
    bubbles.push({ ...replyOf(c, c.updatedAt ?? c.at, now), ...urgent })
  }
  for (const m of messages) {
    if (m.commandId && known.has(m.commandId)) continue
    if (m.role === 'user' && asked.has(sign(m.at, m.text))) continue
    bubbles.push({
      key: `m-${m.id}`,
      at: m.at,
      side: m.role === 'user' ? 'right' : 'left',
      kind: m.kind,
      text: m.text,
      ...(m.role === 'secretary' && { sender: '총괄 비서실' }),
      ...(m.via && { via: m.via }),
      ...(m.provider && { provider: m.provider }),
      ...(m.model && { model: m.model }),
    })
  }
  // 시각순. 같은 시각이면 대표 말풍선을 먼저, 비서실 응답을 뒤에 둔다.
  const sorted = bubbles.sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || (a.side === b.side ? 0 : a.side === 'right' ? -1 : 1))
  // 같은 시각·같은 글의 대표 말풍선이 연달아 나오면 하나만 그린다.
  return sorted.filter((b, i) => !(i > 0 && b.side === 'right' && sorted[i - 1].side === 'right' && b.at === sorted[i - 1].at && b.text === sorted[i - 1].text))
}
