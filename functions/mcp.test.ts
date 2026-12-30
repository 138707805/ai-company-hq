// @vitest-environment node
import { beforeEach, describe, expect, it } from 'vitest'
import { version } from '../package.json'
import { fakeD1 } from '../src/test-d1'
import { onRequest as agent } from './api/agent/[[route]]'
import { onRequest as hq, type Env } from './api/hq'
import type { LiveEnv } from './api/live'
import { onRequest as mcp } from './mcp'

const ORIGIN = 'https://hq.example'
const TOKEN = 'test-only-value'
const at = '2026-12-27T03:00:00.000Z'
let store: Map<string, string>
let kv: NonNullable<Env['HQ_KV']>
let env: LiveEnv
let ip = 0

beforeEach(() => {
  store = new Map()
  kv = { get: async (key) => store.get(key) ?? null, put: async (key, value) => void store.set(key, value) }
  env = { CEO_TOKEN: TOKEN, HQ_KV: kv }
  ip++
})

const post = (body: unknown, more: { token?: string | null; origin?: string; headers?: Record<string, string>; method?: string; path?: string } = {}) => {
  const { token = TOKEN, origin, headers = {}, method = 'POST', path = '/mcp' } = more
  return mcp({
    request: new Request(`${ORIGIN}${path}`, {
      method,
      headers: { 'CF-Connecting-IP': `203.0.113.${++ip}`, ...(token !== null && { Authorization: `Bearer ${token}` }), ...(origin && { Origin: origin }), ...(body !== undefined && { 'Content-Type': 'application/json' }), ...headers },
      ...(body !== undefined && { body: typeof body === 'string' ? body : JSON.stringify(body) }),
    }),
    env,
  })
}
const rpc = (method: string, params?: unknown, id: number | string = 1) => ({ jsonrpc: '2.0', id, method, ...(params !== undefined && { params }) })
const callTool = (name: string, args: Record<string, unknown> = {}, token: string | null = TOKEN) => post(rpc('tools/call', { name, arguments: args }), { token })
const readTool = async (res: Response) => {
  const data = await res.json()
  return { error: data.error, isError: data.result?.isError, payload: data.result?.structuredContent, text: data.result?.content?.[0]?.text, result: data.result }
}
const instruct = (id: string, text: string, more: object = {}) => ({ id, at, action: 'instruct', status: 'queued', text, division: 'media', ...more })
const log = () => JSON.parse(store.get('hq:commands') ?? '[]')
const sha256 = async (text: string) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))].map((b) => b.toString(16).padStart(2, '0')).join('')
const keyFor = async (ai: string) => {
  const res = await agent({ request: new Request(`${ORIGIN}/api/agent/key`, { method: 'POST', headers: { 'CF-Connecting-IP': `203.0.113.${++ip}`, Authorization: `Bearer ${TOKEN}` }, body: JSON.stringify({ ai, on: true }) }), env })
  return (await res.json()).code as string
}

describe('POST /mcp 문', () => {
  it('GET·DELETE는 405, 인증이 없거나 틀리면 401, Origin이 다른 사이트면 403이다', async () => {
    const get = await post(undefined, { method: 'GET' })
    expect([get.status, get.headers.get('Allow')]).toEqual([405, 'POST, OPTIONS'])
    expect((await post(undefined, { method: 'DELETE' })).status).toBe(405)
    for (const token of [null, 'wrong-token']) {
      const res = await post(rpc('initialize', {}), { token })
      expect([res.status, await res.json()]).toEqual([401, { error: 'unauthorized' }])
      expect(res.headers.get('WWW-Authenticate')).toContain('Bearer')
    }
    expect((await post(rpc('initialize', {}), { origin: 'https://evil.example' })).status).toBe(403)
    expect((await post(rpc('initialize', {}), { origin: ORIGIN })).status).toBe(200)
    const pre = await post(undefined, { method: 'OPTIONS', origin: ORIGIN, token: null })
    expect([pre.status, pre.headers.get('Access-Control-Allow-Headers')]).toEqual([204, 'Authorization, Content-Type, MCP-Protocol-Version'])
    expect(pre.headers.get('Access-Control-Allow-Origin')).toBeNull()
    expect((await post(undefined, { method: 'OPTIONS', origin: ORIGIN, token: null })).headers.get('Access-Control-Allow-Origin')).not.toBe('*')
    expect((await post(undefined, { path: '/mcp/more' })).status).toBe(404)
  })

  it('CORS 허용 헤더를 열지 않고, *를 쓰지 않는다. 본문의 토큰·모르는 프로토콜 판·큰 본문은 막는다', async () => {
    const ok = await post(rpc('initialize', {}))
    for (const name of ['Access-Control-Allow-Origin', 'Access-Control-Allow-Credentials']) expect(ok.headers.get(name)).toBeNull()
    expect((await post(rpc('initialize', { note: TOKEN }))).status).toBe(400)
    expect(store.get('hq:commands')).toBeUndefined()
    const bad = await post(rpc('initialize', {}), { headers: { 'MCP-Protocol-Version': '9999-12-31' } })
    expect([bad.status, (await bad.json()).error.code]).toEqual([400, -32600])
    expect((await post('x'.repeat(33 * 1024))).status).toBe(413)
    expect((await post('{oops')).status).toBe(400)
  })

  it('HQ_KV가 없으면 503, 서버에 CEO 토큰이 없으면 401이다', async () => {
    env = { CEO_TOKEN: TOKEN }
    expect([(await post(rpc('initialize', {}))).status, (await (await post(rpc('initialize', {}))).json()).error]).toEqual([503, 'not_configured'])
    env = { HQ_KV: kv }
    expect((await post(rpc('initialize', {}))).status).toBe(401)
  })
})

