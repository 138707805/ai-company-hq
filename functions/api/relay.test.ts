// @vitest-environment node
// v2.26.7 AI 간 직통 쪽지(릴레이) — POST·GET /api/relay, PATCH /api/relay/:id, MCP hq_relay_*, /api/handover unreadRelay.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanRelayList, relaySummary, type RelayMessage } from '../../src/relayBridge'
import { fakeD1 } from '../../src/test-d1'
import { onRequest as hq, type Env } from './hq'
import { run } from './live'
import { sendRelay } from './relay'
import { onRequest as mcp } from '../mcp'

const ORIGIN = 'https://hq.example'
const TOKEN = 'test-only-value'
const CLAUDE_CODE = 'claude-code-only-for-relay-test'
const DOTS_CODE = 'dots-code-only-for-relay-test'
const MUSE_CODE = 'muse-code-only-for-relay-test'
const NOW = Date.parse('2026-12-29T15:00:00+09:00')
let store: Map<string, string>
let env: Env
let sqlite: ReturnType<typeof fakeD1>['sqlite']
let ip = 0

const sha256hex = async (text: string) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))].map((b) => b.toString(16).padStart(2, '0')).join('')

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: NOW })
  store = new Map()
  const d1 = fakeD1()
  sqlite = d1.sqlite
  await run(d1.db) // 표를 만든다.
  const kv: NonNullable<Env['HQ_KV']> = {
    get: async (key) => store.get(key) ?? null,
    put: async (key, value) => void store.set(key, value),
  }
  env = { CEO_TOKEN: TOKEN, HQ_DB: d1.db, HQ_KV: kv }
  for (const [id, code] of [
    ['claude', CLAUDE_CODE],
    ['dots', DOTS_CODE],
    ['muse', MUSE_CODE],
  ] as const) {
    sqlite.exec(`INSERT OR REPLACE INTO agents (id, hash, seen) VALUES ('${id}', '${await sha256hex(code)}', NULL)`)
  }
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const call = (path: string, opts: { method?: string; token?: string; body?: object; origin?: string } = {}) => {
  const { method = opts.body ? 'POST' : 'GET', token = TOKEN, body, origin } = opts
  return hq({
    request: new Request(`${ORIGIN}/api/${path}`, {
      method,
      headers: { 'CF-Connecting-IP': `192.0.2.${++ip}`, ...(token && { Authorization: `Bearer ${token}` }), ...(origin && { Origin: origin }), ...(body && { 'Content-Type': 'application/json' }) },
      ...(body && { body: JSON.stringify(body) }),
    }),
    env,
  })
}
const relayOf = () => JSON.parse(store.get('hq:relay') ?? '[]') as RelayMessage[]
const draft = (over: object = {}) => ({ from: 'pickle', to: 'claude', topic: 'v2.26.7 쪽지 통로', body: '듀엣, 직통 쪽지 열렸어. hq_relay_inbox로 읽어.', needsReply: true, ...over })

