// @vitest-environment node
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { toBase64Url } from '../../src/webpush'
import { signSession, type Env } from './hq'
import { onRequest } from './push/[[route]]'

const ORIGIN = 'https://hq.example'
const SECRET = 'test-only-value'
const SUBS = 'hq:push:subs'
let store: Map<string, string>
let env: Env
let vapid: Pick<Env, 'VAPID_PUBLIC_KEY' | 'VAPID_PRIVATE_KEY' | 'VAPID_SUBJECT'>
let keys: { p256dh: string; auth: string }
let ip = 0

beforeAll(async () => {
  const pair = async () => (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair
  const raw = async (key: CryptoKey) => toBase64Url(new Uint8Array(await crypto.subtle.exportKey('raw', key)))
  const [server, client] = [await pair(), await pair()]
  vapid = { VAPID_PUBLIC_KEY: await raw(server.publicKey), VAPID_PRIVATE_KEY: (await crypto.subtle.exportKey('jwk', server.privateKey)).d, VAPID_SUBJECT: 'https://ai-company-hq-3y8.pages.dev' }
  keys = { p256dh: await raw(client.publicKey), auth: toBase64Url(new Uint8Array(16)) }
})
beforeEach(() => {
  store = new Map()
  env = { CEO_TOKEN: SECRET, ...vapid, HQ_KV: { get: async (key) => store.get(key) ?? null, put: async (key, value) => void store.set(key, value) } }
  ip++
})
afterEach(() => void vi.unstubAllGlobals())

const call = (path: string, method = 'GET', body?: unknown, { on = env, ...headers }: { on?: Env } & Record<string, unknown> = {}) =>
  onRequest({
    request: new Request(`${ORIGIN}/api/push/${path}`, { method, headers: { 'CF-Connecting-IP': `203.0.113.${ip}`, Authorization: `Bearer ${SECRET}`, ...(headers as Record<string, string>) }, ...(body !== undefined && { body: typeof body === 'string' ? body : JSON.stringify(body) }) }),
    env: on,
  })
const answer = async (response: Response | Promise<Response>) => [(await response).status, await (await response).json()]
const endpoint = (id: string | number) => `https://fcm.googleapis.com/fcm/send/${id}`
const subscribe = (id: string | number, on = env) => answer(call('subscribe', 'POST', { subscription: { endpoint: endpoint(id), expirationTime: null, keys } }, { on }))
const saved = (): { endpoint: string }[] => JSON.parse(store.get(SUBS) ?? '[]')
/** 푸시 서비스를 흉내 낸다. 주소의 끝이 응답 상태다. */
const service = () => {
  const sent = vi.fn(async (url: string, _: RequestInit) => {
    if (url.endsWith('down')) throw new TypeError('failed')
    return new Response(null, { status: Number(url.split('-').at(-1)) || 201 })
  })
  vi.stubGlobal('fetch', sent)
  return sent
}
const ROUTES: [string, string, unknown?][] = [['public-key', 'GET'], ['status', 'GET'], ['subscribe', 'POST', {}], ['subscribe', 'DELETE', {}], ['send', 'POST', { body: 'x' }]]

describe('/api/push 공통', () => {
  it.each(ROUTES)('%s %s은 로그인해야 하고, 오리진과 KV를 다른 주소와 똑같이 본다', async (path, method, body) => {
    const sent = service()
    for (const Authorization of ['', 'Bearer wrong']) expect(await answer(call(path, method, body, { Authorization }))).toEqual([401, { error: 'unauthorized' }])
    expect(await answer(call(path, method, body, { on: { ...env, CEO_TOKEN: undefined } }))).toEqual([401, { error: 'unauthorized' }])
    expect((await call(path, method, body, { Origin: 'https://evil.example' })).status).toBe(403)
    expect(await answer(call(path, method, body, { on: { ...env, HQ_KV: undefined } }))).toEqual([200, { configured: false }])
    expect([store.size, sent.mock.calls]).toEqual([0, []])
  })

  it.each([['GET', undefined], ['POST', { subscription: null }]])('로그인 쿠키로도 된다(%s)', async (method, body) => {
    const { value } = await signSession(SECRET, Date.now())
    const cookie = { Authorization: '', Cookie: `hq_session=${value}` }
    expect((await call(method === 'GET' ? 'status' : 'subscribe', method, body, cookie)).status).toBe(method === 'GET' ? 200 : 400)
  })

  it('한 주소의 두 메서드를 나눠 받고, 맞지 않는 메서드에는 받는 것을 모두 알린다', async () => {
    const wrong = await call('subscribe', 'PUT', {})
    expect([wrong.status, await wrong.json(), wrong.headers.get('Allow')]).toEqual([405, { error: 'method_not_allowed' }, 'POST, DELETE'])
    expect((await call('send')).headers.get('Allow')).toBe('POST')
    expect((await call('status', 'POST', {})).headers.get('Allow')).toBe('GET')
    expect((await call('nope')).status).toBe(404)
  })

  it('1분에 30번까지만 받는다', async () => {
    for (let i = 0; i < 30; i++) expect((await call('status')).status).toBe(200)
    expect((await call('status')).status).toBe(429)
  })
})

describe('공개키와 상태', () => {
  it('키가 다 있고 형식이 맞을 때만 공개키를 주고, 비밀키는 어디에도 주지 않는다', async () => {
    expect(await answer(call('public-key'))).toEqual([200, { configured: true, publicKey: vapid.VAPID_PUBLIC_KEY }])
    for (const wrong of [{ VAPID_PUBLIC_KEY: undefined }, { VAPID_PRIVATE_KEY: '' }, { VAPID_SUBJECT: undefined }, { VAPID_SUBJECT: 'hq' }, { VAPID_PRIVATE_KEY: 'AAAA' }]) {
      const on = { ...env, ...wrong }
      expect(await answer(call('public-key', 'GET', undefined, { on }))).toEqual([200, { configured: false, publicKey: null }])
      expect(await answer(call('status', 'GET', undefined, { on }))).toEqual([200, { configured: false, count: 0 }])
    }
  })

  it('기기 수는 저장된 구독의 수이고, 깨진 값은 세지 않는다', async () => {
    expect(await answer(call('status'))).toEqual([200, { configured: true, count: 0 }])
    await subscribe('a')
    await subscribe('b')
    expect(await answer(call('status'))).toEqual([200, { configured: true, count: 2 }])
    store.set(SUBS, JSON.stringify([...saved(), 'x', { endpoint: 'https://evil.example', keys }]))
    expect(await answer(call('status'))).toEqual([200, { configured: true, count: 2 }])
    store.set(SUBS, '{')
    expect(await answer(call('status'))).toEqual([200, { configured: true, count: 0 }])
  })
})

describe('구독과 해지', () => {
  it('필요한 값만 저장하고, 같은 기기는 덮어쓰며, 평면 본문도 받는다', async () => {
    expect(await subscribe('a')).toEqual([200, { configured: true, ok: true, count: 1 }])
    const [first] = saved() as unknown as { addedAt: string }[]
    expect(first).toEqual({ endpoint: endpoint('a'), keys, addedAt: expect.stringMatching(/Z$/), updatedAt: expect.stringMatching(/Z$/) })
    const auth = toBase64Url(new Uint8Array(16).fill(7))
    expect(await answer(call('subscribe', 'POST', { endpoint: endpoint('a'), keys: { ...keys, auth } }))).toEqual([200, { configured: true, ok: true, count: 1 }])
    expect(saved()).toEqual([{ endpoint: endpoint('a'), keys: { ...keys, auth }, addedAt: first.addedAt, updatedAt: expect.stringMatching(/Z$/) }])
  })

  it('틀린 구독은 400이고 저장하지 않는다', async () => {
    for (const subscription of [null, {}, { endpoint: endpoint('a') }, { endpoint: 'http://fcm.googleapis.com/x', keys }, { endpoint: 'https://evil.example/x', keys }, { endpoint: endpoint('a'.repeat(1024)), keys }, { endpoint: endpoint('a'), keys: { ...keys, auth: 'AA' } }, { endpoint: endpoint('a'), keys: { ...keys, p256dh: keys.auth } }]) {
      expect(await answer(call('subscribe', 'POST', { subscription }))).toEqual([400, { error: 'invalid_subscription' }])
    }
    expect(store.size).toBe(0)
  })

  it('열 대까지만 받지만, 이미 있는 기기는 다시 켤 수 있다', async () => {
    for (let i = 0; i < 10; i++) expect(await subscribe(i)).toEqual([200, { configured: true, ok: true, count: i + 1 }])
    expect(await subscribe('new')).toEqual([400, { error: 'too_many_devices' }])
    expect(await subscribe(3)).toEqual([200, { configured: true, ok: true, count: 10 }])
    expect(saved()).toHaveLength(10)
  })

  it('본문이나 쿼리로 받은 기기만 뺀다', async () => {
    for (const id of ['a', 'b', 'c']) await subscribe(id)
    expect(await answer(call('subscribe', 'DELETE', { endpoint: endpoint('a') }))).toEqual([200, { configured: true, ok: true, count: 2, removed: 1 }])
    expect(await answer(call(`subscribe?endpoint=${encodeURIComponent(endpoint('b'))}`, 'DELETE'))).toEqual([200, { configured: true, ok: true, count: 1, removed: 1 }])
    expect(await answer(call('subscribe', 'DELETE', { endpoint: endpoint('b') }))).toEqual([200, { configured: true, ok: true, count: 1, removed: 0 }])
    for (const body of [undefined, {}, { endpoint: 1 }, { endpoint: '' }]) expect(await answer(call('subscribe', 'DELETE', body))).toEqual([400, { error: 'missing_field' }])
    expect(saved().map((d) => d.endpoint)).toEqual([endpoint('c')])
  })
})

describe('보내기', () => {
  it('키가 없으면 503이고 아무 데도 보내지 않는다', async () => {
    const sent = service()
    expect(await answer(call('send', 'POST', { body: '안녕' }, { on: { ...env, VAPID_PRIVATE_KEY: undefined } }))).toEqual([503, { error: 'push_not_configured', configured: false }])
    expect(sent).not.toHaveBeenCalled()
  })

  it('모든 기기에 암호화해 보내고, 사라진 기기는 빼며, 구독 주소는 응답에 적지 않는다', async () => {
    const sent = service()
    for (const id of ['ok-201', 'gone-404', 'gone-410', 'busy-500', 'down']) await subscribe(id)
    const response = await call('send', 'POST', { title: '오늘 날씨', body: '맑음', sender: '정보본부', ttl: 60 })
    const text = await response.text()
    expect([response.status, JSON.parse(text)]).toEqual([200, { configured: true, ok: true, sent: 1, failed: 2, removed: 2, total: 5, from: '정보본부' }])
    for (const secret of ['fcm', keys.p256dh, keys.auth, vapid.VAPID_PRIVATE_KEY!, SECRET]) expect(text).not.toContain(secret)
    expect(saved().map((d) => d.endpoint)).toEqual(['ok-201', 'busy-500', 'down'].map(endpoint))
    const [url, { method, headers, body }] = sent.mock.calls.find(([to]) => to === endpoint('ok-201'))! // 동시에 보내므로 순서는 정해져 있지 않다.
    expect([url, method, headers]).toEqual([endpoint('ok-201'), 'POST', { TTL: '60', Urgency: 'normal', 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', Authorization: expect.stringMatching(/^vapid t=[\w-]+\.[\w-]+\.[\w-]{86}, k=/) }])
    expect(String((headers as Record<string, string>).Authorization).endsWith(`k=${vapid.VAPID_PUBLIC_KEY}`)).toBe(true)
    expect([...(body as Uint8Array).slice(16, 21)]).toEqual([0, 0, 16, 0, 65])
    expect(new TextDecoder().decode(body as Uint8Array)).not.toContain('날씨')
  })

  it('기기가 없으면 0대에 보낸 것이다', async () => {
    expect(await answer(call('send', 'POST', { body: '안녕' }))).toEqual([200, { configured: true, ok: true, sent: 0, failed: 0, removed: 0, total: 0, from: '범용 비서실' }])
  })

  /** 암호화하기 전의 내용을 본다. JSON.stringify에 넘어온 알림 하나를 골라낸다. */
  async function payloadOf(body: object) {
    service()
    await subscribe('a')
    const spy = vi.spyOn(JSON, 'stringify')
    const response = await call('send', 'POST', body)
    const payload = spy.mock.calls.map(([value]) => value).find((v) => v && typeof v === 'object' && 'tag' in v && 'url' in v && v !== body)
    spy.mockRestore()
    return { payload, ttl: (vi.mocked(fetch).mock.lastCall![1]!.headers as Record<string, string>).TTL, from: (await response.json()).from }
  }

  it.each<[string, object, string, string]>([
    ['단독 부서', { title: '오늘 날씨', sender: '정보본부' }, '정보본부', '[정보본부] 오늘 날씨'],
    ['대괄호까지 적은 부서', { title: '오늘 날씨', sender: '[정보본부]' }, '정보본부', '[정보본부] 오늘 날씨'],
    ['협업자 한 곳', { title: '오늘 날씨', collaborators: ['정보본부'] }, '정보본부', '[정보본부] 오늘 날씨'],
    ['협업', { title: '주간 보고', sender: '정보본부', collaborators: ['정보본부', '개발본부'] }, '총괄 비서실 · 협업', '[총괄 비서실 · 협업: 정보본부 × 개발본부] 주간 보고'],
    ['아무것도 없음', { title: '알림' }, '범용 비서실', '[범용 비서실] 알림'],
    ['제목 없음', { sender: '보안실' }, '보안실', '[보안실] 범용 비서실'],
    ['이미 이름을 붙인 제목', { title: '[법무실] 확인', sender: '정보본부' }, '정보본부', '[법무실] 확인'],
    ['틀린 협업자', { title: '알림', collaborators: ['', 1, null] }, '범용 비서실', '[범용 비서실] 알림'],
  ])('발신자: %s', async (_, body, from, title) => {
    const result = await payloadOf({ ...body, body: '본문' })
    expect([result.from, result.payload]).toEqual([from, { title, body: '본문', url: '/', tag: '' }])
  })

  it('길이를 자르고, ttl은 0초부터 7일 안으로 맞추며 기본은 하루다', async () => {
    const { payload, ttl } = await payloadOf({ title: '가'.repeat(200), body: '나'.repeat(500), tag: '다'.repeat(100), url: '/#/security', ttl: 9_999_999 })
    expect([payload.title.length, payload.body.length <= 300, payload.tag.length, payload.url, ttl]).toEqual([80 + '[범용 비서실] '.length, true, 64, '/#/security', '604800'])
    for (const [ttl, wanted] of [[undefined, '86400'], [-5, '0'], [0, '0'], ['60', '86400']]) expect((await payloadOf({ body: 'x', ttl })).ttl).toBe(wanted)
  })

  it('본문이 없거나, 사이트 밖의 주소거나, 토큰이 들어 있으면 보내지 않는다', async () => {
    const sent = service()
    await subscribe('a')
    for (const body of [undefined, '', ' \n ', 1]) expect(await answer(call('send', 'POST', { title: 't', body }))).toEqual([400, { error: 'missing_field' }])
    for (const url of ['https://evil.example', '//evil.example', '/\\evil.example', 'x', '', 1, null]) expect(await answer(call('send', 'POST', { body: 'x', url }))).toEqual([400, { error: 'invalid_url' }])
    expect(await answer(call('send', 'POST', { body: `x ${SECRET}` }))).toEqual([400, { error: 'secret_in_body' }])
    expect(await answer(call('send', 'POST', '{'))).toEqual([400, { error: 'invalid_json' }])
    expect(sent).not.toHaveBeenCalled()
  })
})