describe('JSON-RPC와 MCP 방식', () => {
  it('initialize는 클라이언트 판을 맞춰 돌려주고, 서버 정보와 안전한 안내만 준다', async () => {
    const res = await post(rpc('initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'aside', version: '1' } }))
    expect(res.status).toBe(200)
    const { jsonrpc, id, result } = await res.json()
    expect([jsonrpc, id]).toEqual(['2.0', 1])
    expect(result).toMatchObject({ protocolVersion: '2025-03-26', capabilities: { tools: { listChanged: false } }, serverInfo: { name: 'ai-company-hq', version } })
    expect(version).toBe('2.27.3')
    expect(result.instructions).toContain('hq_list_commands')
    expect(result.instructions).toContain('hq_get_handover')
    expect(JSON.stringify(result)).not.toContain(TOKEN)
    const other = await post(rpc('initialize', { protocolVersion: '9999-12-31' }))
    expect((await other.json()).result.protocolVersion).toBe('2025-06-18')
  })

  it('알림(notifications/initialized)은 202 본문 없이 받고, 모르는 메서드는 -32601이다', async () => {
    const note = await post({ jsonrpc: '2.0', method: 'notifications/initialized' })
    expect([note.status, await note.text()]).toEqual([202, ''])
    const unknown = await post(rpc('resources/delete', { uri: 'x' }))
    expect(unknown.status).toBe(200)
    expect((await unknown.json()).error).toMatchObject({ code: -32601 })
    const bad = await post({ jsonrpc: '1.0', id: 2, method: 'tools/list' })
    expect([bad.status, (await bad.json()).error.code]).toEqual([400, -32600])
  })

  it('tools/list는 안전한 도구 8개만, 읽기 힌트와 스키마와 함께 보여 준다', async () => {
    const { result } = await (await post(rpc('tools/list'))).json()
    expect(result.tools.map((t: { name: string }) => t.name)).toEqual([
      'hq_list_commands',
      'hq_get_status',
      'hq_get_handover',
      'hq_submit_report',
      'hq_write_handoff',
      'hq_relay_send',
      'hq_relay_inbox',
      'hq_relay_ack',
    ])
    const by = Object.fromEntries(result.tools.map((t: { name: string }) => [t.name, t]))
    expect(by.hq_list_commands.annotations).toMatchObject({ readOnlyHint: true })
    expect(by.hq_get_status.annotations).toMatchObject({ readOnlyHint: true })
    expect(by.hq_get_handover.annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false })
    expect(by.hq_submit_report.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: false })
    expect(by.hq_relay_send.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: false })
    expect(by.hq_relay_inbox.annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false })
    expect(by.hq_relay_ack.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: false })
    for (const tool of result.tools) {
      expect(tool.inputSchema.type).toBe('object')
    }
    expect(by.hq_submit_report.description).toContain('삭제·결제·외부 발송·전화·설정 변경은 하지 않습니다')
    // 도구 이름에는 삭제·결제·발송·전화·설정 변경이 없다(비서실 안쪽 AI 간 쪽지 hq_relay_send는 외부로 나가지 않아 뺀다).
    const named = result.tools.filter((t: { name: string }) => !t.name.startsWith('hq_relay_')).map((t: { name: string; title: string }) => `${t.name} ${t.title}`)
    expect(JSON.stringify(named)).not.toMatch(/delete|remove|pay|send|call|결제|전화|발송|삭제|설정/i)
    expect(by.hq_relay_send.description).toContain('외부로 나가는 메일·문자는 보내지 않습니다')
    expect(JSON.stringify(result)).not.toMatch(/hq_(delete|pay|send|call|cancel|set)/)
  })

  it('모르는 도구와 틀린 인자는 -32602로 거절한다', async () => {
    for (const [name, args] of [
      ['hq_delete_everything', {}],
      ['hq_list_commands', { limit: 21 }],
      ['hq_list_commands', { limit: 0 }],
      ['hq_list_commands', { limit: '5' }],
      ['hq_list_commands', { status: 'bogus' }],
      ['hq_list_commands', { pending: 'yes' }],
      ['hq_list_commands', { extra: 1 }],
      ['hq_get_status', { anything: true }],
      ['hq_submit_report', { id: 'a', status: 'queued' }],
      ['hq_write_handoff', {}],
      ['hq_write_handoff', { text: ' ' }],
      ['hq_write_handoff', { text: '가'.repeat(2001) }],
      ['hq_write_handoff', { text: '메모', ai: 'pickle' }],
      ['hq_submit_report', { id: 'a', status: 'cancelled' }],
      ['hq_submit_report', { id: 'a' }],
      ['hq_submit_report', { id: 'a', status: 'done', note: 5 }],
      ['hq_submit_report', { id: 'a', status: 'done', note: '가'.repeat(2001) }],
      ['hq_submit_report', { id: 'a', status: 'done', artifacts: [{ title: 'x', kind: 'video', url: 'javascript:alert(1)' }] }],
      ['hq_submit_report', { id: 'a', status: 'done', artifacts: [{ title: 'x', kind: 'link', url: 'http://example.com' }] }],
      ['hq_submit_report', { id: 'a', status: 'done', artifacts: [{ title: 'x', kind: 'link', url: '//evil.example/a' }] }],
      ['hq_submit_report', { id: 'a', status: 'done', artifacts: Array.from({ length: 9 }, (_, i) => ({ title: `r${i}`, kind: 'link', url: `/a${i}` })) }],
    ] as const) {
      const res = await callTool(name, args as Record<string, unknown>)
      const data = await res.json()
      expect([name, data.error?.code], JSON.stringify(args)).toEqual([name, -32602])
    }
    const noName = await post(rpc('tools/call', {}))
    expect((await noName.json()).error.code).toBe(-32602)
    const badArgs = await post(rpc('tools/call', { name: 'hq_get_status', arguments: [] }))
    expect((await badArgs.json()).error.code).toBe(-32602)
  })
})

