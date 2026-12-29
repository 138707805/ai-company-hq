// AI 간 직통 쪽지(릴레이)의 순수 로직. 서버 API(/api/relay) · MCP 도구(hq_relay_*) · 앱 쪽지함이 함께 쓴다.
// 저장은 KV 한 칸(hq:relay)에 최근 50건. 사람이 복사·붙여넣지 않아도 피클·듀엣·뮤즈·닷츠가 서로, 또는 모두에게(all, 전체 공지) 쪽지를 남긴다.
import { isLead, rankName, type LeadId } from './agents'
import { cleanNote, cleanText, isRecord } from './logic'

export const RELAY_KEY = 'hq:relay'
export const RELAY_MAX = 50
export const RELAY_TOPIC_MAX = 120
export const RELAY_BODY_MAX = 2000
export const RELAY_STATUSES = ['unread', 'read', 'done'] as const
export type RelayStatus = (typeof RELAY_STATUSES)[number]
export const isRelayStatus = (v: unknown): v is RelayStatus => typeof v === 'string' && (RELAY_STATUSES as readonly string[]).includes(v)
/** 쪽지를 주고받는 AI 넷. 권한대행 서열(RANKS)과 같은 순서다. */
export const RELAY_AI_IDS = ['pickle', 'claude', 'muse', 'dots'] as const
/** 쪽지의 from·to 값. AI 넷과 전체 공지(all). 권한대행 서열에는 all이 없으므로 쪽지에서만 쓴다. */
export const RELAY_IDS = [...RELAY_AI_IDS, 'all'] as const
/** 무인 폴백 엔진(서버)이 남기는 쪽지의 발신자. 사람·AI가 주소로 지정할 수는 없고 서버만 쓴다. */
export const RELAY_SYSTEM_ID = 'system-fallback' as const
export const RELAY_SYSTEM_NAME = '무인 폴백'
export type RelayId = LeadId | 'all' | typeof RELAY_SYSTEM_ID
/** 저장된 쪽지의 from으로 받아 주는 값: AI 넷 + 전체 공지 + 무인 폴백. */
export const isRelayId = (v: unknown): v is RelayId => v === 'all' || v === RELAY_SYSTEM_ID || isLead(v)
/** 쪽지를 보내거나 받을 상대로 지정할 수 있는 값: AI 넷 + 전체 공지. 무인 폴백은 지정할 수 없다. */
export const isRelayPeer = (v: unknown): v is (typeof RELAY_IDS)[number] => v === 'all' || isLead(v)
export const relayAiName = (id: RelayId) => (id === 'all' ? '전체 공지' : id === RELAY_SYSTEM_ID ? RELAY_SYSTEM_NAME : rankName(id))

export interface RelayMessage {
  id: string
  from: RelayId
  to: RelayId
  topic: string
  body: string
  needsReply: boolean
  status: RelayStatus
  createdAt: string
  updatedAt?: string
  readAt?: string
  doneAt?: string
}

export interface RelayDraft {
  from: RelayId
  to: RelayId
  topic: string
  body: string
  needsReply: boolean
}

export type RelayDraftResult = { ok: true; draft: RelayDraft } | { ok: false; error: string }

/** 줄은 그대로 두고 제어 문자만 없앤 본문. 길이는 원문으로 먼저 본다. */
const cleanBody = (v: unknown) => (typeof v === 'string' ? cleanNote(v).slice(0, RELAY_BODY_MAX) : '')

/**
 * POST /api/relay · hq_relay_send의 입력을 확인한다.
 * actor(연결로 확인된 AI)가 있으면 from은 그 AI로 고정하고, 다른 from을 보내면 거절한다.
 * actor가 null이면(CEO 토큰) 본문의 from을 요구한다.
 */
