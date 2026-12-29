// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeD1 } from '../src/test-d1'
import { signSession, type Env } from './api/hq'
import { onRequest as hq } from './api/hq'
import { onRequest as mcp } from './mcp'
import {
  AUTHORIZE_RATE,
  CLIENT_TTL,
  CODE_TTL,
  MAX_CLIENTS,
  OAUTH_SCOPE,
  REGISTER_RATE,
  TOKEN_RATE,
  TOKEN_TTL,
  onRequest as oauth,
  redirectAllowed,
  s256,
  verifyAccessToken,
} from './oauth/[[route]]'
import { onRequest as authorizationServer } from './.well-known/oauth-authorization-server'
import { onRequest as protectedResource } from './.well-known/oauth-protected-resource'
import { onRequest as protectedResourceMcp } from './.well-known/oauth-protected-resource/mcp'

const ORIGIN = 'https://hq.example'
const TOKEN = 'test-only-ceo-value'
const CLIENT_NAME = 'ChatGPT'
const REDIRECT = 'https://chatgpt.com/connector_platform_oauth_redirect'
const VERIFIER = 'v'.repeat(40) + 'abcdefghijklmnopqrst' // 60자(43~128)
/** 사용자 정보가 붙은 주소(메일 모양이 규칙에 걸리지 않게 조각으로 만든다). */
const USERINFO_URI = `https://user:${'pw'}${String.fromCharCode(64)}example.com/cb`
const STATE = 'st-1234'
const at = '2026-12-27T03:00:00.000Z'

let store: Map<string, string>
let ttls: Map<string, number>
let kv: NonNullable<Env['HQ_KV']>
let env: Env
let ip = 0

beforeEach(() => {
  store = new Map()
  ttls = new Map()
  kv = {
    get: async (key) => store.get(key) ?? null,
    put: async (key, value, options) => {
      store.set(key, value)
      if (options?.expirationTtl) ttls.set(key, options.expirationTtl)
    },
    delete: async (key) => void store.delete(key),
  }
  env = { CEO_TOKEN: TOKEN, HQ_KV: kv }
  ip++
})
afterEach(() => vi.restoreAllMocks())

const nextIp = () => `203.0.113.${++ip}`
const call = (path: string, init: RequestInit = {}) =>
  oauth({
    request: new Request(`${ORIGIN}${path}`, { ...init, headers: { 'CF-Connecting-IP': nextIp(), ...(init.headers as Record<string, string>) } }),
    env,
  })
const jsonHeaders = { 'Content-Type': 'application/json' }
const formHeaders = { 'Content-Type': 'application/x-www-form-urlencoded' }
const register = (body: unknown = { client_name: CLIENT_NAME, redirect_uris: [REDIRECT] }, headers: Record<string, string> = {}) =>
  call('/oauth/register', { method: 'POST', headers: { ...jsonHeaders, ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) })
const registerClient = async (body: unknown = { client_name: CLIENT_NAME, redirect_uris: [REDIRECT] }) => (await (await register(body)).json()) as { client_id: string; client_secret?: string; scope: string }

const CHALLENGE = await s256(VERIFIER)
const query = (clientId: string, extra: Record<string, string> = {}) =>
  new URLSearchParams({ response_type: 'code', client_id: clientId, redirect_uri: REDIRECT, code_challenge: CHALLENGE, code_challenge_method: 'S256', state: STATE, ...extra }).toString()
const authorizeGet = (clientId: string, extra: Record<string, string> = {}, headers: Record<string, string> = {}) => call(`/oauth/authorize?${query(clientId, extra)}`, { headers })
const consentOf = async (res: Response) => /name="consent" value="([^"]+)"/.exec(await res.text())?.[1] ?? ''
const authorizePost = (consent: string, form: Record<string, string> = {}, headers: Record<string, string> = {}) =>
  call('/oauth/authorize', { method: 'POST', headers: { ...formHeaders, ...headers }, body: new URLSearchParams({ consent, decision: 'approve', ...form }).toString() })
const cookieOf = async () => `hq_session=${(await signSession(TOKEN, Date.now())).value}`
const tokenPost = (form: Record<string, string>, headers: Record<string, string> = {}) =>
  call('/oauth/token', { method: 'POST', headers: { ...formHeaders, ...headers }, body: new URLSearchParams(form).toString() })
const locationOf = (res: Response) => new URL(res.headers.get('location') ?? '', ORIGIN)
const codeOf = (res: Response) => locationOf(res).searchParams.get('code') ?? ''

/** 등록 → 승인(GET → POST, 세션 쿠키) → 코드까지 한 번에. */
async function approve(clientId: string, extra: Record<string, string> = {}, form: Record<string, string> = {}) {
  const page = await authorizeGet(clientId, extra, { Cookie: await cookieOf() })
  expect(page.status).toBe(200)
  const consent = await consentOf(page)
  const res = await authorizePost(consent, form, { Cookie: await cookieOf() })
  return { consent, res, code: codeOf(res) }
}

/** 등록 → 승인 → 토큰 교환까지 마친 액세스 토큰. */
async function accessToken(clientId: string, extra: Record<string, string> = {}, form: Record<string, string> = {}) {
  const redirect = extra.redirect_uri ?? REDIRECT
  const { code } = await approve(clientId, extra, form)
  const res = await tokenPost({ grant_type: 'authorization_code', code, redirect_uri: redirect, client_id: clientId, code_verifier: VERIFIER, ...form })
  expect(res.status).toBe(200)
  return ((await res.json()) as { access_token: string }).access_token
}

