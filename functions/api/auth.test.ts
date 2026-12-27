// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { version } from '../../package.json'
import { fakeD1 } from '../../src/test-d1'
import { onRequest as agent } from './agent/[[route]]'
import { onRequest } from './auth/[[route]]'
import { onRequest as hq, remaining, sessionCookie, signSession, verifySession, type Env } from './hq'
import { onRequest as live } from './live'

const TOKEN = 'test-token'
const T = Date.parse('2027-01-04T00:00:00Z')
const DAY = 86_400_000
const COOKIE = /^hq_session=(v1\.\d{10}\.[0-9a-f]{32}\.[\w-]{43}); HttpOnly; Secure; SameSite=Strict; Path=\/; Max-Age=2592000$/

let ip = 0
let store: Map<string, string>
let env: Env
type Handler = (context: { request: Request; env: Env & { HQ_DB?: unknown }; waitUntil: () => void }) => Response | Promise<Response>
/** 사람마다 다른 IP로 부른다. 한도를 볼 때만 같은 IP를 준다. */
const call = (path: string, { method = 'GET', body, headers = {}, from = `198.51.100.${++ip}`, handler = onRequest as Handler }: { method?: string; body?: BodyInit; headers?: Record<string, string>; from?: string; handler?: unknown } = {}) =>
  (handler as Handler)({ request: new Request(`https://hq.example${path}`, { method, body, headers: { 'CF-Connecting-IP': from, ...headers } }), env, waitUntil: () => {} })
const login = (token: unknown = TOKEN, from?: string) => call('/api/auth/login', { method: 'POST', body: JSON.stringify({ token }), headers: { 'Content-Type': 'application/json' }, from })
const session = (headers?: Record<string, string>, from?: string) => call('/api/auth/session', { headers, from })
/** 로그인해서 받은 쿠키 한 줄 */
const cookie = async () => (await login()).headers.get('Set-Cookie')!.split(';')[0]

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: T })
  store = new Map()
  env = { CEO_TOKEN: TOKEN, HQ_KV: { get: vi.fn(async (key: string) => store.get(key) ?? null), put: vi.fn(async (key: string, value: string) => void store.set(key, value)) } }
})

describe('세션 서명', () => {
  it('서명한 값은 30일 동안만 맞는다', async () => {
    const { value, expires } = await signSession(TOKEN, T)
    expect(expires).toBe(T / 1000 + 30 * 86_400)
    expect(await verifySession(TOKEN, value, T)).toBe(expires)
    expect(await verifySession(TOKEN, value, expires * 1000 - 1)).toBe(expires)
    expect(await verifySession(TOKEN, value, expires * 1000)).toBeNull()
    expect((await signSession(TOKEN, T)).value).not.toBe(value) // 같은 때에 로그인해도 값이 다르다.
  })

  it('한 글자라도 바꾸거나, 다른 토큰으로 서명했거나, 형식이 다르면 받지 않는다', async () => {
    const { value } = await signSession(TOKEN, T)
    const [v, expires, nonce, sig] = value.split('.')
    const swap = (s: string) => (s[0] === 'a' ? 'b' : 'a') + s.slice(1)
    const wrong = {
      '늘린 만료': [v, Number(expires) + 1, nonce, sig], '바꾼 무작위 값': [v, expires, swap(nonce), sig], '바꾼 서명': [v, expires, nonce, swap(sig)],
      '다른 버전': ['v2', expires, nonce, sig], '빠진 칸': [v, expires, sig], '남는 칸': [v, expires, nonce, sig, 'x'], '짧은 서명': [v, expires, nonce, sig.slice(1)],
      '긴 서명': [v, expires, nonce, `${sig}A`], '긴 값': [v, expires, nonce.repeat(500), sig], '없는 글자': [v, expires, nonce, `=${sig.slice(1)}`],
    }
    for (const [name, parts] of Object.entries(wrong)) expect(await verifySession(TOKEN, parts.join('.'), T), name).toBeNull()
    for (const empty of ['', undefined]) expect(await verifySession(TOKEN, empty, T)).toBeNull()
    expect(await verifySession('other-token', value, T)).toBeNull()
    expect(await verifySession('', (await signSession('', T)).value, T)).toBeNull()
  })

  it('서명의 남는 두 비트를 바꾼 다른 글도 받지 않는다', async () => {
    const { value } = await signSession(TOKEN, T)
    const twin = value.slice(0, -1) + String.fromCharCode(value.charCodeAt(value.length - 1) + 1) // base64url에서 한 칸 옆의 글자
    expect(await verifySession(TOKEN, twin, T)).toBeNull()
  })

  it('쿠키는 이름이 꼭 같은 것만 읽고, 여럿이면 첫 값이다', () => {
    const read = (Cookie?: string) => sessionCookie(new Request('https://hq.example', { headers: { ...(Cookie !== undefined && { Cookie }) } }))
    expect(read('a=1; hq_session=first; hq_session=second')).toBe('first')
    expect(read('xhq_session=1; hq_session2=2;hq_session=v1.a=b')).toBe('v1.a=b')
    expect([read(), read(''), read('hq_session'), read('hq_session=')]).toEqual([undefined, undefined, undefined, ''])
  })

  it('남은 날은 올림이다', () => {
    const left = (ms: number) => remaining(T / 1000, T - ms).daysLeft
    expect([30 * DAY, 30 * DAY - 1, 29 * DAY, 1, 0].map(left)).toEqual([30, 30, 29, 1, 0])
  })
})