export function parseRelayDraft(input: unknown, actor?: LeadId | null): RelayDraftResult {
  if (!isRecord(input)) return { ok: false, error: 'invalid_json' }
  if (actor && input.from !== undefined && input.from !== actor) return { ok: false, error: 'from_mismatch' }
  const from = actor ?? input.from
  if (!isRelayPeer(from)) return { ok: false, error: 'invalid_from' }
  const to = input.to
  if (!isRelayPeer(to)) return { ok: false, error: 'invalid_to' }
  if (typeof input.topic !== 'string' || !input.topic.trim()) return { ok: false, error: 'missing_topic' }
  if (input.topic.length > RELAY_TOPIC_MAX) return { ok: false, error: 'topic_too_long' }
  const topic = cleanText(input.topic, RELAY_TOPIC_MAX)
  if (!topic) return { ok: false, error: 'missing_topic' }
  if (typeof input.body !== 'string' || !input.body.trim()) return { ok: false, error: 'missing_body' }
  if (input.body.length > RELAY_BODY_MAX) return { ok: false, error: 'body_too_long' }
  const body = cleanBody(input.body)
  if (!body) return { ok: false, error: 'missing_body' }
  if (input.needsReply !== undefined && typeof input.needsReply !== 'boolean') return { ok: false, error: 'invalid_needsReply' }
  return { ok: true, draft: { from, to, topic, body, needsReply: input.needsReply === true } }
}

const stamp = (v: unknown) => {
  const text = cleanText(v, 40)
  return text && !Number.isNaN(Date.parse(text)) ? text : ''
}

/** KV에서 읽은 값을 믿을 수 있는 쪽지만 남겨 오래된 것부터 돌려준다. 깨진 줄은 버린다. */
export function cleanRelayList(raw: unknown): RelayMessage[] {
  if (!Array.isArray(raw)) return []
  const list: RelayMessage[] = []
  for (const row of raw) {
    if (!isRecord(row) || !isRelayId(row.from) || !isRelayPeer(row.to) || !isRelayStatus(row.status)) continue
    const id = cleanText(row.id, 80)
    const topic = cleanText(row.topic, RELAY_TOPIC_MAX)
    const body = cleanBody(row.body)
    const createdAt = stamp(row.createdAt)
    if (!id || !topic || !body || !createdAt) continue
    const updatedAt = stamp(row.updatedAt)
    const readAt = stamp(row.readAt)
    const doneAt = stamp(row.doneAt)
    list.push({
      id,
      from: row.from,
      to: row.to,
      topic,
      body,
      needsReply: row.needsReply === true,
      status: row.status,
      createdAt,
      ...(updatedAt && { updatedAt }),
      ...(readAt && { readAt }),
      ...(doneAt && { doneAt }),
    })
  }
  return list.slice(-RELAY_MAX)
}

/** 앱이 /api/relay에서 받은 한 줄이 화면에 그릴 수 있는 쪽지인지. */
export const isRelayMessage = (v: unknown): v is RelayMessage =>
  isRecord(v) &&
  typeof v.id === 'string' &&
  isRelayId(v.from) &&
  isRelayPeer(v.to) &&
  typeof v.topic === 'string' &&
  typeof v.body === 'string' &&
  typeof v.createdAt === 'string' &&
  isRelayStatus(v.status)

/** 받는 쪽 거르기. includeAll이면 그 AI 앞 쪽지에 전체 공지를 함께 넣는다. */
export const relayFor = (to: RelayId | null | undefined, includeAll = false) => (m: Pick<RelayMessage, 'to'>) => !to || m.to === to || (includeAll && m.to === 'all')

export interface RelaySummaryItem {
  id: string
  from: RelayId
  to: RelayId
  topic: string
  createdAt: string
  needsReply: boolean
}

/** 인수인계(/api/handover)와 화면에 싣는 미읽음 요약. to가 있으면 그 앞으로 온 것만, includeAll이면 전체 공지까지 센다. */
export interface RelaySummary {
  /** 이 요청자(to) 앞 미읽음(includeAll이면 전체 공지 포함). to가 없으면 전체 미읽음과 같다. */
  count: number
  /** 받는 AI를 가리지 않은 전체 미읽음 */
  total: number
  /** 최신 3건(제목만), 최신순 */
  latest: RelaySummaryItem[]
}

export function relaySummary(list: RelayMessage[], to?: RelayId | null, includeAll = false): RelaySummary {
  const unread = list.filter((m) => m.status === 'unread')
  const mine = unread.filter(relayFor(to, includeAll))
  return {
    count: mine.length,
    total: unread.length,
    latest: [...mine]
      .reverse()
      .slice(0, 3)
      .map(({ id, from, to: target, topic, createdAt, needsReply }) => ({ id, from, to: target, topic, createdAt, needsReply })),
  }
}