const mcpCall = (body: unknown, token: string | null) =>
  mcp({
    request: new Request(`${ORIGIN}/mcp`, {
      method: 'POST',
      headers: { 'CF-Connecting-IP': nextIp(), ...(token !== null && { Authorization: `Bearer ${token}` }), 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
    env,
  })

describe('메타데이터 (/.well-known)', () => {
  it('보호 자원 메타데이터 두 주소는 GET 200으로 /mcp와 인증 서버를 알려 주고, 다른 메서드는 405다', async () => {
    for (const handler of [protectedResource, protectedResourceMcp]) {
      const res = await handler({ request: new Request(`${ORIGIN}/.well-known/oauth-protected-resource`, { headers: { 'CF-Connecting-IP': nextIp() } }) })
      expect(res.status).toBe(200)
      expect(res.headers.get('content-type')).toContain('application/json')
      const body = await res.json()
      expect(body).toEqual({
        resource: `${ORIGIN}/mcp`,
        authorization_servers: [ORIGIN],
        bearer_methods_supported: ['header'],
        scopes_supported: ['hq.read', 'hq.report'],
        resource_name: '범용 비서실 MCP',
      })
      expect(JSON.stringify(body)).not.toContain(TOKEN)
      const post = await handler({ request: new Request(`${ORIGIN}/.well-known/oauth-protected-resource`, { method: 'POST' }) })
      expect([post.status, post.headers.get('allow')]).toEqual([405, 'GET'])
    }
  })

  it('인증 서버 메타데이터는 승인·토큰·등록 주소와 지원 방식(S256 · authorization_code · none/client_secret_post)을 적는다', async () => {
    const res = await authorizationServer({ request: new Request(`${ORIGIN}/.well-known/oauth-authorization-server`) })
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body).toMatchObject({
      issuer: ORIGIN,
      authorization_endpoint: `${ORIGIN}/oauth/authorize`,
      token_endpoint: `${ORIGIN}/oauth/token`,
      registration_endpoint: `${ORIGIN}/oauth/register`,
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none', 'client_secret_post'],
      scopes_supported: ['hq.read', 'hq.report'],
    })
    expect((await authorizationServer({ request: new Request(`${ORIGIN}/.well-known/oauth-authorization-server`, { method: 'POST' }) })).status).toBe(405)
  })
})

describe('동적 클라이언트 등록 (POST /oauth/register)', () => {
  it('공개 클라이언트(none)를 201로 등록하고, KV에는 해시 없이 등록 정보만 TTL 30일로 둔다. 비밀값은 내주지 않는다', async () => {
    const res = await register({ client_name: CLIENT_NAME, redirect_uris: [REDIRECT], grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none' })
    expect(res.status).toBe(201)
    const body = await res.json()
    expect(body.client_id).toMatch(/^hq_[A-Za-z0-9_-]{16,64}$/)
    expect(body).toMatchObject({
      client_name: CLIENT_NAME,
      redirect_uris: [REDIRECT],
      grant_types: ['authorization_code'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
      scope: OAUTH_SCOPE,
    })
    expect(body.client_secret).toBeUndefined()
    expect(body.client_secret_expires_at).toBeUndefined()
    expect(typeof body.client_id_issued_at).toBe('number')

    const key = `oauth:client:${body.client_id}`
    expect(store.has(key)).toBe(true)
    expect(ttls.get(key)).toBe(CLIENT_TTL)
    const stored = JSON.parse(store.get(key)!)
    expect(stored).toMatchObject({ client_id: body.client_id, client_name: CLIENT_NAME, redirect_uris: [REDIRECT], token_endpoint_auth_method: 'none', scope: OAUTH_SCOPE })
    expect(stored.client_secret_hash).toBeUndefined()
    expect(JSON.parse(store.get('oauth:clients')!)).toEqual([{ id: body.client_id, exp: stored.expires_at }])
    expect(JSON.stringify([...store])).not.toContain(TOKEN)
  })

  it('client_secret_post를 고르면 비밀값을 한 번 내주고 KV에는 SHA-256 해시만 저장한다', async () => {
    const res = await register({ client_name: 'Local Tool', redirect_uris: ['http://localhost:3000/callback'], token_endpoint_auth_method: 'client_secret_post' })
    expect(res.status).toBe(201)
    const body = await res.json()
    expect(body.client_secret).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(body.client_secret_expires_at).toBe(0)
    const stored = JSON.parse(store.get(`oauth:client:${body.client_id}`)!)
    expect(stored.client_secret_hash).toMatch(/^[0-9a-f]{64}$/)
    expect(stored.client_secret_hash).not.toBe(body.client_secret)
    expect(store.get(`oauth:client:${body.client_id}`)).not.toContain(body.client_secret)
  })

  it('돌아갈 주소는 https만, http는 localhost·127.0.0.1만 받고 javascript:·data:·바깥 http·조각(#)은 거절한다', async () => {
    for (const ok of ['https://chatgpt.com/connector_platform_oauth_redirect', 'http://localhost:3000/cb', 'http://127.0.0.1:6274/cb', 'https://example.com/a/b?x=1']) expect([ok, redirectAllowed(ok)]).toEqual([ok, true])
    for (const bad of ['http://example.com/cb', 'javascript:alert(1)', 'data:text/html,x', 'https://example.com/cb#frag', USERINFO_URI, 'ftp://example.com/cb', '//evil.example/cb', '', 'https://', 'https://example.com/a b']) expect([bad, redirectAllowed(bad)]).toEqual([bad, false])
    for (const uri of ['http://example.com/cb', 'javascript:alert(1)', 'https://example.com/cb#frag', USERINFO_URI]) {
      const res = await register({ client_name: 'X', redirect_uris: [uri] })
      expect([uri, res.status, (await res.json()).error]).toEqual([uri, 400, 'invalid_redirect_uri'])
    }
    const loose = await register({ client_name: 'X', redirect_uris: ['https://a.example/cb', 'https://b.example/cb', 'https://c.example/cb', 'https://d.example/cb', 'https://e.example/cb', 'https://f.example/cb'] })
    expect([loose.status, (await loose.json()).error]).toEqual([400, 'invalid_client_metadata'])
    for (const uris of [[], 'https://a.example/cb', [1], ['https://a.example/cb', 'https://a.example/cb']]) expect((await register({ redirect_uris: uris })).status, JSON.stringify(uris)).toBe(400)
  })

  it('Content-Type·client_name·auth method·grant_types·response_types·scope가 틀리면 400 invalid_client_metadata다', async () => {
    expect((await register({ redirect_uris: [REDIRECT] }, { 'Content-Type': 'text/plain' })).status).toBe(400)
    for (const body of [
      { redirect_uris: [REDIRECT], client_name: 7 },
      { redirect_uris: [REDIRECT], token_endpoint_auth_method: 'client_secret_basic' },
      { redirect_uris: [REDIRECT], grant_types: ['refresh_token'] },
      { redirect_uris: [REDIRECT], response_types: ['token'] },
      { redirect_uris: [REDIRECT], scope: 'admin.delete' },
      { redirect_uris: [REDIRECT], scope: 5 },
    ]) {
      const res = await register(body)
      expect([res.status, (await res.json()).error], JSON.stringify(body)).toEqual([400, 'invalid_client_metadata'])
    }
    const long = await register({ redirect_uris: [REDIRECT], client_name: 'n'.repeat(300) })
    expect((await long.json()).client_name).toHaveLength(80)
    const noName = await register({ redirect_uris: [REDIRECT] })
    expect((await noName.json()).client_name).toBe('MCP 클라이언트')
    const readOnly = await register({ redirect_uris: [REDIRECT], scope: 'hq.read' })
    expect((await readOnly.json()).scope).toBe('hq.read')
  })

  it('분당 10번을 넘으면 429, KV가 없으면 503, 등록된 클라이언트가 200개면 503이다', async () => {
    const ip = nextIp()
    const same = () => oauth({ request: new Request(`${ORIGIN}/oauth/register`, { method: 'POST', headers: { 'CF-Connecting-IP': ip, ...jsonHeaders }, body: JSON.stringify({ redirect_uris: [REDIRECT] }) }), env })
    for (let i = 0; i < REGISTER_RATE.limit; i++) expect((await same()).status).toBe(201)
    const over = await same()
    expect(over.status).toBe(429)
    expect(over.headers.get('retry-after')).toMatch(/^\d+$/)

    env = { CEO_TOKEN: TOKEN }
    expect([(await register()).status, (await (await register()).json()).error]).toEqual([503, 'not_configured'])

    env = { CEO_TOKEN: TOKEN, HQ_KV: kv }
    const full = Array.from({ length: MAX_CLIENTS }, (_, i) => ({ id: `hq_${String(i).padStart(18, '0')}`, exp: Date.now() + 60_000 }))
    store.set('oauth:clients', JSON.stringify(full))
    expect([(await register()).status, (await (await register()).json()).error]).toEqual([503, 'temporarily_unavailable'])
    // 만료된 항목은 버리고 다시 받는다.
    store.set('oauth:clients', JSON.stringify([...full.slice(0, 199), { id: 'hq_old', exp: Date.now() - 1 }]))
    expect((await register()).status).toBe(201)
  })
})

describe('승인 화면 (GET /oauth/authorize)', () => {
  it('모르는 앱이나 등록되지 않은 돌아갈 주소는 리다이렉트 없이 400 안내 화면이다', async () => {
    const client = await registerClient()
    const cases: [string, Response][] = [
      ['no client_id', await call('/oauth/authorize?response_type=code', {})],
      ['unknown client', await authorizeGet('hq_000000000000000000000')],
      ['redirect not registered', await authorizeGet(client.client_id, { redirect_uri: 'https://evil.example/cb' })],
      ['redirect with suffix', await authorizeGet(client.client_id, { redirect_uri: `${REDIRECT}/more` })],
    ]
    for (const [name, res] of cases) {
      expect([name, res.status, res.headers.get('location')], name).toEqual([name, 400, null])
      expect(res.headers.get('content-type')).toContain('text/html')
      expect(res.headers.get('x-frame-options')).toBe('DENY')
      expect(res.headers.get('referrer-policy')).toBe('same-origin')
    }
  })

  it('돌아갈 주소가 맞으면 PKCE S256이 빠졌거나 틀린 요청을 error와 state를 붙여 돌려보낸다', async () => {
    const client = await registerClient()
    for (const [extra, error] of [
      [{ response_type: 'token' }, 'unsupported_response_type'],
      [{ code_challenge_method: 'plain' }, 'invalid_request'],
      [{ code_challenge_method: '' }, 'invalid_request'],
      [{ code_challenge: 'short' }, 'invalid_request'],
      [{ code_challenge: 'a'.repeat(44) }, 'invalid_request'],
      [{ state: 's'.repeat(1025) }, 'invalid_request'],
    ] as [Record<string, string>, string][]) {
      const res = await authorizeGet(client.client_id, extra)
      expect([JSON.stringify(extra), res.status]).toEqual([JSON.stringify(extra), 302])
      const loc = locationOf(res)
      expect(loc.origin + loc.pathname).toBe(REDIRECT)
      expect(loc.searchParams.get('error')).toBe(error)
      expect(loc.searchParams.get('state')).toBe(extra.state ?? STATE)
    }
    // scope는 등록된 범위를 넘을 수 없다.
    const readOnly = await registerClient({ redirect_uris: [REDIRECT], scope: 'hq.read' })
    const denied = await authorizeGet(readOnly.client_id, { scope: 'hq.report' })
    expect([denied.status, locationOf(denied).searchParams.get('error')]).toEqual([302, 'invalid_scope'])
    const narrowed = await authorizeGet(readOnly.client_id, { scope: 'hq.report hq.read' })
    expect(narrowed.status).toBe(200)
  })

  it('로그인 전에는 대표 토큰 입력칸과 앱 이름·호스트·요청 범위·권한 없음 안내를 보여 주고, HTML은 모두 이스케이프한다', async () => {
    const res0 = await register({ client_name: '<script>alert("x")</script> & "앱"', redirect_uris: [REDIRECT] })
    const client = await res0.json()
    const res = await call(`/oauth/authorize?${query(client.client_id, { state: '"><img src=x>' })}`, {})
    expect(res.status).toBe(200)
    const csp = res.headers.get('content-security-policy') ?? ''
    expect(csp).toContain("form-action 'self'")
    // 승인 뒤 303 리다이렉트도 form-action 검사를 받으므로 등록된 돌아갈 주소의 origin이 허용 목록에 있어야 한다.
    expect(csp).toContain(new URL(REDIRECT).origin)
    expect(csp).not.toContain('*')
    expect(csp).not.toMatch(/form-action[^;]*https:\/\/(?!chatgpt\.com)/)
    expect(res.headers.get('cache-control')).toBe('no-store')
    const html = await res.text()
    expect(html).not.toContain('<script>')
    expect(html).not.toContain('<img')
    expect(html).toContain('&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &quot;앱&quot;')
    expect(html).toContain('chatgpt.com')
    expect(html).toContain(REDIRECT.replaceAll('&', '&amp;'))
    expect(html).toContain('지시 목록·상태 요약 읽기')
    expect(html).toContain('지시에 진행·완료·보류 보고와 인수인계 메모 기록')
    expect(html).toContain('결제·전화·외부 발송·삭제 권한은 없습니다.')
    expect(html).toContain('OAuth 2.1 + PKCE')
    expect(html).toContain('type="password" name="token"')
    expect(html).toContain('name="consent"')
    expect(html).not.toContain(TOKEN)
    // 같은 사이트 양식 POST의 Origin을 살리려고 Referrer-Policy는 same-origin이어야 한다(no-referrer면 브라우저가 Origin: null을 보낸다).
    expect(res.headers.get('referrer-policy')).toBe('same-origin')
    // ul은 p 안에 둘 수 없다. 허용 목록은 div.allowed 안에 li로만, '-' 접두사 없이 넣는다.
    expect(html).toContain('<div class="allowed">')
    expect(html).not.toContain('<p class="allowed">')
    expect(html).toMatch(/<li>지시 목록·상태 요약 읽기<\/li>/)
    expect(html).not.toMatch(/<li>- /)
    // 로그인 세션 쿠키가 있으면 토큰 입력칸 없이 승인 버튼만 보여 준다.
    const signed = await authorizeGet(client.client_id, {}, { Cookie: await cookieOf() })
    const signedHtml = await signed.text()
    expect(signedHtml).toContain('대표님 로그인 세션으로 인증되었습니다.')
    expect(signedHtml).not.toContain('type="password"')
    // 로그인 쿠키가 틀리면 다시 토큰을 묻는다.
    const bad = await authorizeGet(client.client_id, {}, { Cookie: 'hq_session=v1.9999999999.00000000000000000000000000000000.bad' })
    expect(await bad.text()).toContain('type="password" name="token"')
  })
})

describe('승인 처리 (POST /oauth/authorize)', () => {
  it('동의 토큰이 없거나 변조·만료됐거나 다른 사이트에서 온 요청은 거절한다', async () => {
    const client = await registerClient()
    const page = await authorizeGet(client.client_id, {}, { Cookie: await cookieOf() })
    const consent = await consentOf(page)
    const noConsent = await call('/oauth/authorize', { method: 'POST', headers: formHeaders, body: new URLSearchParams({ decision: 'approve' }).toString() })
    expect(noConsent.status).toBe(400)
    const tampered = await authorizePost(`${consent.slice(0, -2)}xx`, {}, { Cookie: await cookieOf() })
    expect(tampered.status).toBe(400)
    const crossOrigin = await authorizePost(consent, {}, { Cookie: await cookieOf(), Origin: 'https://evil.example' })
    expect([crossOrigin.status, (await crossOrigin.json()).error]).toEqual([403, 'forbidden_origin'])
    const wrongType = await call('/oauth/authorize', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ consent, decision: 'approve' }) })
    expect(wrongType.status).toBe(400)
    const noDecision = await call('/oauth/authorize', { method: 'POST', headers: formHeaders, body: new URLSearchParams({ consent }).toString() })
    expect(noDecision.status).toBe(400)
    expect([...store.keys()].some((k) => k.startsWith('oauth:code:'))).toBe(false)

    // 10분이 지나면 서명이 맞아도 만료다.
    const realNow = Date.now()
    vi.spyOn(Date, 'now').mockReturnValue(realNow + 10 * 60_000 + 1000)
    const expired = await authorizePost(consent, {}, { Cookie: await cookieOf() })
    expect(expired.status).toBe(400)
  })

  it('대표 토큰이나 세션 쿠키가 없거나 틀리면 401로 토큰 입력칸을 다시 보여 주고 코드를 만들지 않는다', async () => {
    const client = await registerClient()
    const page = await authorizeGet(client.client_id, {})
    const consent = await consentOf(page)
    const none = await authorizePost(consent)
    expect(none.status).toBe(401)
    const html = await none.text()
    expect(html).toContain('대표 토큰이 맞지 않습니다.')
    expect(html).toContain('type="password" name="token"')
    expect(html).not.toContain(TOKEN)
    const wrong = await authorizePost(consent, { token: 'not-the-token' })
    expect(wrong.status).toBe(401)
    const wrongCookie = await authorizePost(consent, {}, { Cookie: 'hq_session=v1.9999999999.00000000000000000000000000000000.bad' })
    expect(wrongCookie.status).toBe(401)
    expect([...store.keys()].some((k) => k.startsWith('oauth:code:'))).toBe(false)

    // 같은 IP로 계속 틀리면 로그인과 같은 한도(10분 10번)에 걸린다.
    const ip = nextIp()
    const again = () => oauth({ request: new Request(`${ORIGIN}/oauth/authorize`, { method: 'POST', headers: { 'CF-Connecting-IP': ip, ...formHeaders }, body: new URLSearchParams({ consent, decision: 'approve', token: 'wrong' }).toString() }), env })
    let last = 0
    for (let i = 0; i < 10; i++) last = (await again()).status
    expect(last).toBe(401)
    expect((await again()).status).toBe(429)
  })

  it('대표 토큰을 넣으면 303으로 code·state를 돌려보내고, KV에는 5분 TTL의 코드 해시와 챌린지만 남긴다', async () => {
    const client = await registerClient()
    const page = await authorizeGet(client.client_id)
    const consent = await consentOf(page)
    const res = await authorizePost(consent, { token: TOKEN })
    expect(res.status).toBe(303)
    const loc = locationOf(res)
    expect(loc.origin + loc.pathname).toBe(REDIRECT)
    const code = loc.searchParams.get('code')!
    expect(code).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect([loc.searchParams.get('state'), res.headers.get('referrer-policy'), res.headers.get('cache-control')]).toEqual([STATE, 'no-referrer', 'no-store'])
    const keys = [...store.keys()].filter((k) => k.startsWith('oauth:code:'))
    expect(keys).toHaveLength(1)
    expect(keys[0]).not.toContain(code)
    expect(ttls.get(keys[0])).toBe(CODE_TTL)
    expect(JSON.parse(store.get(keys[0])!)).toMatchObject({ client_id: client.client_id, redirect_uri: REDIRECT, code_challenge: CHALLENGE, scope: OAUTH_SCOPE })
    expect(store.get(keys[0])).not.toContain(code)
  })

  it('세션 쿠키로도 승인되고, 취소(deny)는 access_denied로 돌아가며 코드를 만들지 않는다', async () => {
    const client = await registerClient()
    const signed = await approve(client.client_id)
    expect(signed.res.status).toBe(303)
    expect(signed.code).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(locationOf(signed.res).searchParams.get('state')).toBe(STATE)

    const page = await authorizeGet(client.client_id, {}, { Cookie: await cookieOf() })
    const consent = await consentOf(page)
    const denied = await authorizePost(consent, { decision: 'deny' })
    expect(denied.status).toBe(303)
    const loc = locationOf(denied)
    expect([loc.origin + loc.pathname, loc.searchParams.get('error'), loc.searchParams.get('state'), loc.searchParams.get('code')]).toEqual([REDIRECT, 'access_denied', STATE, null])

    // 돌아갈 주소에 이미 쿼리가 있으면 그대로 둔다.
    const withQuery = 'https://chatgpt.com/connector_platform_oauth_redirect?source=test'
    const q = await registerClient({ redirect_uris: [withQuery] })
    const resQ = await approve(q.client_id, { redirect_uri: withQuery })
    const target = locationOf(resQ.res)
    expect([target.searchParams.get('source'), target.searchParams.get('code'), target.searchParams.get('state')]).toEqual(['test', resQ.code, STATE])
  })

  it('메서드·모르는 주소: PUT은 405 Allow "GET, POST", 없는 /oauth 경로는 404다', async () => {
    const put = await call('/oauth/authorize', { method: 'PUT' })
    expect([put.status, put.headers.get('allow')]).toEqual([405, 'GET, POST'])
    expect((await call('/oauth/token', { method: 'GET' })).headers.get('allow')).toBe('POST')
    expect((await call('/oauth/register', { method: 'GET' })).headers.get('allow')).toBe('POST')
    expect((await call('/oauth/unknown')).status).toBe(404)
    expect(AUTHORIZE_RATE.limit).toBe(60)
  })
})

describe('토큰 교환 (POST /oauth/token)', () => {
  it('코드 + PKCE code_verifier(S256)가 맞으면 24시간 Bearer 토큰을 주고, 코드는 지우고 해시로만 남긴다', async () => {
    const client = await registerClient()
    const { code } = await approve(client.client_id)
    const res = await tokenPost({ grant_type: 'authorization_code', code, redirect_uri: REDIRECT, client_id: client.client_id, code_verifier: VERIFIER })
    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toBe('no-store')
    const body = await res.json()
    expect(body).toMatchObject({ token_type: 'Bearer', expires_in: TOKEN_TTL, scope: OAUTH_SCOPE })
    expect(body.access_token).toMatch(/^[A-Za-z0-9_-]{43}$/)
    const tokenKey = [...store.keys()].find((k) => k.startsWith('oauth:token:'))!
    expect(tokenKey).not.toContain(body.access_token)
    expect(ttls.get(tokenKey)).toBe(TOKEN_TTL)
    expect(JSON.parse(store.get(tokenKey)!)).toMatchObject({ client_id: client.client_id, client_name: CLIENT_NAME, scope: OAUTH_SCOPE })
    expect(store.get(tokenKey)).not.toContain(body.access_token)
    expect(JSON.stringify([...store])).not.toContain(body.access_token)
    expect([...store.keys()].some((k) => k.startsWith('oauth:code:'))).toBe(false)
    expect([...store.keys()].filter((k) => k.startsWith('oauth:used:'))).toHaveLength(1)
    // 해시로 찾힌다.
    expect(await verifyAccessToken(env, body.access_token, Date.now())).toMatchObject({ client_id: client.client_id, scope: OAUTH_SCOPE })
    expect(await verifyAccessToken(env, `${body.access_token}x`, Date.now())).toBeNull()
    // JSON 본문도 받는다(같은 코드는 이미 썼으므로 invalid_grant).
    const jsonTry = await call('/oauth/token', { method: 'POST', headers: jsonHeaders, body: JSON.stringify({ grant_type: 'authorization_code', code, redirect_uri: REDIRECT, client_id: client.client_id, code_verifier: VERIFIER }) })
    expect([jsonTry.status, (await jsonTry.json()).error]).toEqual([400, 'invalid_grant'])
  })

  it('쓴 코드는 다시 못 쓴다(지우기가 늦게 퍼져 코드가 남아 있어도 used 표시로 거절)', async () => {
    const client = await registerClient()
    const { code } = await approve(client.client_id)
    const form = { grant_type: 'authorization_code', code, redirect_uri: REDIRECT, client_id: client.client_id, code_verifier: VERIFIER }
    const codeKey = [...store.keys()].find((k) => k.startsWith('oauth:code:'))!
    const saved = store.get(codeKey)!
    expect((await tokenPost(form)).status).toBe(200)
    // KV 지우기가 아직 퍼지지 않은 상황: 코드는 보이는데 used 표시가 있다.
    store.set(codeKey, saved)
    const reuse = await tokenPost(form)
    expect([reuse.status, (await reuse.json()).error]).toEqual([400, 'invalid_grant'])
    expect([...store.keys()].filter((k) => k.startsWith('oauth:token:'))).toHaveLength(1)
  })

  it('code_verifier가 다르면 invalid_grant이고 코드는 소모하지 않는다. 맞게 다시 보내면 성공한다', async () => {
    const client = await registerClient()
    const { code } = await approve(client.client_id)
    const base = { grant_type: 'authorization_code', code, redirect_uri: REDIRECT, client_id: client.client_id }
    for (const verifier of ['w'.repeat(60), 'short', 'x'.repeat(129), `${VERIFIER} `]) {
      const res = await tokenPost({ ...base, code_verifier: verifier })
      expect([verifier.length, res.status]).toEqual([verifier.length, 400])
      expect((await res.json()).error).toBe('invalid_grant')
    }
    expect([...store.keys()].some((k) => k.startsWith('oauth:code:'))).toBe(true)
    expect((await tokenPost({ ...base, code_verifier: VERIFIER })).status).toBe(200)
  })

  it('redirect_uri·client_id가 다르거나 필수 값이 빠지면 거절한다', async () => {
    const client = await registerClient()
    const other = await registerClient({ client_name: 'Other', redirect_uris: ['https://other.example/cb'] })
    const { code } = await approve(client.client_id)
    const full = { grant_type: 'authorization_code', code, redirect_uri: REDIRECT, client_id: client.client_id, code_verifier: VERIFIER }
    const wrongRedirect = await tokenPost({ ...full, redirect_uri: `${REDIRECT}?x=1` })
    expect([wrongRedirect.status, (await wrongRedirect.json()).error]).toEqual([400, 'invalid_grant'])
    const wrongClient = await tokenPost({ ...full, client_id: other.client_id })
    expect([wrongClient.status, (await wrongClient.json()).error]).toEqual([400, 'invalid_grant'])
    const unknownClient = await tokenPost({ ...full, client_id: 'hq_000000000000000000000' })
    expect([unknownClient.status, (await unknownClient.json()).error]).toEqual([401, 'invalid_client'])
    for (const drop of ['grant_type', 'code', 'redirect_uri', 'client_id', 'code_verifier']) {
      const form: Record<string, string> = { ...full }
      delete form[drop]
      const res = await tokenPost(form)
      expect([drop, res.status, (await res.json()).error]).toEqual([drop, 400, 'invalid_request'])
    }
    const grant = await tokenPost({ ...full, grant_type: 'refresh_token' })
    expect([grant.status, (await grant.json()).error]).toEqual([400, 'unsupported_grant_type'])
    const plain = await call('/oauth/token', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: 'grant_type=authorization_code' })
    expect([plain.status, (await plain.json()).error]).toEqual([400, 'invalid_request'])
    // 실패한 시도는 코드를 소모하지 않았으므로 맞게 보내면 성공한다.
    expect((await tokenPost(full)).status).toBe(200)
  })

  it('만료된 코드(5분)는 invalid_grant다', async () => {
    const client = await registerClient()
    const { code } = await approve(client.client_id)
    const realNow = Date.now()
    vi.spyOn(Date, 'now').mockReturnValue(realNow + CODE_TTL * 1000 + 1)
    const res = await tokenPost({ grant_type: 'authorization_code', code, redirect_uri: REDIRECT, client_id: client.client_id, code_verifier: VERIFIER })
    expect([res.status, (await res.json()).error]).toEqual([400, 'invalid_grant'])
  })

  it('client_secret_post 클라이언트는 비밀값이 맞아야 200이고, 없거나 틀리면 401 invalid_client다', async () => {
    const client = await registerClient({ client_name: 'Local Tool', redirect_uris: ['http://localhost:3000/callback'], token_endpoint_auth_method: 'client_secret_post' })
    const { code } = await approve(client.client_id, { redirect_uri: 'http://localhost:3000/callback' }, { redirect_uri: 'http://localhost:3000/callback' })
    const base = { grant_type: 'authorization_code', code, redirect_uri: 'http://localhost:3000/callback', client_id: client.client_id, code_verifier: VERIFIER }
    for (const secret of [undefined, 'wrong-secret']) {
      const res = await tokenPost({ ...base, ...(secret && { client_secret: secret }) })
      expect([secret, res.status, (await res.json()).error]).toEqual([secret, 401, 'invalid_client'])
    }
    const ok = await tokenPost({ ...base, client_secret: client.client_secret! })
    expect(ok.status).toBe(200)
  })

  it('분당 30번을 넘으면 429다', async () => {
    const ip = nextIp()
    const same = () =>
      oauth({
        request: new Request(`${ORIGIN}/oauth/token`, { method: 'POST', headers: { 'CF-Connecting-IP': ip, ...formHeaders }, body: new URLSearchParams({ grant_type: 'authorization_code', code: 'x', redirect_uri: REDIRECT, client_id: 'hq_000000000000000000000', code_verifier: VERIFIER }).toString() }),
        env,
      })
    for (let i = 0; i < TOKEN_RATE.limit; i++) await same()
    expect((await same()).status).toBe(429)
  })
})

describe('/mcp OAuth 통합', () => {
  const rpc = (method: string, params?: unknown, id = 1) => ({ jsonrpc: '2.0', id, method, ...(params !== undefined && { params }) })

  it('무인증 401에는 WWW-Authenticate에 resource_metadata 주소를 붙인다(잘못된 토큰도 같다)', async () => {
    store.set('hq:commands', '[]')
    for (const token of [null, 'not-a-token']) {
      const res = await mcpCall(rpc('initialize', {}), token)
      expect(res.status).toBe(401)
      const header = res.headers.get('www-authenticate') ?? ''
      expect(header).toContain('Bearer')
      expect(header).toContain(`resource_metadata="${ORIGIN}/.well-known/oauth-protected-resource"`)
      expect(header).not.toContain(TOKEN)
    }
  })

  it('OAuth 액세스 토큰으로 initialize·tools/list·tools/call이 되고, 도구 결과에 토큰은 없다', async () => {
    store.set('hq:commands', JSON.stringify([{ id: 'i1', at, action: 'instruct', status: 'queued', text: '자료 정리', division: 'intel' }]))
    const client = await registerClient()
    const token = await accessToken(client.client_id)
    const init = await mcpCall(rpc('initialize', { protocolVersion: '2025-06-18' }), token)
    expect(init.status).toBe(200)
    const initBody = await init.json()
    expect(initBody.result.serverInfo).toMatchObject({ name: 'ai-company-hq', version: '2.26.7' })
    const list = await mcpCall(rpc('tools/list'), token)
    expect((await list.json()).result.tools.map((t: { name: string }) => t.name)).toEqual([
      'hq_list_commands',
      'hq_get_status',
      'hq_get_handover',
      'hq_submit_report',
      'hq_write_handoff',
      'hq_relay_send',
      'hq_relay_inbox',
      'hq_relay_ack',
    ])
    const status = await mcpCall(rpc('tools/call', { name: 'hq_get_status', arguments: {} }), token)
    const statusBody = await status.json()
    expect(statusBody.result.structuredContent.version).toBe('2.26.7')
    const commands = await mcpCall(rpc('tools/call', { name: 'hq_list_commands', arguments: {} }), token)
    expect((await commands.json()).result.structuredContent.commands.map((c: { id: string }) => c.id)).toEqual(['i1'])
    const report = await mcpCall(rpc('tools/call', { name: 'hq_submit_report', arguments: { id: 'i1', status: 'running', note: '시작합니다' } }), token)
    const reportBody = await report.json()
    expect(reportBody.result.structuredContent).toMatchObject({ ok: true, command: { id: 'i1', status: 'running' } })
    expect(JSON.stringify([statusBody, reportBody])).not.toContain(token)
    // OAuth 토큰은 /mcp 전용이다. /api에는 CEO 토큰·쿠키만 받는다.
    const api = await hq({ request: new Request(`${ORIGIN}/api/state`, { headers: { Authorization: `Bearer ${token}`, 'CF-Connecting-IP': nextIp() } }), env })
    expect(api.status).toBe(401)
  })

  it('토큰은 24시간이 지나면 401이고, CEO 토큰을 바꾸면 전에 내준 토큰이 모두 무효가 된다', async () => {
    const client = await registerClient()
    const token = await accessToken(client.client_id)
    const realNow = Date.now()
    vi.spyOn(Date, 'now').mockReturnValue(realNow + TOKEN_TTL * 1000 + 1000)
    expect((await mcpCall(rpc('initialize', {}), token)).status).toBe(401)
    vi.restoreAllMocks()

    const fresh = await accessToken(client.client_id)
    expect((await mcpCall(rpc('initialize', {}), fresh)).status).toBe(200)
    env = { CEO_TOKEN: 'another-ceo-value', HQ_KV: kv }
    expect((await mcpCall(rpc('initialize', {}), fresh)).status).toBe(401)
  })

  it('scope가 hq.read뿐인 토큰은 읽기만 되고 hq_submit_report는 insufficient_scope로 거절한다', async () => {
    store.set('hq:commands', JSON.stringify([{ id: 'i1', at, action: 'instruct', status: 'queued', text: '자료 정리', division: 'intel' }]))
    const client = await registerClient({ client_name: 'Read Only', redirect_uris: [REDIRECT], scope: 'hq.read' })
    const token = await accessToken(client.client_id, { scope: 'hq.read' })
    expect((await mcpCall(rpc('tools/call', { name: 'hq_get_status', arguments: {} }), token)).status).toBe(200)
    const before = store.get('hq:commands')
    const res = await mcpCall(rpc('tools/call', { name: 'hq_submit_report', arguments: { id: 'i1', status: 'running' } }), token)
    const body = await res.json()
    expect(body.result.structuredContent).toMatchObject({ ok: false, error: 'insufficient_scope' })
    expect(body.result.isError).toBe(true)
    expect(store.get('hq:commands')).toBe(before)
    const memo = await (await mcpCall(rpc('tools/call', { name: 'hq_write_handoff', arguments: { text: '메모' } }), token)).json()
    expect(memo.result.structuredContent).toMatchObject({ ok: false, error: 'insufficient_scope' })
  })

  it('OAuth로 연결한 클로드의 인수인계 메모는 클로드 듀엣 이름으로 남고 총괄 신호(seen)는 바꾸지 않는다. 모르는 앱은 남기지 못한다', async () => {
    const { db, sqlite } = fakeD1()
    sqlite.exec('CREATE TABLE agents (id TEXT PRIMARY KEY, hash TEXT NOT NULL, seen TEXT) WITHOUT ROWID')
    env = { ...env, HQ_DB: db }
    const write = async (client_name: string) => {
      const client = await registerClient({ client_name, redirect_uris: [REDIRECT] })
      const res = await mcpCall(rpc('tools/call', { name: 'hq_write_handoff', arguments: { text: '남은 일: 표 확인' } }), await accessToken(client.client_id))
      return (await res.json()).result.structuredContent
    }
    expect(await write('Unknown App')).toMatchObject({ ok: false, error: 'unknown_writer' })
    expect(await write('Claude')).toEqual({ ok: true, writtenBy: '클로드 듀엣', previous: null }) // 모르는 앱은 아무것도 적지 않았다.
    expect(sqlite.prepare('SELECT * FROM agents').all()).toEqual([])
  })

  it('OAuth 클라이언트 이름이 ChatGPT·닷츠면 /mcp를 부를 때 GPT 닷츠의 seen을 남기고, 모르는 앱은 아무 AI도 바꾸지 않는다', async () => {
    const { db, sqlite } = fakeD1()
    sqlite.exec('CREATE TABLE agents (id TEXT PRIMARY KEY, hash TEXT NOT NULL, seen TEXT) WITHOUT ROWID')
    sqlite.exec(`INSERT INTO agents (id, hash, seen) VALUES ('dots', '${'0'.repeat(64)}', NULL), ('aside', '${'1'.repeat(64)}', NULL)`)
    env = { ...env, HQ_DB: db }
    const chatgpt = await registerClient()
    const token = await accessToken(chatgpt.client_id)
    expect((await mcpCall(rpc('initialize', {}), token)).status).toBe(200)
    const seen = sqlite.prepare("SELECT seen FROM agents WHERE id = 'dots'").all()[0].seen as string
    expect(seen).toMatch(/^\d{4}-\d\d-\d\dT/)
    expect(sqlite.prepare("SELECT seen FROM agents WHERE id = 'aside'").all()[0].seen).toBeNull()

    const nobody = await registerClient({ client_name: 'Random Tool', redirect_uris: ['https://random.example/cb'] })
    const other = await accessToken(nobody.client_id, { redirect_uri: 'https://random.example/cb' })
    expect((await mcpCall(rpc('initialize', {}), other)).status).toBe(200)
    expect(sqlite.prepare("SELECT seen FROM agents WHERE id = 'aside'").all()[0].seen).toBeNull()
  })

  it('AI 키를 한 번도 만들지 않은 닷츠·어사이드는 행이 없어도 OAuth 첫 호출 때 agents 행이 생겨 seen이 찍히고, 기존 AI 키의 hash는 덮어쓰지 않는다', async () => {
    const { db, sqlite } = fakeD1()
    sqlite.exec('CREATE TABLE agents (id TEXT PRIMARY KEY, hash TEXT NOT NULL, seen TEXT) WITHOUT ROWID')
    env = { ...env, HQ_DB: db }
    const chatgpt = await registerClient()
    expect((await mcpCall(rpc('initialize', {}), await accessToken(chatgpt.client_id))).status).toBe(200)
    const dots = sqlite.prepare("SELECT id, hash, seen FROM agents WHERE id = 'dots'").all()[0] as { id: string; hash: string; seen: string }
    expect(dots.hash).toBe(`oauth:${chatgpt.client_id}`)
    expect(dots.seen).toMatch(/^\d{4}-\d\d-\d\dT/)
    // 'oauth:<client_id>' hash로는 AI 키(Authorization: Bearer <그 값>)로 통과하지 못한다.
    expect((await mcpCall(rpc('initialize', {}), dots.hash)).status).toBe(401)
    const aside = await registerClient({ client_name: 'Aside', redirect_uris: ['https://aside.example/cb'] })
    expect((await mcpCall(rpc('initialize', {}), await accessToken(aside.client_id, { redirect_uri: 'https://aside.example/cb' }))).status).toBe(200)
    expect((sqlite.prepare("SELECT seen FROM agents WHERE id = 'aside'").all()[0] as { seen: string }).seen).toMatch(/^\d{4}-\d\d-\d\dT/)
    // 이미 AI 키가 있는 행은 hash를 그대로 두고 seen만 바꾼다.
    const key = await registerClient({ client_name: 'ChatGPT', redirect_uris: ['https://chatgpt.com/cb'] })
    expect((await mcpCall(rpc('initialize', {}), await accessToken(key.client_id, { redirect_uri: 'https://chatgpt.com/cb' }))).status).toBe(200)
    expect((sqlite.prepare("SELECT hash FROM agents WHERE id = 'dots'").all()[0] as { hash: string }).hash).toBe(`oauth:${chatgpt.client_id}`)
  })
})