describe('POST /api/auth/login', () => {
  it('토큰이 맞으면 30일 쿠키를 주고, 토큰 원문은 어디에도 없으며, 저장소를 쓰지 않는다', async () => {
    const response = await login()
    expect(response.status).toBe(200)
    expect(response.headers.get('Set-Cookie')).toMatch(COOKIE)
    expect(response.headers.get('Cache-Control')).toBe('no-store')
    const text = await response.text()
    expect(JSON.parse(text)).toEqual({ ok: true, authenticated: true, expiresAt: '2027-02-03T00:00:00.000Z', daysLeft: 30, version })
    expect(text + JSON.stringify([...response.headers])).not.toContain(TOKEN)
    expect(env.HQ_KV!.get).not.toHaveBeenCalled()
    expect(env.HQ_KV!.put).not.toHaveBeenCalled()
  })

  it('틀리거나 비었거나 글이 아니거나, 서버에 토큰이 없으면 모두 같은 401이다', async () => {
    const answers = [await login('wrong'), await login(''), await login(null), await login(7), await login([TOKEN]), await login(`${TOKEN} `)]
    for (const CEO_TOKEN of [undefined, '']) {
      env.CEO_TOKEN = CEO_TOKEN
      answers.push(await login(), await login(''))
    }
    for (const response of answers) {
      expect([response.status, await response.json(), response.headers.get('Set-Cookie')]).toEqual([401, { error: 'unauthorized' }, null])
    }
  })

  it('JSON이 아니면 400, 4KB를 넘으면 413이다', async () => {
    const post = async (body: string, type = 'application/json') => {
      const response = await call('/api/auth/login', { method: 'POST', body, headers: { 'Content-Type': type } })
      return [response.status, await response.json()]
    }
    const good = JSON.stringify({ token: TOKEN })
    for (const type of ['text/plain', 'application/x-www-form-urlencoded', 'application/jsonx']) expect(await post(good, type), type).toEqual([400, { error: 'invalid_json' }])
    for (const body of ['', '{', '[]', 'null', '"글"']) expect(await post(body), body).toEqual([400, { error: 'invalid_json' }])
    expect((await post(good, 'application/json; charset=utf-8'))[0]).toBe(200)
    expect(await post(JSON.stringify({ token: 'x'.repeat(4096) }))).toEqual([413, { error: 'body_too_large' }])
  })

  it('한 IP에서 10분에 열 번까지만 받고, 다른 IP와 다른 주소의 한도는 따로 센다', async () => {
    const from = '192.0.2.1'
    for (let i = 0; i < 10; i++) expect((await login('wrong', from)).status).toBe(401)
    vi.setSystemTime(T + 4 * 60_000)
    const blocked = await login(TOKEN, from) // 맞는 토큰이어도 막는다.
    expect([blocked.status, await blocked.json(), blocked.headers.get('Retry-After'), blocked.headers.get('Set-Cookie')]).toEqual([429, { error: 'rate_limited' }, '360', null])
    expect((await login(TOKEN, '192.0.2.2')).status).toBe(200)
    expect((await session(undefined, from)).status).toBe(200)
    expect((await call('/api/state', { handler: hq, from, headers: { Authorization: `Bearer ${TOKEN}` } })).status).toBe(200)
    vi.setSystemTime(T + 10 * 60_000)
    expect((await login(TOKEN, from)).status).toBe(200)
  })

  it('다른 사이트에서 부르면 403, 다른 메서드와 주소는 405와 404다', async () => {
    const from = (Origin: string) => call('/api/auth/login', { method: 'POST', body: JSON.stringify({ token: TOKEN }), headers: { 'Content-Type': 'application/json', Origin } })
    const refused = await from('https://evil.example')
    expect([refused.status, refused.headers.get('Set-Cookie')]).toEqual([403, null])
    expect((await from('https://hq.example')).status).toBe(200)
    expect((await call('/api/auth/logout', { method: 'POST', headers: { Origin: 'https://evil.example' } })).status).toBe(403)
    expect((await call('/api/auth/login')).status).toBe(405)
    expect((await call('/api/auth/other')).status).toBe(404)
  })
})

