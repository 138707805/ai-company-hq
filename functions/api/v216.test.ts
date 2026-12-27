// @vitest-environment node
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeD1 } from '../../src/test-d1'
import { toBase64Url } from '../../src/webpush'
import { applyCommandStatus, mirrorReport, onRequest as hq, type Env } from './hq'
import { onRequest as files } from './files/[[route]]'
import { noticeTitle } from './push/[[route]]'

const ORIGIN = 'https://hq.example'
const SECRET = 'test-only-value'
const at = '2026-12-27T03:00:00.000Z'
let store: Map<string, string>
let kv: NonNullable<Env['HQ_KV']>
let env: Env
let vapid: Pick<Env, 'VAPID_PUBLIC_KEY' | 'VAPID_PRIVATE_KEY' | 'VAPID_SUBJECT'>
let ip = 0

beforeAll(async () => {
  const pair = async () => (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair
  const raw = async (key: CryptoKey) => toBase64Url(new Uint8Array(await crypto.subtle.exportKey('raw', key)))
  const server = await pair()
  vapid = { VAPID_PUBLIC_KEY: await raw(server.publicKey), VAPID_PRIVATE_KEY: (await crypto.subtle.exportKey('jwk', server.privateKey)).d, VAPID_SUBJECT: 'https://hq.example' }
})
beforeEach(() => {
  store = new Map()
  kv = { get: async (key) => store.get(key) ?? null, put: async (key, value) => void store.set(key, value) }
  env = { CEO_TOKEN: SECRET, HQ_KV: kv }
  ip++
})
afterEach(() => void vi.unstubAllGlobals())

const call = (path: string, method: string, body?: unknown) =>
  hq({ request: new Request(`${ORIGIN}/api/${path}`, { method, headers: { 'CF-Connecting-IP': `203.0.113.${ip}`, Authorization: `Bearer ${SECRET}` }, ...(body !== undefined && { body: JSON.stringify(body) }) }), env })
const json = async (r: Response | Promise<Response>) => [(await r).status, await (await r).json()]
const instruct = (id: string, text: string, more: object = {}) => ({ id, at, action: 'instruct', status: 'queued', text, division: 'media', ...more })
const log = () => JSON.parse(store.get('hq:commands') ?? '[]')

describe('명령의 맡길 AI와 지시만 고르기', () => {
  it('instruct는 ai를 저장하고 GET /api/commands가 돌려주며, 잘못된 이름이나 네 개는 거절한다', async () => {
    const ok = await call('command', 'POST', { action: 'instruct', text: '영상 만들어와', division: 'media', ai: ['claude', 'claude', 'muse'] })
    expect(ok.status).toBe(200)
    expect(log()[0].ai).toEqual(['claude', 'muse'])
    const list = await json(call('commands?limit=5', 'GET'))
    expect(list[1].commands[0].ai).toEqual(['claude', 'muse'])
    for (const ai of [['gpt'], ['claude', 'claude', 'muse', 'pickle'], 'claude', [1]]) expect((await call('command', 'POST', { action: 'instruct', text: '일', ai })).status).toBe(400)
    expect((await call('command', 'POST', { action: 'instruct', text: '일' })).status).toBe(200)
    expect(log().at(-1).ai).toBeUndefined()
  })

  it('action=instruct는 서버에서 먼저 거른 뒤 limit을 적용한다', async () => {
    const items = [instruct('i1', '첫 지시'), instruct('i2', '둘째 지시'), ...Array.from({ length: 5 }, (_, i) => ({ id: `a${i}`, at, action: 'approve', projectId: 'x', name: 'X' }))]
    store.set('hq:commands', JSON.stringify(items))
    const [, found] = await json(call('commands?action=instruct&limit=5', 'GET'))
    expect(found.commands.map((c: { id: string }) => c.id)).toEqual(['i2', 'i1'])
    expect((await call('commands?action=nope', 'GET')).status).toBe(400)
    const [, all] = await json(call('commands?limit=3', 'GET'))
    expect(all.commands).toHaveLength(3)
  })

  it('GET의 note는 300자까지 남는다', async () => {
    store.set('hq:commands', JSON.stringify([instruct('n1', '일', { note: '가'.repeat(300) })]))
    const [, found] = await json(call('commands?limit=5', 'GET'))
    expect(found.commands[0].note).toHaveLength(300)
  })
})

describe('결과물(artifacts)', () => {
  const video = { title: '북한 미사일 브리프', kind: 'video', url: 'https://drive.google.com/file/d/abc/view', mime: 'video/mp4', sizeBytes: 7846345 }

  it('유효한 결과물을 저장하고 돌려주며, 목록을 보내면 통째로 바뀌고 빈 목록이면 지운다', async () => {
    store.set('hq:commands', JSON.stringify([instruct('c1', '북한 미사일 영상만들어와')]))
    const [, saved] = await json(call('command/status', 'POST', { id: 'c1', status: 'done', note: '다 됐어요', artifacts: [video, { title: '원본', kind: 'link', url: '/api/files/nk.mp4' }] }))
    expect(saved.command.artifacts).toEqual([video, { title: '원본', kind: 'link', url: '/api/files/nk.mp4' }])
    const [, listed] = await json(call('commands?action=instruct&limit=5', 'GET'))
    expect(listed.commands[0].artifacts).toHaveLength(2)
    await call('command/status', 'POST', { id: 'c1', status: 'done', artifacts: [video] })
    expect(log()[0].artifacts).toEqual([video])
    await call('command/status', 'POST', { id: 'c1', status: 'done', artifacts: [] })
    expect(log()[0].artifacts).toBeUndefined()
  })

  it('javascript:, data:, http:, 상대 이중 슬래시와 형식이 틀린 결과물은 400 invalid_artifacts다', async () => {
    store.set('hq:commands', JSON.stringify([instruct('c1', '일')]))
    for (const bad of [
      [{ title: 'x', kind: 'video', url: 'javascript:alert(1)' }],
      [{ title: 'x', kind: 'image', url: 'data:image/png;base64,AAAA' }],
      [{ title: 'x', kind: 'link', url: 'http://example.com' }],
      [{ title: 'x', kind: 'link', url: '//evil.example/a' }],
      [{ title: 'x', kind: 'exe', url: '/a' }],
      [{ title: '', kind: 'link', url: '/a' }],
      Array.from({ length: 9 }, (_, i) => ({ title: `결과 ${i}`, kind: 'link', url: `/a${i}` })),
      'nope',
    ]) {
      const [status, body] = await json(call('command/status', 'POST', { id: 'c1', status: 'done', artifacts: bad }))
      expect([status, body.error], JSON.stringify(bad)).toEqual([400, 'invalid_artifacts'])
    }
    expect(log()[0].artifacts).toBeUndefined()
  })

  it('게시판(D1) 보고에도 결과물이 들어간다', async () => {
    const { db, sqlite } = fakeD1()
    sqlite.exec('CREATE TABLE items (key TEXT PRIMARY KEY, value TEXT, rev INTEGER NOT NULL)')
    sqlite.exec(`INSERT INTO items VALUES ('command:l1', '${JSON.stringify({ id: 'l1', at, text: '영상 만들어와', division: 'media', remoteId: 'c1', done: false })}', 1)`)
    store.set('hq:commands', JSON.stringify([instruct('c1', '영상 만들어와')]))
    const on = { ...env, HQ_DB: db }
    expect((await hq({ request: new Request(`${ORIGIN}/api/command/status`, { method: 'POST', headers: { 'CF-Connecting-IP': `203.0.113.${ip}`, Authorization: `Bearer ${SECRET}` }, body: JSON.stringify({ id: 'c1', status: 'done', note: '완성', artifacts: [video] }) }), env: on })).status).toBe(200)
    const report = JSON.parse(String((sqlite.prepare("SELECT value FROM items WHERE key = 'report:l1/pickle'").all())[0].value))
    expect(report).toMatchObject({ command: 'l1', ai: 'pickle', state: 'done', text: '[영상·미디어본부] 완성', artifacts: [video] })
  })
})

describe('상태가 바뀌면 BY 알림을 서버가 보낸다', () => {
  const endpoint = 'https://fcm.googleapis.com/fcm/send/ok-201'
  let keys: { p256dh: string; auth: string }
  beforeAll(async () => {
    const client = (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair
    keys = { p256dh: toBase64Url(new Uint8Array(await crypto.subtle.exportKey('raw', client.publicKey))), auth: toBase64Url(new Uint8Array(16)) }
  })
  const service = () => {
    const sent = vi.fn(async () => new Response(null, { status: 201 }))
    vi.stubGlobal('fetch', sent)
    return sent
  }
  it('done·blocked로 바뀔 때 발신자 제목과 tag=지시 id로 보내고, 같은 상태에 결과물만 붙이면 다시 보내지 않는다', async () => {
    const sent = service()
    store.set('hq:push:subs', JSON.stringify([{ endpoint, keys, addedAt: at, updatedAt: at }]))
    store.set('hq:commands', JSON.stringify([instruct('c9', '영상 만들어와', { division: 'media' })]))
    const on = { ...env, ...vapid }
    const post = (body: object) => hq({ request: new Request(`${ORIGIN}/api/command/status`, { method: 'POST', headers: { 'CF-Connecting-IP': `203.0.113.${ip}`, Authorization: `Bearer ${SECRET}` }, body: JSON.stringify(body) }), env: on })
    expect((await post({ id: 'c9', status: 'done', note: '완성했어요' })).status).toBe(200)
    await vi.waitFor(() => expect(sent).toHaveBeenCalledOnce())
    const [, init] = sent.mock.calls[0] as unknown as [string, RequestInit]
    expect(String(init.body)).not.toContain('완성했어요') // 암호화된 본문이다.
    expect(init.headers).toMatchObject({ 'Content-Encoding': 'aes128gcm' })
    // 같은 상태에 결과물만 붙이는 요청은 알림을 또 보내지 않는다.
    await post({ id: 'c9', status: 'done', artifacts: [{ title: '영상', kind: 'video', url: 'https://drive.google.com/file/d/abc/view' }] })
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(sent).toHaveBeenCalledOnce()
    expect(log()[0].artifacts).toHaveLength(1)
  })

  it('알림 키가 없으면 조용히 넘어가고, 보류·완료 전환은 제목에 발신자를 붙인다', async () => {
    const sent = service()
    store.set('hq:push:subs', JSON.stringify([{ endpoint, keys, addedAt: at, updatedAt: at }]))
    store.set('hq:commands', JSON.stringify([instruct('c8', '점검해 줘', { division: 'dev' })]))
    await call('command/status', 'POST', { id: 'c8', status: 'blocked', note: '승인이 필요해요' })
    expect(sent).not.toHaveBeenCalled() // 이 테스트의 env에는 VAPID 키가 없다.
    const on = { ...env, ...vapid }
    await hq({ request: new Request(`${ORIGIN}/api/command/status`, { method: 'POST', headers: { 'CF-Connecting-IP': `203.0.113.${ip}`, Authorization: `Bearer ${SECRET}` }, body: JSON.stringify({ id: 'c8', status: 'done', note: '끝났어요' }) }), env: on })
    await vi.waitFor(() => expect(sent).toHaveBeenCalledOnce())
  })
})

describe('AI 보고를 KV에도 비춘다(mirrorReport)', () => {
  function setup() {
    const { db, sqlite } = fakeD1()
    sqlite.exec('CREATE TABLE items (key TEXT PRIMARY KEY, value TEXT, rev INTEGER NOT NULL)')
    sqlite.exec(`INSERT INTO items VALUES ('command:l1', '${JSON.stringify({ id: 'l1', at, text: '영상 만들어와', division: 'media', remoteId: 'kv1', done: false })}', 1)`)
    store.set('hq:commands', JSON.stringify([instruct('kv1', '영상 만들어와', { division: 'media' })]))
    return db
  }
  it('AI가 보고를 시작하면 진행 중으로, 끝내면 완료와 접두 메모로 바뀌고 이미 완료면 덮지 않는다', async () => {
    const db = setup()
    expect(await mirrorReport(env, db, 'l1', { ai: 'pickle', state: 'doing' }, Date.now())).toBe(true)
    expect(log()[0].status).toBe('running')
    expect(await mirrorReport(env, db, 'l1', { ai: 'pickle', state: 'done', text: '영상 완성' }, Date.now())).toBe(true)
    expect(log()[0]).toMatchObject({ status: 'done', note: '[영상·미디어본부] 영상 완성' })
    expect(await mirrorReport(env, db, 'l1', { ai: 'gpt', state: 'done', text: '통과 가능\n- 좋음' }, Date.now())).toBe(false)
    expect(log()[0].note).toBe('[영상·미디어본부] 영상 완성')
  })
  it('이어진 KV 항목이 없으면 아무것도 바꾸지 않는다', async () => {
    const db = setup()
    store.set('hq:commands', JSON.stringify([instruct('other', '다른 일', { division: 'media' })]))
    expect(await mirrorReport(env, db, 'l1', { ai: 'pickle', state: 'done', text: '끝' }, Date.now())).toBe(false)
    expect(log()[0].status).toBe('queued')
  })
})

describe('선택 파일 보관함 /api/files', () => {
  const hit = (path: string, method = 'GET', headers: Record<string, string> = {}, on: Env = env) =>
    files({ request: new Request(`${ORIGIN}${path}`, { method, headers }), env: on })
  it('HQ_FILES 바인딩이 없으면 404 files_not_configured', async () => {
    const [status, body] = await json(hit('/api/files/a.mp4'))
    expect([status, body.error]).toEqual([404, 'files_not_configured'])
  })
  it('로그인하지 않으면 401, 잘못된 키는 400, 범위 요청은 206으로 일부만 준다', async () => {
    const data = new TextEncoder().encode('abcdefghij')
    const bucket = {
      head: async (key: string) => (key === 'nk/brief.mp4' ? { size: data.length, httpMetadata: { contentType: 'video/mp4' } } : null),
      get: async (key: string, options?: { range?: { offset: number; length?: number } }) => {
        if (key !== 'nk/brief.mp4') return null
        const { offset = 0, length = data.length - offset } = options?.range ?? {}
        return { body: new Response(data.slice(offset, offset + length)).body!, size: data.length, httpMetadata: { contentType: 'video/mp4' } }
      },
    }
    const on = { ...env, HQ_FILES: bucket }
    expect((await hit('/api/files/nk/brief.mp4', 'GET', {}, on)).status).toBe(401)
    expect((await hit('/api/files/a%2e%2e/b', 'GET', { Authorization: `Bearer ${SECRET}` }, on)).status).toBe(400)
    expect((await hit('/api/files/a%2F..%2Fb', 'GET', { Authorization: `Bearer ${SECRET}` }, on)).status).toBe(400)
    expect((await hit('/api/files/none.mp4', 'GET', { Authorization: `Bearer ${SECRET}` }, on)).status).toBe(404)
    const whole = await hit('/api/files/nk/brief.mp4', 'GET', { Authorization: `Bearer ${SECRET}` }, on)
    expect([whole.status, whole.headers.get('Content-Type'), whole.headers.get('Accept-Ranges'), await whole.text()]).toEqual([200, 'video/mp4', 'bytes', 'abcdefghij'])
    const part = await hit('/api/files/nk/brief.mp4', 'GET', { Authorization: `Bearer ${SECRET}`, Range: 'bytes=2-5' }, on)
    expect([part.status, part.headers.get('Content-Range'), part.headers.get('Content-Length'), await part.text()]).toEqual([206, 'bytes 2-5/10', '4', 'cdef'])
    expect((await hit('/api/files/nk/brief.mp4', 'GET', { Authorization: `Bearer ${SECRET}`, Range: 'bytes=50-' }, on)).status).toBe(416)
    const head = await hit('/api/files/nk/brief.mp4', 'HEAD', { Authorization: `Bearer ${SECRET}` }, on)
    expect([head.status, head.headers.get('Content-Length')]).toEqual([200, '10'])
    expect((await hit('/api/files/nk/brief.mp4', 'POST', { Authorization: `Bearer ${SECRET}` }, on)).status).toBe(405)
  })
})

it('알림 제목은 발신자 머리를 겹치지 않게 한 번만 붙인다', () => {
  expect(noticeTitle('범용 비서실', '범용 비서실')).toBe('범용 비서실')
  expect(noticeTitle('오늘 날씨', '정보본부')).toBe('[정보본부] 오늘 날씨')
  expect(noticeTitle('[법무실] 확인', '정보본부')).toBe('[법무실] 확인')
  expect(noticeTitle('범용 비서실', '보안실')).toBe('[보안실] 범용 비서실')
})

it('applyCommandStatus는 KV 목록을 통째로 저장하고 상태를 돌려준다', async () => {
  const list = [instruct('x1', '일')]
  const out = await applyCommandStatus(env, kv, list, list[0], { status: 'running', note: '시작' }, Date.now())
  expect(out).toMatchObject({ status: 'running', note: '[영상·미디어본부] 시작' })
  expect(log()[0].note).toBe('[영상·미디어본부] 시작')
})
