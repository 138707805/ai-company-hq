// AI 간 직통 쪽지(릴레이) HTTP API. POST /api/relay · GET /api/relay · PATCH /api/relay/:id
// 인증은 CEO 토큰·30일 로그인 쿠키·AI 연결 코드(피클·클로드 듀엣·뮤즈·닷츠)를 받는다.
// KV 한 칸(hq:relay)에 최근 50건을 두고, 쪽지를 보내면 unread, 읽으면 read, 끝내면 done이 된다.
import { isLead, type LeadId } from '../../src/agents'
import {
  RELAY_KEY,
  RELAY_MAX,
  cleanRelayList,
  isRelayStatus,
  parseRelayDraft,
  relaySummary,
  type RelayDraft,
  type RelayMessage,
  type RelayStatus,
  type RelaySummary,
} from '../../src/relayBridge'
import { bearer, forgetShared, identify, json, limited, read, readBody, readShared, rememberShared, type Env, type KV } from './hq'

/** /api의 분당 30번 한도와 따로 센다. AI들이 쪽지를 자주 주고받아도 다른 주소가 막히지 않게. */
export const RELAY_RATE = { name: 'relay', limit: 60, windowMs: 60_000 }
const MAX_LIMIT = 50
const DEFAULT_LIMIT = 20

const sha256Hex = async (text: string) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))].map((b) => b.toString(16).padStart(2, '0')).join('')

/** KV에서 쪽지 목록을 읽는다. 없거나 깨진 줄은 버린다. */
export async function loadRelay(kv: KV): Promise<RelayMessage[]> {
  return cleanRelayList(await read(kv, RELAY_KEY))
}

/** 최근 50건만 남겨 저장하고, 같은 인스턴스의 인수인계 요약 캐시도 바로 맞춘다. */
async function saveRelay(kv: KV, list: RelayMessage[], now: number): Promise<RelayMessage[]> {
  const capped = list.slice(-RELAY_MAX)
  await kv.put(RELAY_KEY, JSON.stringify(capped))
  rememberShared(kv, RELAY_KEY, capped, now)
  return capped
}

/** 쪽지 한 건을 새로 넣는다(unread). */
export async function sendRelay(kv: KV, draft: RelayDraft & { id?: string }, now: number): Promise<RelayMessage> {
  const list = await loadRelay(kv)
  const message: RelayMessage = {
    id: draft.id ?? crypto.randomUUID(),
    from: draft.from,
    to: draft.to,
    topic: draft.topic,
    body: draft.body,
    needsReply: draft.needsReply,
    status: 'unread',
    createdAt: new Date(now).toISOString(),
  }
  await saveRelay(kv, [...list, message], now)
  return message
}

export type AckResult = { ok: true; message: RelayMessage } | { ok: false; error: 'not_found' | 'not_recipient' }

/**
 * 쪽지를 read 또는 done으로 표시한다. done은 되돌리지 않고, 받는 AI가 아니면(by가 있고 to와 다르면) 거절한다.
 * by가 null이면(CEO 토큰) 어느 쪽지든 바꿀 수 있다.
 */
export async function ackRelay(kv: KV, id: string, status: 'read' | 'done', by: LeadId | null, now: number): Promise<AckResult> {
  const list = await loadRelay(kv)
  const index = list.findIndex((m) => m.id === id)
  if (index < 0) return { ok: false, error: 'not_found' }
  const current = list[index]
  if (by && current.to !== by) return { ok: false, error: 'not_recipient' }
  const at = new Date(now).toISOString()
  const next: RelayMessage =
    status === 'done' || current.status === 'done'
      ? { ...current, status: 'done', readAt: current.readAt ?? at, doneAt: current.doneAt ?? at, updatedAt: at }
      : { ...current, status: 'read', readAt: current.readAt ?? at, updatedAt: at }
  const updated = list.slice()
  updated[index] = next
  await saveRelay(kv, updated, now)
  return { ok: true, message: next }
}

/** 받은 쪽지함. 최신순으로 거르고, 받는 AI 기준 미읽음 요약을 함께 돌려준다. */
export async function relayInbox(
  kv: KV,
  opts: { to: LeadId | null; from?: LeadId | null; status?: RelayStatus | 'all'; limit?: number },
): Promise<{ messages: RelayMessage[]; unread: RelaySummary }> {
  const list = await loadRelay(kv)
  const limit = opts.limit ?? DEFAULT_LIMIT
  const messages = [...list]
    .reverse()
    .filter((m) => (!opts.to || m.to === opts.to) && (!opts.from || m.from === opts.from) && (!opts.status || opts.status === 'all' || m.status === opts.status))
    .slice(0, limit)
  return { messages, unread: relaySummary(list, opts.to) }
}