describe('도구: 읽기', () => {
  it('hq_list_commands는 지시만 최신순으로, limit·status·pending을 지켜 돌려주고 저장된 다른 칸은 내보내지 않는다', async () => {
    store.set(
      'hq:commands',
      JSON.stringify([
        instruct('i1', '첫 지시', { ai: ['aside'], secretExtra: '나가면 안 되는 값' }),
        { id: 'a1', at, action: 'approve', projectId: 'x', name: 'X' },
        instruct('i2', '둘째 지시', { status: 'running' }),
        instruct('i3', '셋째 지시', { status: 'done', note: '[어사이드] 끝냄', updatedAt: at }),
        instruct('i4', '넷째 지시', { status: 'blocked', note: '[GPT 닷츠] 승인 필요' }),
      ]),
    )
    const all = await readTool(await callTool('hq_list_commands'))
    expect(all.payload.commands.map((c: { id: string }) => c.id)).toEqual(['i4', 'i3', 'i2', 'i1'])
    expect(all.payload.count).toBe(4)
    expect(all.payload.commands[3]).toMatchObject({ id: 'i1', text: '첫 지시', status: 'queued', division: 'media', ai: ['aside'] })
    expect(all.text).toBe(JSON.stringify(all.payload))
    expect(all.text).not.toContain('나가면 안 되는 값')
    expect(all.text).not.toContain('approve')
    expect(all.isError).toBeUndefined()

    const two = await readTool(await callTool('hq_list_commands', { limit: 2 }))
    expect(two.payload.commands.map((c: { id: string }) => c.id)).toEqual(['i4', 'i3'])
    const running = await readTool(await callTool('hq_list_commands', { status: 'running' }))
    expect(running.payload.commands.map((c: { id: string }) => c.id)).toEqual(['i2'])
    const pending = await readTool(await callTool('hq_list_commands', { pending: true }))
    expect(pending.payload.commands.map((c: { id: string }) => c.id)).toEqual(['i4', 'i2', 'i1'])
    store.set('hq:commands', JSON.stringify(Array.from({ length: 30 }, (_, i) => instruct(`c${i}`, `지시 ${i}`))))
    expect((await readTool(await callTool('hq_list_commands', { limit: 20 }))).payload.commands).toHaveLength(20)
    expect((await readTool(await callTool('hq_list_commands'))).payload.count).toBe(10)
  })

  it('hq_get_status는 버전·지금 총괄·상태별 건수·최근 보고 5건을 주고, AI 키로 온 접속은 서열 밖 AI를 총괄로 세지 않는다', async () => {
    const { db, sqlite } = fakeD1()
    sqlite.exec('CREATE TABLE agents (id TEXT PRIMARY KEY, hash TEXT NOT NULL, seen TEXT) WITHOUT ROWID')
    sqlite.exec('CREATE TABLE acting_override (id TEXT PRIMARY KEY, ai TEXT NOT NULL, at TEXT NOT NULL) WITHOUT ROWID')
    sqlite.exec('CREATE TABLE items (key TEXT PRIMARY KEY, value TEXT, rev INTEGER NOT NULL)')
    const hashOf = (id: string) => id.padEnd(64, '0')
    const touch = (id: string, seen: string | null) => sqlite.exec(`INSERT OR REPLACE INTO agents (id, hash, seen) VALUES ('${id}', '${hashOf(id)}', ${seen === null ? 'NULL' : `'${seen}'`})`)
    touch('pickle', new Date(Date.now() - 60_000).toISOString())
    touch('aside', new Date().toISOString())
    store.set(
      'hq:commands',
      JSON.stringify([
        instruct('r1', '첫 보고', { status: 'done', note: '[정보부] 첫째', updatedAt: '2026-12-27T01:00:00.000Z' }),
        instruct('q1', '대기 일'),
        instruct('r2', '둘째 보고', { status: 'done', note: '[어사이드] 둘째', updatedAt: '2026-12-27T03:00:00.000Z' }),
        instruct('r3', '셋째 보고', { status: 'blocked', note: '[영상·미디어부] 셋째', updatedAt: '2026-12-27T02:00:00.000Z' }),
        instruct('r4', '넷째', { status: 'running', note: '넷째' , updatedAt: '2026-12-27T02:30:00.000Z' }),
        instruct('r5', '다섯째', { status: 'done', note: '다섯째', updatedAt: '2026-12-27T02:10:00.000Z' }),
        instruct('r6', '여섯째', { status: 'done', note: '여섯째', updatedAt: '2026-12-27T00:30:00.000Z' }),
        { id: 'ap', at, action: 'approve', projectId: 'x', name: 'X', note: '승인 메모' },
      ]),
    )
    const on = { ...env, HQ_DB: db }
    const res = await mcp({ request: new Request(`${ORIGIN}/mcp`, { method: 'POST', headers: { 'CF-Connecting-IP': '203.0.113.200', Authorization: `Bearer ${TOKEN}` }, body: JSON.stringify(rpc('tools/call', { name: 'hq_get_status', arguments: {} })) }), env: on })
    const data = await readTool(res)
    expect(data.payload.version).toBe('2.27.3')
    expect(data.payload.acting).toEqual({ ai: 'pickle', name: '피클', auto: true })
    expect(data.payload.counts).toEqual({ queued: 1, running: 1, done: 4, blocked: 1, total: 7 })
    expect(data.payload.recentReports).toHaveLength(5)
    expect(data.payload.recentReports.map((r: { id: string }) => r.id)).toEqual(['r2', 'r4', 'r5', 'r3', 'r1'])
    expect(data.payload.recentReports[0]).toMatchObject({ id: 'r2', text: '둘째 보고', status: 'done', note: '[어사이드] 둘째' })
    expect(data.text).not.toContain(TOKEN)

    // CEO가 고정하면 auto=false, 신호가 끊기면 다음 순위가 총괄이다.
    sqlite.exec(`INSERT OR REPLACE INTO acting_override (id, ai, at) VALUES ('now', 'claude', '${at}')`)
    const pinned = await readTool(await mcp({ request: new Request(`${ORIGIN}/mcp`, { method: 'POST', headers: { 'CF-Connecting-IP': '203.0.113.201', Authorization: `Bearer ${TOKEN}` }, body: JSON.stringify(rpc('tools/call', { name: 'hq_get_status', arguments: {} })) }), env: on }))
    expect(pinned.payload.acting).toEqual({ ai: 'claude', name: '클로드 듀엣', auto: false })
    sqlite.exec('DELETE FROM acting_override')
    sqlite.exec(`UPDATE agents SET seen = '${new Date(Date.now() - 30 * 60_000).toISOString()}' WHERE id = 'pickle'`)
    sqlite.exec(`INSERT OR REPLACE INTO agents (id, hash, seen) VALUES ('claude', '${'1'.repeat(64)}', '${new Date().toISOString()}')`)
    const next = await readTool(await mcp({ request: new Request(`${ORIGIN}/mcp`, { method: 'POST', headers: { 'CF-Connecting-IP': '203.0.113.202', Authorization: `Bearer ${TOKEN}` }, body: JSON.stringify(rpc('tools/call', { name: 'hq_get_status', arguments: {} })) }), env: on }))
    expect(next.payload.acting).toEqual({ ai: 'claude', name: '클로드 듀엣', auto: true })
  })
})