describe('GET /api/auth/session과 로그아웃', () => {
  it('쿠키가 맞으면 만료 시각과 남은 날을, Bearer가 맞으면 방법만 알린다', async () => {
    const Cookie = await cookie()
    vi.setSystemTime(T + 2 * DAY + 1)
    const response = await session({ Cookie })
    expect([response.status, response.headers.get('Cache-Control')]).toEqual([200, 'no-store'])
    expect(await response.json()).toEqual({ authenticated: true, method: 'cookie', expiresAt: '2027-02-03T00:00:00.000Z', daysLeft: 28, version })
    expect(await (await session({ Authorization: `Bearer ${TOKEN}` })).json()).toEqual({ authenticated: true, method: 'bearer', version })
  })

  it('없거나, 만료됐거나, 변조됐거나, 서버의 토큰이 바뀌거나 없으면 200으로 아니라고 답한다', async () => {
    const Cookie = await cookie()
    const denied = async (headers?: Record<string, string>) => {
      const response = await session(headers)
      expect([response.status, await response.json()]).toEqual([200, { authenticated: false, version }])
    }
    await denied()
    await denied({ Cookie: `${Cookie}x` })
    await denied({ Cookie: Cookie.replace('v1.', 'v1.9') })
    await denied({ Authorization: 'Bearer wrong' })
    vi.setSystemTime(T + 30 * DAY)
    await denied({ Cookie })
    vi.setSystemTime(T)
    for (const CEO_TOKEN of ['changed', '', undefined]) {
      env.CEO_TOKEN = CEO_TOKEN
      await denied({ Cookie })
    }
  })

  it('화면이 여는 만큼 불러도 막지 않지만, Bearer로 맞혀 보는 것은 분당 서른 번까지다', async () => {
    const from = '192.0.2.9'
    for (let i = 0; i < 40; i++) expect((await session(undefined, from)).status).toBe(200)
    for (let i = 0; i < 30; i++) expect((await session({ Authorization: 'Bearer wrong' }, from)).status).toBe(200)
    expect((await session({ Authorization: `Bearer ${TOKEN}` }, from)).status).toBe(429)
  })

  it('로그아웃은 누가 불러도 쿠키를 지운다', async () => {
    const response = await call('/api/auth/logout', { method: 'POST' })
    expect([response.status, await response.json()]).toEqual([200, { ok: true, authenticated: false }])
    expect(response.headers.get('Set-Cookie')).toBe('hq_session=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0')
    expect(await (await session({ Cookie: 'hq_session=' })).json()).toMatchObject({ authenticated: false })
  })
})

describe('로그인 쿠키로 부르는 보호된 주소', () => {
  const paths: [string, string, object | undefined, unknown][] = [
    ['GET', '/api/state', undefined, hq],
    ['GET', '/api/commands?limit=100', undefined, hq],
    ['POST', '/api/command', { action: 'instruct', text: '보고서 다듬어 줘' }, hq],
    ['POST', '/api/live', { since: 0, changes: [] }, live],
    ['POST', '/api/agent/auto-triage', { force: true }, agent],
  ]
  it.each(paths)('%s %s는 쿠키나 Bearer 하나만 맞으면 받고, 둘 다 틀리면 401이다', async (method, path, body, handler) => {
    env = { ...env, HQ_DB: fakeD1().db } as Env
    const status = async (headers: Record<string, string>) => (await call(path, { method, handler, headers, body: body && JSON.stringify(body) })).status
    const Cookie = await cookie()
    expect(await status({ Cookie })).toBe(200)
    expect(await status({ Authorization: `Bearer ${TOKEN}` })).toBe(200)
    expect(await status({ Cookie, Authorization: 'Bearer wrong' })).toBe(200)
    expect(await status({ Cookie: Cookie.replace(/\.(.)([^.]*)$/, (_, first, rest) => `.${first === 'a' ? 'b' : 'a'}${rest}`) })).toBe(401) // 서명의 첫 글자만 바꾼 것
    expect(await status({ Cookie: 'hq_session=' })).toBe(401)
    expect(await status({ Cookie: `hq_session=${TOKEN}` })).toBe(401)
    expect(await status({})).toBe(401)
    vi.setSystemTime(T + 30 * DAY)
    expect(await status({ Cookie })).toBe(401)
    vi.setSystemTime(T)
    env.CEO_TOKEN = '' // 서버에 토큰이 없으면 예전 쿠키도 통과하지 못한다.
    expect(await status({ Cookie })).toBe(401)
  })

  it('쿠키로 부를 때도 본문에 CEO 토큰이 섞이면 저장하지 않는다', async () => {
    const response = await call('/api/command', { method: 'POST', handler: hq, headers: { Cookie: await cookie() }, body: JSON.stringify({ action: 'instruct', text: `메모 ${TOKEN}` }) })
    expect([response.status, await response.json()]).toEqual([400, { error: 'secret_in_body' }])
    expect(store.size).toBe(0)
  })

  it('AI 연결 코드를 쓰는 주소는 로그인 쿠키로 열리지 않는다', async () => {
    env = { ...env, HQ_DB: fakeD1().db } as Env
    expect((await call('/api/agent/work', { handler: agent, headers: { Cookie: await cookie() } })).status).toBe(401)
  })

  it('다른 사이트에서 온 요청은 쿠키가 있어도 403이다', async () => {
    const headers = { Cookie: await cookie(), Origin: 'https://evil.example' }
    expect((await call('/api/command', { method: 'POST', handler: hq, headers, body: '{}' })).status).toBe(403)
  })
})