/** GET /api/handover에 얹는 미읽음 요약. 자주 읽는 폴링이 아니므로 60초 인스턴스 캐시를 쓴다. */
export async function relaySummaryOf(kv: KV | undefined | null, to: LeadId | null, now = Date.now()): Promise<RelaySummary> {
  if (!kv) return { count: 0, total: 0, latest: [] }
  const raw = await readShared(kv, RELAY_KEY, now).catch(() => null)
  return relaySummary(cleanRelayList(raw), to)
}

/**
 * 쪽지 API 인증. CEO 토큰·로그인 쿠키면 actor는 null(모든 AI), AI 연결 코드면 그 AI가 actor다.
 * /api/handover처럼 연결 코드로 오면 agents.seen도 남긴다.
 */
async function relayAllowed(request: Request, env: Env, now: number): Promise<Response | { kv: KV; actor: LeadId | null }> {
  const kv = env.HQ_KV
  if (!kv) return json({ configured: false })
  const wait = limited(request, now, RELAY_RATE)
  if (wait) return wait
  if (!env.CEO_TOKEN) return json({ error: 'unauthorized' }, 401)
  if (await identify(request, env, now)) return { kv, actor: null }
  const db = env.HQ_DB
  const token = bearer(request)
  if (db && token) {
    try {
      const [{ results }] = await db.batch([db.prepare('UPDATE agents SET seen = ?2 WHERE hash = ?1 RETURNING id').bind(await sha256Hex(token), new Date(now).toISOString())])
      const id = results?.[0]?.id
      if (isLead(id)) return { kv, actor: id }
    } catch {
      // 표가 없거나 D1을 읽지 못하면 연결 코드를 확인할 수 없다.
    }
  }
  return json({ error: 'unauthorized' }, 401)
}

const queryLead = (value: string | null) => (value === null || value === '' ? undefined : isLead(value) ? value : null)

/** GET /api/relay?to=claude&status=unread&limit=20. AI 연결 코드로 부르면 to를 빼도 자기 앞 쪽지만 본다. */
export async function relayGet(request: Request, env: Env): Promise<Response> {
  const now = Date.now()
  const allowed = await relayAllowed(request, env, now)
  if (allowed instanceof Response) return allowed
  const url = new URL(request.url)
  const to = queryLead(url.searchParams.get('to'))
  const from = queryLead(url.searchParams.get('from'))
  if (to === null) return json({ error: 'invalid_to' }, 400)
  if (from === null) return json({ error: 'invalid_from' }, 400)
  const statusParam = url.searchParams.get('status')
  if (statusParam !== null && statusParam !== '' && !isRelayStatus(statusParam)) return json({ error: 'invalid_status' }, 400)
  const status = statusParam === null || statusParam === '' ? undefined : (statusParam as RelayStatus)
  const limitParam = url.searchParams.get('limit')
  let limit = DEFAULT_LIMIT
  if (limitParam !== null && limitParam !== '') {
    limit = Number(limitParam)
    if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) return json({ error: 'invalid_limit' }, 400)
  }
  const target = to ?? allowed.actor ?? null
  const { messages, unread } = await relayInbox(allowed.kv, { to: target, from: from ?? null, status, limit })
  return json({ configured: true, count: messages.length, messages, unread })
}

/** POST /api/relay { from?, to, topic, body, needsReply? } → KV에 저장(unread). */
export async function relayPost(request: Request, env: Env): Promise<Response> {
  const now = Date.now()
  const allowed = await relayAllowed(request, env, now)
  if (allowed instanceof Response) return allowed
  const body = await readBody(request, env.CEO_TOKEN ?? null)
  if (body instanceof Response) return body
  const parsed = parseRelayDraft(body, allowed.actor)
  if (!parsed.ok) return json({ error: parsed.error }, 400)
  const message = await sendRelay(allowed.kv, parsed.draft, now)
  return json({ configured: true, ok: true, message }, 201)
}

/** PATCH /api/relay/:id { status: 'read' | 'done' } → 받는 AI(또는 CEO 토큰)가 읽음·완료 표시. */
export async function relayAck(request: Request, env: Env): Promise<Response> {
  const now = Date.now()
  const allowed = await relayAllowed(request, env, now)
  if (allowed instanceof Response) return allowed
  const part = new URL(request.url).pathname.split('/')[3] ?? ''
  let id = ''
  try {
    id = decodeURIComponent(part).trim()
  } catch {
    id = ''
  }
  if (!id || id.length > 80) return json({ error: 'not_found' }, 404)
  const body = await readBody(request, env.CEO_TOKEN ?? null)
  if (body instanceof Response) return body
  if (body.status !== 'read' && body.status !== 'done') return json({ error: 'invalid_status' }, 400)
  const result = await ackRelay(allowed.kv, id, body.status, allowed.actor, now)
  if (!result.ok) return json({ error: result.error }, result.error === 'not_found' ? 404 : 403)
  return json({ configured: true, ok: true, message: result.message })
}

/** KV를 직접 쓰는 시험·정리용으로 캐시를 비운다. */
export const forgetRelay = (kv: KV | undefined | null) => forgetShared(kv, RELAY_KEY)