describe('도구: 인수인계 패킷(hq_get_handover)', () => {
  it('읽기 전용으로 4각 교대근무 공유 장부를 돌려주고, 인자 없이만 부르며 KV를 쓰지 않는다', async () => {
    store.set(
      'hq:commands',
      JSON.stringify([
        instruct('q1', '대기 중인 일'),
        instruct('d1', '끝난 일', { status: 'done', updatedAt: '2026-12-27T03:00:00.000Z' }),
      ]),
    )
    const before = JSON.stringify([...store.entries()])
    const data = await readTool(await callTool('hq_get_handover'))
    expect(data.isError).toBeUndefined()
    expect(data.payload).toMatchObject({ kind: 'handover-packet', version: 1 })
    expect(data.payload.rank.map((r: { rank: number; name: string }) => `${r.rank} ${r.name}`)).toEqual(['1 피클', '2 클로드 듀엣', '3 뮤즈', '4 GPT 닷츠'])
    expect(data.payload.inProgress.map((c: { id: string }) => c.id)).toEqual(['q1'])
    expect(data.payload.recentDone.map((c: { id: string }) => c.id)).toEqual(['d1'])
    expect(data.payload.forbidden).toHaveLength(5)
    expect(data.text).not.toContain(TOKEN)
    expect(JSON.stringify([...store.entries()])).toBe(before) // 읽기만 한다.
    expect((await (await callTool('hq_get_handover', { extra: 1 })).json()).error.code).toBe(-32602) // 인자는 받지 않는다.
  })
})