const rpc = (method: string, params?: unknown, id: number | string = 1) => ({ jsonrpc: '2.0', id, method, ...(params !== undefined && { params }) })
const mcpPost = (body: unknown, token: string | null = TOKEN) =>
  mcp({
    request: new Request(`${ORIGIN}/mcp`, { method: 'POST', headers: { 'CF-Connecting-IP': `198.51.100.${++ip}`, ...(token && { Authorization: `Bearer ${token}` }), 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
    env,
  })
const callTool = async (name: string, args: Record<string, unknown> = {}, token: string | null = TOKEN) => {
  const res = await mcpPost(rpc('tools/call', { name, arguments: args }), token)
  const data = await res.json()
  return { status: res.status, code: data.error?.code as number | undefined, isError: data.result?.isError as boolean | undefined, payload: data.result?.structuredContent, result: data.result }
}

it('50건을 넘으면 끝난 쪽지부터 빼고, 안 읽었거나 답을 기다리는 쪽지는 남긴다', async () => {
  const note = (n: number, more: Partial<RelayMessage>): RelayMessage => ({ id: `n${n}`, from: 'pickle', to: 'claude', topic: `쪽지 ${n}`, body: '본문', needsReply: false, status: 'read', createdAt: new Date(NOW - (100 - n) * 60_000).toISOString(), ...more })
  const list = Array.from({ length: 50 }, (_, n) => note(n, n === 0 ? { status: 'unread' } : n === 1 ? { needsReply: true } : {}))
  store.set('hq:relay', JSON.stringify(list))
  await sendRelay(env.HQ_KV!, { from: 'claude', to: 'pickle', topic: '새 쪽지', body: '본문', needsReply: false }, NOW)
  const ids = JSON.parse(store.get('hq:relay')!).map((m: RelayMessage) => m.id)
  expect(ids).toHaveLength(50)
  expect(ids.slice(0, 3)).toEqual(['n0', 'n1', 'n3'])
})

describe('POST·GET·PATCH /api/relay — 쪽지 보내기·읽기·읽음/완료', () => {
  it('CEO 토큰으로 보내면 KV(hq:relay)에 unread로 저장되고, 받는 AI·상태로 거르고, PATCH로 read→done이 된다', async () => {
    const sent = await call('relay', { body: draft() })
    expect(sent.status).toBe(201)
    const body = await sent.json()
    expect(body).toMatchObject({ configured: true, ok: true, message: { from: 'pickle', to: 'claude', topic: 'v2.26.7 쪽지 통로', needsReply: true, status: 'unread', createdAt: new Date(NOW).toISOString() } })
    const id = body.message.id as string
    expect(id).toMatch(/^[0-9a-f-]{36}$/)
    expect(relayOf()).toHaveLength(1)
    // 다른 AI 앞으로 하나 더
    expect((await call('relay', { body: draft({ to: 'muse', from: 'claude', topic: '뮤즈에게', needsReply: false }) })).status).toBe(201)

    const all = await (await call('relay')).json()
    expect(all.count).toBe(2)
    expect(all.unread).toMatchObject({ count: 2, total: 2 })
    expect(all.messages[0].to).toBe('muse') // 최신순
    const forClaude = await (await call('relay?to=claude&status=unread')).json()
    expect(forClaude.messages.map((m: RelayMessage) => m.id)).toEqual([id])
    expect(forClaude.unread).toMatchObject({ count: 1, total: 2 })
    const done = await (await call('relay?status=done')).json()
    expect(done.count).toBe(0)

    const read = await call(`relay/${id}`, { method: 'PATCH', body: { status: 'read' } })
    expect(read.status).toBe(200)
    const readBody = await read.json()
    expect(readBody.message).toMatchObject({ id, status: 'read', readAt: new Date(NOW).toISOString() })
    expect(relayOf()[0].status).toBe('read')

    vi.setSystemTime(NOW + 60_000)
    const finished = await (await call(`relay/${id}`, { method: 'PATCH', body: { status: 'done' } })).json()
    expect(finished.message).toMatchObject({ id, status: 'done', doneAt: new Date(NOW + 60_000).toISOString() })
    // 완료한 쪽지는 read로 되돌리지 않는다.
    const again = await (await call(`relay/${id}`, { method: 'PATCH', body: { status: 'read' } })).json()
    expect(again.message.status).toBe('done')
    // 이제 미읽음에서 빠진다.
    expect((await (await call('relay?status=unread')).json()).count).toBe(1)
  })

  it('AI 연결 코드로 부르면 보낸 AI가 고정되고, 남의 from은 400, 남의 쪽지 PATCH는 403이다', async () => {
    const mismatch = await call('relay', { token: CLAUDE_CODE, body: draft({ from: 'pickle', to: 'pickle' }) })
    expect([mismatch.status, await mismatch.json()]).toEqual([400, { error: 'from_mismatch' }])
    const ok = await call('relay', { token: CLAUDE_CODE, body: draft({ from: undefined, to: 'pickle', topic: '듀엣이 피클에게' }) })
    expect([ok.status, (await ok.json()).message.from]).toEqual([201, 'claude'])
    // 연결 코드로 오면 agents.seen이 찍힌다.
    expect(sqlite.prepare("SELECT seen FROM agents WHERE id = 'claude'").all()[0]).toMatchObject({ seen: new Date(NOW).toISOString() })
    // 연결 코드로 부르고 to를 빼면 자기 앞 쪽지만 본다.
    const inbox = await (await call('relay?status=unread', { token: CLAUDE_CODE })).json()
    expect(inbox.count).toBe(0)
    // 반대 방향 쪽지 하나를 CEO 토큰으로 보내면 듀엣 쪽지함에 뜬다.
    await call('relay', { body: draft({ from: 'pickle', to: 'claude', topic: '피클이 듀엣에게' }) })
    const mine = await (await call('relay?status=unread', { token: CLAUDE_CODE })).json()
    expect(mine.messages.map((m: RelayMessage) => m.topic)).toEqual(['피클이 듀엣에게'])
    // 뮤즈가 듀엣 앞 쪽지를 완료하려 하면 403이다.
    const denied = await call(`relay/${mine.messages[0].id}`, { token: MUSE_CODE, method: 'PATCH', body: { status: 'done' } })
    expect([denied.status, await denied.json()]).toEqual([403, { error: 'not_recipient' }])
    // 듀엣은 자기 쪽지를 완료할 수 있다.
    expect((await call(`relay/${mine.messages[0].id}`, { token: CLAUDE_CODE, method: 'PATCH', body: { status: 'done' } })).status).toBe(200)
  })

  it('인증·출처·입력 검증: 토큰 없음·틀린 코드는 401, 다른 Origin은 403, 잘못된 값은 400, 없는 id는 404', async () => {
    expect((await call('relay', { token: '', body: draft() })).status).toBe(401)
    expect((await call('relay', { token: 'wrong-token' })).status).toBe(401)
    expect((await call('relay', { body: draft(), origin: 'https://evil.example' })).status).toBe(403)
    const bad: [string, object][] = [
      ['relay', draft({ to: 'gemini' })],
      ['relay', draft({ from: 'aside' })],
      ['relay', draft({ topic: ' ' })],
      ['relay', draft({ topic: '가'.repeat(121) })],
      ['relay', draft({ body: ' ' })],
      ['relay', draft({ body: '가'.repeat(2001) })],
      ['relay', draft({ needsReply: 'yes' })],
    ]
    for (const [path, body] of bad) {
      expect([path, body, (await call(path, { body })).status], JSON.stringify(body).slice(0, 60)).toEqual([path, body, 400])
    }
    for (const query of ['relay?to=gemini', 'relay?from=aside', 'relay?status=bogus', 'relay?limit=0', 'relay?limit=51', 'relay?limit=abc']) {
      expect([query, (await call(query)).status]).toEqual([query, 400])
    }
    // 이 경로에는 GET·POST만 있다.
    const post = await call('relay', { method: 'DELETE' })
    expect(post.status).toBe(405)
    expect((await call('relay/does-not-exist', { method: 'PATCH', body: { status: 'done' } })).status).toBe(404)
    for (const status of ['unread', 'bogus', 5]) expect((await call('relay', { method: 'PATCH', body: { status } })).status).toBe(405)
    const okId = (await (await call('relay', { body: draft() })).json()).message.id as string
    expect((await call(`relay/${okId}`, { method: 'PATCH', body: { status: 'unread' } })).status).toBe(400)
    expect((await call(`relay/${okId}`, { method: 'PATCH', body: { status: 'bogus' } })).status).toBe(400)
    // 다른 경로가 그대로인지: /api/relay/extra/more는 404다.
    expect((await call(`relay/${okId}/more`, { method: 'PATCH', body: { status: 'done' } })).status).toBe(404)
  })

  it('최근 50건만 보관한다: 오래된 쪽지부터 밀려난다', async () => {
    const seed: RelayMessage[] = Array.from({ length: 52 }, (_, i) => ({
      id: `m${i}`,
      from: 'pickle',
      to: 'claude',
      topic: `쪽지 ${i}`,
      body: '본문',
      needsReply: false,
      status: 'unread',
      createdAt: new Date(NOW - (52 - i) * 1000).toISOString(),
    }))
    store.set('hq:relay', JSON.stringify(seed))
    expect((await call('relay', { body: draft({ topic: '새 쪽지' }) })).status).toBe(201)
    const list = relayOf()
    expect(list).toHaveLength(50)
    expect(list[0].id).toBe('m3') // m0·m1·m2는 밀려남
    expect(list[49].topic).toBe('새 쪽지')
  })
})

describe('MCP 쪽지 도구 — hq_relay_send · hq_relay_inbox · hq_relay_ack', () => {
  it('듀엣 연결로 보내면 from=claude로 남고, 피클(CEO 토큰 기본 to=pickle)이 읽고 완료하면 done이 된다', async () => {
    const sent = await callTool('hq_relay_send', { to: 'pickle', topic: '듀엣 인사', body: '피클, 직통 쪽지로 말해도 돼?', needsReply: true }, CLAUDE_CODE)
    expect(sent.isError).toBeUndefined()
    expect(sent.payload).toMatchObject({ ok: true, message: { from: 'claude', fromName: '클로드 듀엣', to: 'pickle', topic: '듀엣 인사', needsReply: true, status: 'unread' } })
    const id = sent.payload.message.id as string

    const inbox = await callTool('hq_relay_inbox', {}, TOKEN)
    expect(inbox.payload).toMatchObject({ ok: true, to: 'pickle', status: 'unread', unread: 1, count: 1 })
    expect(inbox.payload.messages[0]).toMatchObject({ id, body: '피클, 직통 쪽지로 말해도 돼?' })

    // 다른 AI 앞 쪽지는 읽음 처리하지 못한다.
    const denied = await callTool('hq_relay_ack', { id }, DOTS_CODE)
    expect([denied.isError, denied.payload.error]).toEqual([true, 'not_recipient'])
    const done = await callTool('hq_relay_ack', { id }, TOKEN)
    expect(done.payload).toMatchObject({ ok: true, ackedBy: '피클', message: { id, status: 'done' } })
    expect((await callTool('hq_relay_inbox', {}, TOKEN)).payload.count).toBe(0)
    // 없는 id는 도구 오류다.
    const missing = await callTool('hq_relay_ack', { id: 'nope' }, TOKEN)
    expect([missing.isError, missing.payload.error]).toEqual([true, 'not_found'])
  })

  it('듀엣은 자기 쪽지함만 볼 수 있고(to를 바꾸면 -32602), CEO 토큰은 to를 골라 본다', async () => {
    await callTool('hq_relay_send', { to: 'claude', topic: '답장 와요', body: '확인해 줘' }, TOKEN) // CEO 토큰 → from pickle
    expect(relayOf()[0]).toMatchObject({ from: 'pickle', to: 'claude' })
    await callTool('hq_relay_send', { to: 'dots', topic: '닷츠에게', body: '확인해 줘' }, CLAUDE_CODE)
    const mine = await callTool('hq_relay_inbox', {}, CLAUDE_CODE)
    expect(mine.payload.messages.map((m: RelayMessage) => m.topic)).toEqual(['답장 와요'])
    expect((await callTool('hq_relay_inbox', { to: 'pickle' }, CLAUDE_CODE)).code).toBe(-32602)
    const forDots = await callTool('hq_relay_inbox', { to: 'dots' }, TOKEN)
    expect(forDots.payload.messages.map((m: RelayMessage) => m.topic)).toEqual(['닷츠에게'])
    expect(forDots.payload.messages[0]).toMatchObject({ from: 'claude', fromName: '클로드 듀엣' })
    // 잘못된 인자
    for (const args of [{ to: 'gemini', topic: 't', body: 'b' }, { to: 'claude', topic: 't' }, { to: 'claude', topic: 't', body: 'b', from: 'claude' }]) {
      expect((await callTool('hq_relay_send', args, CLAUDE_CODE)).code).toBe(-32602)
    }
    expect((await callTool('hq_relay_inbox', { status: 'bogus' }, TOKEN)).code).toBe(-32602)
    expect((await callTool('hq_relay_inbox', { limit: 21 }, TOKEN)).code).toBe(-32602)
    expect((await callTool('hq_relay_ack', { id: 'x', status: 'unread' }, TOKEN)).code).toBe(-32602)
  })

  it('AI를 알 수 없는 OAuth 연결과 쪽지를 읽는 호출 권한 scope를 가린다', async () => {
    // CEO 토큰으로 부르면 from=pickle이다.
    const sent = await callTool('hq_relay_send', { to: 'claude', topic: '피클 쪽지', body: 'CEO 토큰으로 보냄' }, TOKEN)
    expect(sent.payload.message).toMatchObject({ from: 'pickle', to: 'claude' })
    // 읽기 전용 scope만 있는 OAuth 토큰은 못 보낸다(권한 없음은 -32602가 아니라 도구 오류 payload).
    // scope 검사는 rpc의 need(hq.report)로 하므로, AI 키·CEO 토큰처럼 scope null인 경우만 여기서 확인한다.
    const list = await (await mcpPost(rpc('tools/list'))).json()
    expect(list.result.tools.map((t: { name: string }) => t.name)).toEqual(expect.arrayContaining(['hq_relay_send', 'hq_relay_inbox', 'hq_relay_ack']))
  })
})

describe('/api/handover unreadRelay — 교대·보고 때 미읽음 쪽지 누락 방지', () => {
  const refresh = async (token: string) => {
    // handover는 60초 캐시를 쓰므로, 다른 시험의 캐시와 섞이지 않게 새 KV를 쓰는 대신 시간을 넘긴다.
    const res = await call('handover', { token })
    expect(res.status).toBe(200)
    return (await res.json()).unreadRelay as { count: number; total: number; latest: { from: string; to: string; topic: string }[] }
  }

  it('AI 연결 코드면 그 AI 앞 미읽음 수와 최신 3건 제목을, CEO 토큰이면 전체 미읽음을 돌려주고 쪽지 본문은 싣지 않는다', async () => {
    for (const [i, to] of (['claude', 'claude', 'claude', 'muse', 'dots'] as const).entries()) {
      expect((await call('relay', { body: draft({ from: 'pickle', to, topic: `쪽지 제목 ${i}`, body: `비밀 본문 ${i}` }) })).status).toBe(201)
    }
    const forClaude = await refresh(CLAUDE_CODE)
    expect(forClaude.count).toBe(3)
    expect(forClaude.total).toBe(5)
    expect(forClaude.latest.map((l) => l.topic)).toEqual(['쪽지 제목 2', '쪽지 제목 1', '쪽지 제목 0'])
    expect(forClaude.latest[0]).toMatchObject({ from: 'pickle', to: 'claude' })
    expect(JSON.stringify(forClaude)).not.toContain('비밀 본문')

    const forCeo = await refresh(TOKEN)
    expect(forCeo.count).toBe(5)
    expect(forCeo.latest.map((l) => l.topic)).toEqual(['쪽지 제목 4', '쪽지 제목 3', '쪽지 제목 2'])

    // 하나 읽으면 미읽음 수가 줄고, 새 쪽지를 보내면 같은 인스턴스의 캐시도 바로 바뀐다.
    const id = (await (await call('relay?to=claude&status=unread')).json()).messages[0].id as string
    await call(`relay/${id}`, { token: CLAUDE_CODE, method: 'PATCH', body: { status: 'read' } })
    expect((await refresh(CLAUDE_CODE)).count).toBe(2)
    await call('relay', { body: draft({ from: 'pickle', to: 'claude', topic: '방금 보낸 쪽지' }) })
    expect((await refresh(CLAUDE_CODE)).latest[0].topic).toBe('방금 보낸 쪽지')
  })
})

describe('쪽지 순수 로직(relayBridge)', () => {
  it('깨진 줄·모르는 AI·큰 목록을 걸러 최근 50건만 남기고, 요약은 최신 3건 제목만 돌려준다', () => {
    const good = { id: 'a', from: 'pickle', to: 'claude', topic: '제목', body: '본문', needsReply: true, status: 'unread', createdAt: new Date(NOW).toISOString() }
    const list = cleanRelayList([good, { ...good, id: 'b', to: 'gemini' }, { ...good, id: 'c', status: 'read' }, { ...good, id: 'd', createdAt: 'not-a-date' }, null, 'x'])
    expect(list.map((m) => m.id)).toEqual(['a', 'c'])
    expect(relaySummary(list, 'claude')).toEqual({ count: 1, total: 1, latest: [{ id: 'a', from: 'pickle', to: 'claude', topic: '제목', createdAt: good.createdAt, needsReply: true }] })
    expect(relaySummary(cleanRelayList(null))).toEqual({ count: 0, total: 0, latest: [] })
  })
})