describe('도구: 보고 기록(hq_submit_report)', () => {
  it('지시에 진행·완료 보고를 남기고 결과물을 붙이며, KV·D1 게시판의 보고가 함께 바뀐다', async () => {
    const { db, sqlite } = fakeD1()
    sqlite.exec('CREATE TABLE items (key TEXT PRIMARY KEY, value TEXT, rev INTEGER NOT NULL)')
    sqlite.exec(`INSERT INTO items VALUES ('command:local1', '${JSON.stringify({ id: 'local1', at, text: '영상 만들어와', division: 'media', remoteId: 'kv1', done: false, ai: ['aside'] })}', 1)`)
    store.set('hq:commands', JSON.stringify([instruct('kv1', '영상 만들어와', { ai: ['aside'] })]))
    const on = { ...env, HQ_DB: db }
    const send = (args: object, token: string | null = TOKEN) =>
      mcp({ request: new Request(`${ORIGIN}/mcp`, { method: 'POST', headers: { 'CF-Connecting-IP': `203.0.113.${++ip}`, ...(token && { Authorization: `Bearer ${token}` }) }, body: JSON.stringify(rpc('tools/call', { name: 'hq_submit_report', arguments: args })) }), env: on })

    const started = await readTool(await send({ id: 'kv1', status: 'running' }))
    expect(started.isError).toBeUndefined()
    expect(started.payload).toMatchObject({ ok: true, reportedBy: '어사이드', command: { id: 'kv1', status: 'running' } })
    expect(log()[0]).toMatchObject({ id: 'kv1', status: 'running' })

    const video = { title: '완성 영상', kind: 'video', url: 'https://drive.google.com/file/d/abc/view', mime: 'video/mp4' }
    const done = await readTool(await send({ id: 'kv1', status: 'done', note: '다 됐어요', artifacts: [video, { title: '원본', kind: 'link', url: '/api/files/nk.mp4' }] }))
    expect(done.payload).toMatchObject({ ok: true, reportedBy: '어사이드', command: { id: 'kv1', status: 'done', note: '[어사이드] 다 됐어요', artifacts: [video, { title: '원본', kind: 'link', url: '/api/files/nk.mp4' }] } })
    expect(log()[0]).toMatchObject({ status: 'done', note: '[어사이드] 다 됐어요' })
    expect(log()[0].artifacts).toHaveLength(2)
    // D1 게시판: 단계와 보고가 함께 바뀐다.
    const relay = JSON.parse(String((sqlite.prepare("SELECT value FROM items WHERE key = 'relay:local1'").all())[0].value))
    expect(relay.stage).toBe(5)
    const report = JSON.parse(String((sqlite.prepare("SELECT value FROM items WHERE key = 'report:local1/aside'").all())[0].value))
    expect(report).toMatchObject({ command: 'local1', ai: 'aside', state: 'done', text: '[어사이드] 다 됐어요' })
    expect(report.artifacts).toHaveLength(2)

    const blocked = await readTool(await send({ id: 'kv1', status: 'blocked', note: '승인 필요' }))
    expect(blocked.payload.command).toMatchObject({ status: 'blocked', note: '[어사이드] 승인 필요' })
  })

  it('없는 id는 도구 오류(isError)로 답하고 아무것도 바꾸지 않으며, 긴 메모도 접두를 붙여 줄바꿈까지 그대로 남긴다', async () => {
    store.set('hq:commands', JSON.stringify([instruct('i1', '일', { ai: ['dots'] }), { id: 'ap', at, action: 'approve', projectId: 'x', name: 'X' }]))
    const before = store.get('hq:commands')
    const missing = await readTool(await callTool('hq_submit_report', { id: 'nope', status: 'done', note: '끝' }))
    expect(missing.isError).toBe(true)
    expect(missing.payload).toMatchObject({ ok: false, error: 'not_found' })
    const approve = await readTool(await callTool('hq_submit_report', { id: 'ap', status: 'done' }))
    expect(approve.isError).toBe(true)
    expect(store.get('hq:commands')).toBe(before)

    const long = await readTool(await callTool('hq_submit_report', { id: 'i1', status: 'done', note: `첫 줄\n${'가'.repeat(1996)}` }))
    expect(long.payload.command.note).toBe(`[GPT 닷츠] 첫 줄\n${'가'.repeat(1996)}`)
    expect(long.payload.command.status).toBe('done')
  })

  it('지시 id가 없는 새 일은 text와 함께 시작부터 기록하고, 교대 패킷의 진행 중에 누가 잡고 있는지까지 실린다', async () => {
    const { db, sqlite } = fakeD1()
    sqlite.exec('CREATE TABLE items (key TEXT PRIMARY KEY, value TEXT, rev INTEGER NOT NULL)')
    env = { ...env, HQ_DB: db }
    const claude = await keyFor('claude')
    const start = { id: 'ext:champ-training-v2', text: '챔피언 훈련 앱 고도화', status: 'running', note: '지금: 화면 고치기 / 다음: 시험' }
    const res = await readTool(await callTool('hq_submit_report', start, claude))
    expect(res.payload).toMatchObject({ ok: true, reportedBy: '클로드 듀엣', command: { id: start.id, status: 'running', by: 'claude', ai: ['claude'] } })
    expect(sqlite.prepare("SELECT key FROM items WHERE key = 'command:ext:champ-training-v2'").all()).toHaveLength(1)
    const packet = (await readTool(await callTool('hq_get_handover'))).payload
    expect(packet.inProgress).toMatchObject([{ id: start.id, by: 'claude', text: start.text, note: expect.stringContaining('다음: 시험') }])
    expect(packet.unreadRelay).toMatchObject({ count: 0 })
    // 같은 id로 다시 불러도 한 건이고, 대표가 시킨 글은 바뀌지 않는다.
    await callTool('hq_submit_report', { ...start, text: '다른 글', status: 'done' }, claude)
    expect(log()).toMatchObject([{ id: start.id, text: start.text, status: 'done' }])
    // ext: 모양이 아니거나 text가 없으면 만들지 않는다.
    for (const bad of [{ id: 'champ', text: 'x', status: 'running' }, { id: 'ext:new', status: 'running' }, { id: 'ext:나쁜 이름', text: 'x', status: 'running' }]) expect((await readTool(await callTool('hq_submit_report', bad, claude))).payload.error).toBe('not_found')
    expect(log()).toHaveLength(1)
  })

  it('다른 AI가 하고 있는 일은 겹쳐 시작하지 못하고, 교대로 넘겨받거나 3시간 넘게 멈췄으면 이어받는다', async () => {
    env = { ...env, HQ_DB: fakeD1().db }
    const [claude, dots] = [await keyFor('claude'), await keyFor('dots')]
    const run = (more: object = {}, key = dots) => callTool('hq_submit_report', { id: 'i1', status: 'running', ...more }, key).then(readTool)
    store.set('hq:commands', JSON.stringify([instruct('i1', '일')]))
    expect((await run({ note: '1단계' }, claude)).payload.ok).toBe(true)
    expect((await run({ note: '2단계' }, claude)).payload.ok).toBe(true) // 하던 AI는 계속 고친다.
    const before = store.get('hq:commands')
    const taken = await run()
    expect(taken).toMatchObject({ isError: true, payload: { error: 'already_taken', by: 'claude' } })
    expect(store.get('hq:commands')).toBe(before)
    expect((await run({ takeover: true })).payload.command.by).toBe('dots')
    expect((await run({}, claude)).payload.error).toBe('already_taken')
    store.set('hq:commands', JSON.stringify([{ ...log()[0], updatedAt: new Date(Date.now() - 3 * 3_600_000).toISOString() }]))
    expect((await run({}, claude)).payload.command.by).toBe('claude')
  })

  it('AI 키(Bearer)로 부르면 그 AI가 보고한 것으로 남고 다녀간 시각(seen)이 찍힌다. CEO 토큰은 AI 키의 통로(/api/agent)에서 401이다', async () => {
    const { db, sqlite } = fakeD1()
    env = { ...env, HQ_DB: db }
    store.set('hq:commands', JSON.stringify([instruct('i1', '일', { ai: ['dots'] })]))
    const dots = await keyFor('dots')
    expect(dots).toMatch(/^[0-9a-f]{64}$/)
    expect(JSON.stringify(sqlite.prepare('SELECT * FROM agents').all())).not.toContain(dots)
    const res = await readTool(await callTool('hq_submit_report', { id: 'i1', status: 'done', note: '끝냈어요' }, dots))
    expect(res.payload).toMatchObject({ ok: true, reportedBy: 'GPT 닷츠', command: { note: '[GPT 닷츠] 끝냈어요' } })
    const seen = sqlite.prepare("SELECT seen FROM agents WHERE id = 'dots'").all()[0].seen as string
    expect(seen).toMatch(/^\d{4}-\d\d-\d\dT/)

    // 이 키는 /mcp만 연다. /api/agent/*에는 CEO 토큰도, MCP 키도 들어가지 못한다.
    const wrong = await agent({ request: new Request(`${ORIGIN}/api/agent/work`, { headers: { Authorization: `Bearer ${dots}`, 'CF-Connecting-IP': '203.0.113.222' } }), env })
    expect(wrong.status).toBe(401)
    const ceoOnAgent = await agent({ request: new Request(`${ORIGIN}/api/agent/work`, { headers: { Authorization: `Bearer ${TOKEN}`, 'CF-Connecting-IP': '203.0.113.223' } }), env })
    expect(ceoOnAgent.status).toBe(401)

    // 끊으면 바로 막힌다.
    await agent({ request: new Request(`${ORIGIN}/api/agent/key`, { method: 'POST', headers: { Authorization: `Bearer ${TOKEN}`, 'CF-Connecting-IP': '203.0.113.224' }, body: JSON.stringify({ ai: 'dots', on: false }) }), env })
    expect((await callTool('hq_get_status', {}, dots)).status).toBe(401)
    // 모르는 키와 서열 3종 키도 구분한다.
    expect((await callTool('hq_get_status', {}, 'not-a-key')).status).toBe(401)
    const muse = await keyFor('muse')
    expect((await readTool(await callTool('hq_get_status', {}, muse))).payload.version).toBe('2.27.3')
  })

  it('AI 키로 온 보고는 지시에 맡긴 AI가 아니라 보고한 AI 이름으로 남고, 기존 연결 키의 해시와 같은 규칙으로 찾는다', async () => {
    const { db, sqlite } = fakeD1()
    env = { ...env, HQ_DB: db }
    store.set('hq:commands', JSON.stringify([instruct('i1', '일', { ai: ['aside', 'dots'] })]))
    const aside = await keyFor('aside')
    expect(sqlite.prepare('SELECT hash FROM agents WHERE id = ?').all('aside')[0].hash).toBe(await sha256(aside))
    const res = await readTool(await callTool('hq_submit_report', { id: 'i1', status: 'done', note: '어사이드가 끝냄' }, aside))
    expect(res.payload.command.note).toBe('[어사이드] 어사이드가 끝냄')
  })
})

describe('도구: 인수인계 메모(hq_write_handoff)', () => {
  it('연결 키의 AI 이름으로 남기고, 덮어쓴 앞 메모를 돌려주며, hq_get_handover에서 읽힌다', async () => {
    env = { ...env, HQ_DB: fakeD1().db }
    const [claude, dots] = [await keyFor('claude'), await keyFor('dots')]
    expect((await readTool(await callTool('hq_write_handoff', { text: '하던 일: 제안서\n남은 일: 표 확인' }, claude))).payload).toEqual({ ok: true, writtenBy: '클로드 듀엣', previous: null })
    expect((await readTool(await callTool('hq_get_handover', {}, dots))).payload.handoff).toMatchObject({ ai: 'claude', text: expect.stringContaining('남은 일: 표 확인') })
    const next = await readTool(await callTool('hq_write_handoff', { text: '표 확인함' }, dots))
    expect(next.payload).toMatchObject({ ok: true, writtenBy: 'GPT 닷츠', previous: { ai: 'claude', text: '하던 일: 제안서\n남은 일: 표 확인' } })
    // 바로 앞 읽기가 60초 캐시(v2.26.5)를 채웠어도 새 메모는 곧바로 읽힌다.
    expect((await readTool(await callTool('hq_get_handover', {}, claude))).payload.handoff).toMatchObject({ ai: 'dots', text: '표 확인함' })
    // 다른 AI의 통로(/api/agent/work)도 닷츠가 남긴 메모를 그대로 읽는다.
    const work = await agent({ request: new Request(`${ORIGIN}/api/agent/work`, { headers: { Authorization: `Bearer ${claude}`, 'CF-Connecting-IP': '203.0.113.231' } }), env })
    expect((await work.json()).handoff).toMatchObject({ ai: 'dots', text: '표 확인함' })
  })

  it('AI를 알 수 없는 CEO 토큰과 본문에 든 연결 키는 거절하고 앞 메모를 지킨다', async () => {
    env = { ...env, HQ_DB: fakeD1().db }
    const claude = await keyFor('claude')
    await callTool('hq_write_handoff', { text: '첫 메모' }, claude)
    expect((await readTool(await callTool('hq_write_handoff', { text: '덮기' }))).payload).toMatchObject({ ok: false, error: 'unknown_writer' })
    expect((await callTool('hq_write_handoff', { text: `키 ${claude}` }, claude)).status).toBe(400)
    expect((await readTool(await callTool('hq_get_handover', {}, claude))).payload.handoff.text).toBe('첫 메모')
  })
})

describe('맡길 AI 5종 + Gemini', () => {
  it('POST /api/command의 ai는 어사이드·GPT 닷츠를 받고, 네 개나 모르는 이름은 거절한다', async () => {
    const send = (ai: unknown) => hq({ request: new Request(`${ORIGIN}/api/command`, { method: 'POST', headers: { 'CF-Connecting-IP': `203.0.113.${++ip}`, Authorization: `Bearer ${TOKEN}` }, body: JSON.stringify({ action: 'instruct', text: '자료 정리해 줘', division: 'intel', ai }) }), env })
    expect((await send(['aside', 'dots', 'aside'])).status).toBe(200)
    expect(log()[0].ai).toEqual(['aside', 'dots'])
    for (const ai of [['aside', 'dots', 'claude', 'muse'], ['gpt'], ['aside', 'aside', 'aside', 'aside']]) expect((await send(ai)).status).toBe(400)
  })
})
