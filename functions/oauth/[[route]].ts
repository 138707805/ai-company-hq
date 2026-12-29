// 0원 OAuth 2.1 + PKCE(S256) 인증 서버. ChatGPT 닷츠 같은 MCP 클라이언트가 /mcp에 공식 OAuth 흐름으로 붙는다.
// 메타데이터(/.well-known/*, functions/.well-known/*.ts) · 동적 클라이언트 등록(/oauth/register) · 승인(/oauth/authorize) · 토큰(/oauth/token).
// 승인은 대표(CEO_TOKEN 또는 30일 로그인 세션 쿠키)만 할 수 있고, 내주는 권한은 /mcp의 읽기·보고·인수인계 메모 기록뿐이다(결제·전화·발송·삭제 없음).
// 평문 토큰은 발급 응답에서 한 번만 보여 주고 KV에는 해시만 저장한다. 유료 서비스·결제 수단·새 의존성은 쓰지 않는다.
import { cleanText, isRecord } from '../../src/logic'
import { LOGIN_RATE, json, limited, readBody, sameSecret, sessionCookie, verifySession, type Env } from '../api/hq'

/** 이 OAuth 서버가 내주는 권한. /mcp 도구와 1:1이고, 결제·전화·외부 발송·삭제 권한은 없다. */
export const SCOPES = ['hq.read', 'hq.report'] as const
export type OAuthScope = (typeof SCOPES)[number]
export const OAUTH_SCOPE = SCOPES.join(' ')
export const SCOPE_LABEL: Record<OAuthScope, string> = {
  'hq.read': '지시 목록·상태 요약 읽기',
  'hq.report': '지시에 진행·완료·보류 보고와 인수인계 메모 기록',
}

const CLIENT_PREFIX = 'oauth:client:'
const CLIENTS_KEY = 'oauth:clients'
const CODE_PREFIX = 'oauth:code:'
const USED_PREFIX = 'oauth:used:'
const TOKEN_PREFIX = 'oauth:token:'
/** 승인 코드 유효 시간(초). 5분. */
export const CODE_TTL = 300
/** OAuth 액세스 토큰 유효 시간(초). 24시간. */
export const TOKEN_TTL = 24 * 60 * 60
/** 동적 등록 클라이언트 보관 기간(초). 30일. */
export const CLIENT_TTL = 30 * 24 * 60 * 60
/** 승인 화면에 서명해 넣는 동의 토큰 유효 시간(초). 10분. */
const CONSENT_TTL = 10 * 60
/** 무료 KV 용량 보호: 등록된 클라이언트는 200개까지 두고, 넘으면 새 등록을 거절한다. */
export const MAX_CLIENTS = 200
const MAX_REDIRECT_URIS = 5
const MAX_URI = 1000
const MAX_CLIENT_NAME = 80
const MAX_STATE = 1024
const MAX_BODY = 16 * 1024
const MAX_FORM = 8 * 1024
/** 분당 호출 한도. 실행 중인 인스턴스에서만 센다(hq.ts limited와 같은 방식). */
export const REGISTER_RATE = { name: 'oauth_register', limit: 10, windowMs: 60_000 }
export const TOKEN_RATE = { name: 'oauth_token', limit: 30, windowMs: 60_000 }
export const AUTHORIZE_RATE = { name: 'oauth_authorize', limit: 60, windowMs: 60_000 }

type KV = NonNullable<Env['HQ_KV']>

const encoder = new TextEncoder()
const decoder = new TextDecoder()
const hex = (buffer: ArrayBuffer) => [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, '0')).join('')
const b64url = (bytes: Uint8Array) => btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join('')).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
const unb64url = (value: string) => {
  if (!/^[A-Za-z0-9_-]+$/.test(value) || value.length % 4 === 1) return null
  try {
    const bytes = Uint8Array.from(atob(value.replaceAll('-', '+').replaceAll('_', '/') + '='.repeat((4 - (value.length % 4)) % 4)), (c) => c.charCodeAt(0))
    return new Uint8Array(bytes)
  } catch {
    return null
  }
}
const sha256Hex = async (value: string) => hex(await crypto.subtle.digest('SHA-256', encoder.encode(value)))
/** PKCE S256: BASE64URL(SHA-256(code_verifier)). */
export const s256 = async (verifier: string) => b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(verifier))))
const randomToken = (bytes = 32) => b64url(crypto.getRandomValues(new Uint8Array(bytes)))

/** CEO_TOKEN에서 파생한 HMAC-SHA-256 열쇠. 평문 비밀값은 어디에도 저장하지 않는다. */
const hmacKey = async (secret: string, label: string) =>
  crypto.subtle.importKey('raw', new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(`${label}|${secret}`))), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify'])

/**
 * 액세스 토큰을 KV에서 찾을 때 쓰는 키(HMAC-SHA-256 해시). CEO_TOKEN을 바꾸면 열쇠가 바뀌어
 * 전에 내준 OAuth 토큰이 모두 무효가 된다(로그인 쿠키가 모두 풀리는 것과 같다).
 */
const tokenHash = async (secret: string, token: string) => hex(await crypto.subtle.sign('HMAC', await hmacKey(secret, 'hq-oauth-token-v1'), encoder.encode(token)))

// ── 메타데이터 (RFC 9728 · RFC 8414) ──

/** /.well-known/oauth-protected-resource(와 /mcp): 이 자원(/mcp)의 인증 서버가 어디인지 알려 준다. */
export const protectedResourceMeta = (request: Request): Response => {
  if (request.method !== 'GET') return json({ error: 'method_not_allowed' }, 405, { Allow: 'GET' })
  const origin = new URL(request.url).origin
  return json({
    resource: `${origin}/mcp`,
    authorization_servers: [origin],
    bearer_methods_supported: ['header'],
    scopes_supported: [...SCOPES],
    resource_name: '범용 비서실 MCP',
  })
}

/** /.well-known/oauth-authorization-server: 승인·토큰·등록 주소와 지원 방식을 알려 준다. */
export const authorizationServerMeta = (request: Request): Response => {
  if (request.method !== 'GET') return json({ error: 'method_not_allowed' }, 405, { Allow: 'GET' })
  const origin = new URL(request.url).origin
  return json({
    issuer: origin,
    authorization_endpoint: `${origin}/oauth/authorize`,
    token_endpoint: `${origin}/oauth/token`,
    registration_endpoint: `${origin}/oauth/register`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none', 'client_secret_post'],
    scopes_supported: [...SCOPES],
  })
}

// ── 클라이언트 저장 ──

export interface OAuthClient {
  client_id: string
  client_name: string
  redirect_uris: string[]
  token_endpoint_auth_method: 'none' | 'client_secret_post'
  client_secret_hash?: string
  scope: string
  created_at: number
  expires_at: number
}

/** 돌아갈 주소 규칙: https만 받는다. 로컬 개발용으로 localhost·127.0.0.1·[::1]의 http만 예외다. javascript:·data:·바깥 http는 막는다. */
export function redirectAllowed(uri: string): boolean {
  if (!uri || uri.length > MAX_URI) return false
  if (/[\s\u0000-\u001f\u007f]/.test(uri) || uri.includes('#')) return false
  let url: URL
  try {
    url = new URL(uri)
  } catch {
    return false
  }
  if (!url.hostname || url.username || url.password) return false
  if (url.protocol === 'https:') return true
  if (url.protocol === 'http:') return url.hostname === 'localhost' || url.hostname === '127.0.0.1' || url.hostname === '[::1]'
  return false
}

const parseClient = (raw: unknown, id: string, now: number): OAuthClient | null => {
  if (!isRecord(raw) || raw.client_id !== id || typeof raw.expires_at !== 'number' || raw.expires_at <= now) return null
  if (!Array.isArray(raw.redirect_uris) || raw.redirect_uris.length === 0 || !raw.redirect_uris.every((uri): uri is string => typeof uri === 'string')) return null
  const method = raw.token_endpoint_auth_method === 'client_secret_post' ? 'client_secret_post' : 'none'
  return {
    client_id: id,
    client_name: cleanText(raw.client_name, MAX_CLIENT_NAME) || 'MCP 클라이언트',
    redirect_uris: raw.redirect_uris,
    token_endpoint_auth_method: method,
    ...(typeof raw.client_secret_hash === 'string' && { client_secret_hash: raw.client_secret_hash }),
    scope: typeof raw.scope === 'string' && raw.scope ? raw.scope : OAUTH_SCOPE,
    created_at: typeof raw.created_at === 'number' ? raw.created_at : 0,
    expires_at: raw.expires_at,
  }
}

async function clientOf(kv: KV, id: string, now: number): Promise<OAuthClient | null> {
  if (!/^hq_[A-Za-z0-9_-]{16,64}$/.test(id)) return null
  try {
    const raw = await kv.get(CLIENT_PREFIX + id)
    return raw ? parseClient(JSON.parse(raw), id, now) : null
  } catch {
    return null
  }
}

type ClientIndex = { id: string; exp: number }[]
const parseIndex = (raw: string | null): ClientIndex => {
  try {
    const list = JSON.parse(raw ?? '[]')
    return Array.isArray(list)
      ? list.filter((e): e is ClientIndex[number] => isRecord(e) && typeof e.id === 'string' && typeof e.exp === 'number')
      : []
  } catch {
    return []
  }
}

// ── 동적 클라이언트 등록 (RFC 7591) ──

const invalidMeta = (description: string) => json({ error: 'invalid_client_metadata', error_description: description }, 400)
const invalidRedirect = (description: string) => json({ error: 'invalid_redirect_uri', error_description: description }, 400)

async function register(request: Request, env: Env): Promise<Response> {
  const kv = env.HQ_KV
  if (!kv) return json({ error: 'not_configured' }, 503)
  const now = Date.now()
  const wait = limited(request, now, REGISTER_RATE)
  if (wait) return wait
  if (!/^application\/json\b/i.test(request.headers.get('Content-Type') ?? '')) return invalidMeta('Content-Type must be application/json')
  const body = await readBody(request, env.CEO_TOKEN ?? null, MAX_BODY)
  if (body instanceof Response) return body

  const uris = body.redirect_uris
  if (!Array.isArray(uris) || uris.length === 0 || uris.length > MAX_REDIRECT_URIS) return invalidMeta(`redirect_uris must be an array of 1 to ${MAX_REDIRECT_URIS} URIs`)
  const redirects: string[] = []
  for (const uri of uris) {
    if (typeof uri !== 'string' || !redirectAllowed(uri)) return invalidRedirect('redirect_uris must be https:// URLs (http:// is allowed only for localhost or 127.0.0.1)')
    redirects.push(uri)
  }
  if (new Set(redirects).size !== redirects.length) return invalidRedirect('redirect_uris must not repeat')

  if (body.client_name !== undefined && typeof body.client_name !== 'string') return invalidMeta('client_name must be a string')
  const clientName = cleanText(body.client_name, MAX_CLIENT_NAME) || 'MCP 클라이언트'

  const method = body.token_endpoint_auth_method === undefined ? 'none' : body.token_endpoint_auth_method
  if (method !== 'none' && method !== 'client_secret_post') return invalidMeta('token_endpoint_auth_method must be none or client_secret_post')

  if (body.grant_types !== undefined && (!Array.isArray(body.grant_types) || !body.grant_types.includes('authorization_code'))) return invalidMeta('grant_types must include authorization_code')
  if (body.response_types !== undefined && (!Array.isArray(body.response_types) || !body.response_types.includes('code'))) return invalidMeta('response_types must include code')

  let scope = OAUTH_SCOPE
  if (body.scope !== undefined) {
    if (typeof body.scope !== 'string') return invalidMeta('scope must be a string')
    const asked = scopeOf(body.scope, OAUTH_SCOPE)
    if (!asked) return invalidMeta(`scope must use ${OAUTH_SCOPE}`)
    scope = asked
  }

  const index = parseIndex(await kv.get(CLIENTS_KEY)).filter((e) => e.exp > now)
  if (index.length >= MAX_CLIENTS) return json({ error: 'temporarily_unavailable', error_description: 'client registration limit reached' }, 503, { 'Retry-After': '3600' })

  const clientId = `hq_${randomToken(18)}`
  // 공개 클라이언트(none)는 비밀값을 내주지 않는다. client_secret_post를 고른 클라이언트만 비밀값을 내주고 해시만 저장한다.
  const secret = method === 'client_secret_post' ? randomToken(32) : null
  const stored: OAuthClient = {
    client_id: clientId,
    client_name: clientName,
    redirect_uris: redirects,
    token_endpoint_auth_method: method,
    ...(secret && { client_secret_hash: await sha256Hex(secret) }),
    scope,
    created_at: now,
    expires_at: now + CLIENT_TTL * 1000,
  }
  await kv.put(CLIENT_PREFIX + clientId, JSON.stringify(stored), { expirationTtl: CLIENT_TTL })
  await kv.put(CLIENTS_KEY, JSON.stringify([...index, { id: clientId, exp: stored.expires_at }].slice(-MAX_CLIENTS)))

  return json(
    {
      client_id: clientId,
      client_name: clientName,
      redirect_uris: redirects,
      grant_types: ['authorization_code'],
      response_types: ['code'],
      token_endpoint_auth_method: method,
      scope,
      client_id_issued_at: Math.floor(now / 1000),
      ...(secret && { client_secret: secret, client_secret_expires_at: 0 }),
    },
    201,
  )
}

// ── 화면(승인·안내) ──

const PAGE_HEADERS: Record<string, string> = {
  'Content-Type': 'text/html; charset=utf-8',
  'Cache-Control': 'no-store',
  // 승인 양식은 같은 사이트로만 보내므로 돌아갈 주소는 그대로 안 남긴다. Referrer-Policy가 no-referrer면
  // 브라우저가 같은 사이트 양식 POST에도 Origin: null을 보내 Origin 검사가 막으므로 same-origin을 쓴다.
  'Referrer-Policy': 'same-origin',
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
}
const PAGE_STYLE = `
:root{color-scheme:light dark;--bg:light-dark(#f6f6f8,#0c0c0e);--card:light-dark(#fff,#1b1b1f);--ink:light-dark(#18181b,#f2f2f4);--muted:light-dark(#5a5a65,#a5a5af);--accent:light-dark(#b0341a,#f0866c);--soft:light-dark(#fcece7,#2b1a16);--fill:light-dark(rgb(24 24 48/.055),rgb(255 255 255/.07));--control:light-dark(#85858f,#6f6f7a)}
*{box-sizing:border-box}
body{margin:0;min-height:100dvh;display:grid;place-items:center;padding:20px;background:var(--bg);color:var(--ink);font:16px/1.55 system-ui,-apple-system,'Apple SD Gothic Neo','Malgun Gothic',sans-serif;word-break:keep-all}
main{width:min(100%,480px);background:var(--card);border-radius:16px;padding:24px;display:grid;gap:14px;box-shadow:0 12px 40px light-dark(rgb(20 20 40/.16),rgb(0 0 0/.6))}
.eyebrow{margin:0;font-size:.8125rem;color:var(--muted);letter-spacing:.02em}
h1{margin:0;font-size:1.25rem;line-height:1.35;letter-spacing:-.02em}
dl{margin:0;display:grid;gap:10px}
dl div{display:grid;gap:2px}
dt{font-size:.8125rem;color:var(--muted)}
dd{margin:0;font-weight:600;overflow-wrap:anywhere}
code{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:.8125rem;font-weight:400;color:var(--muted);overflow-wrap:anywhere}
.allowed{margin:0;padding:12px 14px;border-radius:10px;background:var(--fill);font-size:.875rem;display:grid;gap:4px}
.allowed ul{margin:0;padding:0;list-style:none;display:grid;gap:2px}
.warn{margin:0;padding:12px 14px;border-radius:10px;background:var(--soft);color:var(--accent);font-size:.875rem;font-weight:600}
.error{margin:0;padding:10px 12px;border-radius:10px;background:var(--soft);color:var(--accent);font-size:.875rem;font-weight:600}
form{display:grid;gap:12px}
label{display:grid;gap:6px;font-size:.875rem}
input[type=password]{width:100%;min-height:44px;padding:0 12px;border-radius:10px;border:1px solid var(--control);background:transparent;font:inherit;color:inherit}
.actions{display:flex;gap:8px;flex-wrap:wrap}
button{flex:1 1 140px;min-height:44px;padding:0 16px;border:0;border-radius:10px;font:inherit;font-weight:600;cursor:pointer;background:var(--fill);color:inherit}
button.primary{background:var(--accent);color:light-dark(#fff,#1a0d0a)}
small{font-size:.8125rem;color:var(--muted)}
`
const page = (title: string, content: string, status = 200, extra: Record<string, string> = {}) =>
  new Response(`<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>${esc(title)}</title><style>${PAGE_STYLE}</style></head><body><main>${content}</main></body></html>`, { status, headers: { ...PAGE_HEADERS, ...extra } })

function esc(value: string) {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;')
}

const noticePage = (status: number, heading: string, message: string) =>
  page(`범용 비서실 - ${heading}`, `<p class="eyebrow">범용 비서실 · OAuth 2.1 + PKCE</p><h1>${esc(heading)}</h1><p>${esc(message)}</p><small>이 창은 닫아도 됩니다. 연결은 앱에서 다시 시작해 주세요.</small>`, status)

// ── 승인 (/oauth/authorize) ──

interface AuthRequest {
  response_type: string
  client_id: string
  redirect_uri: string
  code_challenge: string
  code_challenge_method: string
  scope: string
  state: string
}
const paramsOf = (get: (name: string) => string | null): AuthRequest => ({
  response_type: (get('response_type') ?? '').trim(),
  client_id: (get('client_id') ?? '').trim(),
  redirect_uri: (get('redirect_uri') ?? '').trim(),
  code_challenge: (get('code_challenge') ?? '').trim(),
  code_challenge_method: (get('code_challenge_method') ?? '').trim(),
  scope: (get('scope') ?? '').trim(),
  state: get('state') ?? '',
})

/** 요청한 scope 가운데 이 클라이언트에 내줄 수 있는 것만 남긴다. 비었으면 null(-> invalid_scope). */
function scopeOf(requested: string, allowed: string): string | null {
  const permit = allowed.split(/\s+/).filter(Boolean)
  const want = requested.split(/\s+/).filter(Boolean)
  if (want.length === 0) return SCOPES.filter((s) => permit.includes(s)).join(' ')
  const got = SCOPES.filter((s) => want.includes(s) && permit.includes(s))
  return got.length ? got.join(' ') : null
}

function redirectTo(redirectUri: string, params: Record<string, string>, status = 302): Response {
  const target = new URL(redirectUri)
  for (const [key, value] of Object.entries(params)) target.searchParams.set(key, value)
  return new Response(null, { status, headers: { Location: target.toString(), 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } })
}
const authError = (p: AuthRequest, error: string, description: string) =>
  redirectTo(p.redirect_uri, { error, error_description: description, ...(p.state && { state: p.state }) })

/** 승인 화면에 서명해 넣는 동의 토큰. 화면이 낸 요청과 실제 승인이 같은지(CSRF·변조) 확인한다. */
interface Consent {
  c: string // client_id
  r: string // redirect_uri
  k: string // code_challenge
  s: string // scope
  t: string // state
  e: number // 만료(초)
}
async function signConsent(secret: string, consent: Consent) {
  const body = b64url(encoder.encode(JSON.stringify(consent)))
  const signature = new Uint8Array(await crypto.subtle.sign('HMAC', await hmacKey(secret, 'hq-oauth-consent-v1'), encoder.encode(body)))
  return `${body}.${b64url(signature)}`
}
async function verifyConsent(secret: string, value: string, now: number): Promise<Consent | null> {
  const [body, signature] = value.split('.')
  if (!body || !signature) return null
  const sig = unb64url(signature)
  const raw = unb64url(body)
  if (!sig || !raw) return null
  if (!(await crypto.subtle.verify('HMAC', await hmacKey(secret, 'hq-oauth-consent-v1'), sig, encoder.encode(body)))) return null
  let data: unknown
  try {
    data = JSON.parse(decoder.decode(raw))
  } catch {
    return null
  }
  if (!isRecord(data) || typeof data.c !== 'string' || typeof data.r !== 'string' || typeof data.k !== 'string' || typeof data.s !== 'string' || typeof data.t !== 'string' || typeof data.e !== 'number') return null
  if (data.e * 1000 <= now) return null
  return { c: data.c, r: data.r, k: data.k, s: data.s, t: data.t, e: data.e }
}

async function checkAuth(kv: KV, p: AuthRequest, now: number): Promise<Response | { client: OAuthClient; scope: string }> {
  if (!p.client_id) return noticePage(400, '요청이 올바르지 않습니다', '앱(client_id) 정보가 없습니다. 연결을 다시 시작해 주세요.')
  const client = await clientOf(kv, p.client_id, now)
  if (!client) return noticePage(400, '등록되지 않은 앱입니다', '이 client_id를 찾을 수 없습니다. 앱에서 연결을 다시 시작해 주세요.')
  if (!p.redirect_uri || !client.redirect_uris.includes(p.redirect_uri)) return noticePage(400, '돌아갈 주소가 등록된 주소와 다릅니다', 'redirect_uri가 이 앱에 등록된 주소와 정확히 같지 않아 승인하지 않았습니다.')
  if (p.state.length > MAX_STATE) return authError(p, 'invalid_request', 'state is too long')
  if (p.response_type !== 'code') return authError(p, 'unsupported_response_type', 'response_type must be code')
  if (p.code_challenge_method !== 'S256') return authError(p, 'invalid_request', 'code_challenge_method must be S256')
  if (!/^[A-Za-z0-9_-]{43}$/.test(p.code_challenge)) return authError(p, 'invalid_request', 'code_challenge must be a BASE64URL SHA-256 challenge')
  const scope = scopeOf(p.scope, client.scope)
  if (!scope) return authError(p, 'invalid_scope', 'requested scope is not allowed for this client')
  return { client, scope }
}

function consentPage(input: { client: OAuthClient; scope: string; redirect_uri: string; consent: string; loggedIn: boolean; error?: string }): Response {
  const { client, scope, redirect_uri, consent, loggedIn, error } = input
  let host = redirect_uri
  let redirectOrigin = ''
  try {
    host = new URL(redirect_uri).host
    redirectOrigin = new URL(redirect_uri).origin
  } catch {
    // 등록 때 검사했으므로 여기 올 일은 없다.
  }
  const labels = scope
    .split(' ')
    .filter(Boolean)
    .map((s) => SCOPE_LABEL[s as OAuthScope] ?? s)
  const items = labels.map((label) => `<li>${esc(label)}</li>`).join('')
  const auth = loggedIn
    ? '<div class="allowed"><b>대표님 로그인 세션으로 인증되었습니다.</b></div>'
    : '<label>대표 토큰 (CEO_TOKEN)<input type="password" name="token" autocomplete="current-password" required></label><small>입력한 토큰은 저장하지 않고 이 승인 한 번에만 확인합니다.</small>'
  const content = `<p class="eyebrow">범용 비서실 · OAuth 2.1 + PKCE</p>
<h1>MCP 앱 연결 승인</h1>
<dl>
<div><dt>연결을 요청한 앱</dt><dd>${esc(client.client_name)}</dd></div>
<div><dt>돌아갈 주소</dt><dd>${esc(host)}</dd></div>
<div><dt>돌아갈 주소 전체</dt><dd><code>${esc(redirect_uri)}</code></dd></div>
<div><dt>요청 범위</dt><dd>${esc(labels.join(' · ') || scope)}</dd></div>
<div><dt>승인 뒤 유효 기간</dt><dd>24시간 (액세스 토큰, 언제든 CEO 토큰을 바꾸면 모두 끊김)</dd></div>
</dl>
<div class="allowed"><b>이 승인으로 할 수 있는 것</b><ul>${items}</ul></div>
<p class="warn">결제·전화·외부 발송·삭제 권한은 없습니다.</p>
${error ? `<p class="error" role="alert">${esc(error)}</p>` : ''}
<form method="post" action="/oauth/authorize">
<input type="hidden" name="consent" value="${esc(consent)}">
${auth}
<div class="actions">
<button type="submit" name="decision" value="deny" formnovalidate>취소</button>
<button type="submit" name="decision" value="approve" class="primary">승인</button>
</div>
</form>
<small>승인하면 위 돌아갈 주소로 한 번 쓰는 코드가 전달됩니다. 이 화면은 범용 비서실이 직접 내려 줍니다.</small>`
  // 양식 제출(POST)은 'self'로만 받고, 승인 뒤 303 리다이렉트도 브라우저가 form-action으로 검사하므로
  // 등록된 돌아갈 주소의 origin만 더 허용한다(없으면 Chrome이 리다이렉트를 막는다).
  const csp = `default-src 'none'; style-src 'unsafe-inline'; form-action 'self' ${redirectOrigin}; frame-ancestors 'none'; base-uri 'none'`
  return page('범용 비서실 - MCP 앱 연결 승인', content, 200, { 'Content-Security-Policy': csp })
}

async function authorizeGet(request: Request, env: Env): Promise<Response> {
  const kv = env.HQ_KV
  const secret = env.CEO_TOKEN
  if (!kv || !secret) return noticePage(503, '지금은 승인할 수 없습니다', '서버 저장소가 연결되지 않았습니다.')
  const now = Date.now()
  const wait = limited(request, now, AUTHORIZE_RATE)
  if (wait) return wait
  const url = new URL(request.url)
  const p = paramsOf((name) => url.searchParams.get(name))
  const checked = await checkAuth(kv, p, now)
  if (checked instanceof Response) return checked
  const loggedIn = (await verifySession(secret, sessionCookie(request), now)) !== null
  const consent = await signConsent(secret, { c: p.client_id, r: p.redirect_uri, k: p.code_challenge, s: checked.scope, t: p.state, e: Math.floor(now / 1000) + CONSENT_TTL })
  return consentPage({ client: checked.client, scope: checked.scope, redirect_uri: p.redirect_uri, consent, loggedIn })
}

async function authorizePost(request: Request, env: Env): Promise<Response> {
  const kv = env.HQ_KV
  const secret = env.CEO_TOKEN
  if (!kv || !secret) return noticePage(503, '지금은 승인할 수 없습니다', '서버 저장소가 연결되지 않았습니다.')
  const now = Date.now()
  // 승인 실패는 토큰 맞히기 시도이므로 로그인(/api/auth/login)과 같은 한도를 함께 쓴다.
  const wait = limited(request, now, LOGIN_RATE)
  if (wait) return wait
  if (!/^application\/x-www-form-urlencoded\b/i.test(request.headers.get('Content-Type') ?? '')) return noticePage(400, '요청이 올바르지 않습니다', '승인 화면의 양식으로만 승인할 수 있습니다.')
  const raw = await request.arrayBuffer()
  if (raw.byteLength > MAX_FORM) return noticePage(413, '요청이 너무 큽니다', '승인 화면을 새로 열어 다시 시도해 주세요.')
  const form = new URLSearchParams(decoder.decode(raw))
  const consent = await verifyConsent(secret, form.get('consent') ?? '', now)
  if (!consent) return noticePage(400, '승인이 만료되었거나 올바르지 않습니다', '승인 화면을 새로 열어 다시 시도해 주세요.')
  const decision = form.get('decision')
  if (decision === 'deny') return redirectTo(consent.r, { error: 'access_denied', error_description: 'The user denied the request', ...(consent.t && { state: consent.t }) }, 303)
  if (decision !== 'approve') return noticePage(400, '요청이 올바르지 않습니다', '승인 또는 취소를 골라 주세요.')
  const client = await clientOf(kv, consent.c, now)
  if (!client) return noticePage(400, '등록되지 않은 앱입니다', '앱 등록이 만료되었습니다. 앱에서 연결을 다시 시작해 주세요.')
  if (!client.redirect_uris.includes(consent.r)) return noticePage(400, '돌아갈 주소가 등록된 주소와 다릅니다', '승인하지 않았습니다.')
  const scope = scopeOf(consent.s, client.scope)
  if (!scope) return noticePage(400, '요청 범위가 올바르지 않습니다', '승인하지 않았습니다.')
  const cookie = await verifySession(secret, sessionCookie(request), now)
  let authed = cookie !== null
  if (!authed) {
    const token = form.get('token') ?? ''
    authed = token.length > 0 && (await sameSecret(token, secret))
  }
  if (!authed) {
    const fresh = await signConsent(secret, consent)
    return new Response(
      (await consentPage({ client, scope, redirect_uri: consent.r, consent: fresh, loggedIn: false, error: '대표 토큰이 맞지 않습니다.' }).text()),
      { status: 401, headers: PAGE_HEADERS },
    )
  }
  // 1회용 authorization code(5분). KV에는 SHA-256 해시만 저장한다.
  const code = randomToken(32)
  await kv.put(CODE_PREFIX + (await sha256Hex(code)), JSON.stringify({ client_id: client.client_id, redirect_uri: consent.r, code_challenge: consent.k, scope, expires_at: now + CODE_TTL * 1000 }), { expirationTtl: CODE_TTL })
  return redirectTo(consent.r, { code, ...(consent.t && { state: consent.t }) }, 303)
}

// ── 토큰 (/oauth/token) ──

const tokenError = (error: string, status = 400, description?: string) => json({ error, ...(description && { error_description: description }) }, status, { Pragma: 'no-cache' })

interface CodeEntry {
  client_id: string
  redirect_uri: string
  code_challenge: string
  scope: string
  expires_at: number
}
const parseCode = (raw: unknown): CodeEntry | null =>
  isRecord(raw) && typeof raw.client_id === 'string' && typeof raw.redirect_uri === 'string' && typeof raw.code_challenge === 'string' && typeof raw.expires_at === 'number'
    ? { client_id: raw.client_id, redirect_uri: raw.redirect_uri, code_challenge: raw.code_challenge, scope: typeof raw.scope === 'string' ? raw.scope : OAUTH_SCOPE, expires_at: raw.expires_at }
    : null

async function token(request: Request, env: Env): Promise<Response> {
  const kv = env.HQ_KV
  const secret = env.CEO_TOKEN
  if (!kv || !secret) return json({ error: 'not_configured' }, 503)
  const now = Date.now()
  const wait = limited(request, now, TOKEN_RATE)
  if (wait) return wait

  let get: (name: string) => string | null
  const type = request.headers.get('Content-Type') ?? ''
  if (/^application\/x-www-form-urlencoded\b/i.test(type)) {
    const raw = await request.arrayBuffer()
    if (raw.byteLength > MAX_FORM) return tokenError('invalid_request', 400, 'request body is too large')
    const form = new URLSearchParams(decoder.decode(raw))
    get = (name) => form.get(name)
  } else if (/^application\/json\b/i.test(type)) {
    const body = await readBody(request, secret, MAX_FORM)
    if (body instanceof Response) return tokenError('invalid_request', 400, 'invalid request body')
    get = (name) => (typeof body[name] === 'string' ? (body[name] as string) : null)
  } else {
    return tokenError('invalid_request', 400, 'Content-Type must be application/x-www-form-urlencoded')
  }

  const grant = get('grant_type') ?? ''
  if (!grant) return tokenError('invalid_request', 400, 'grant_type is required')
  if (grant !== 'authorization_code') return tokenError('unsupported_grant_type', 400)
  const clientId = get('client_id') ?? ''
  const code = get('code') ?? ''
  const redirectUri = get('redirect_uri') ?? ''
  const verifier = get('code_verifier') ?? ''
  if (!clientId || !code || !redirectUri || !verifier) return tokenError('invalid_request', 400, 'client_id, code, redirect_uri and code_verifier are required')

  const client = await clientOf(kv, clientId, now)
  if (!client) return tokenError('invalid_client', 401)
  if (client.token_endpoint_auth_method === 'client_secret_post') {
    const given = get('client_secret') ?? ''
    if (!given || !client.client_secret_hash || !(await sameSecret(await sha256Hex(given), client.client_secret_hash))) return tokenError('invalid_client', 401)
  }
  if (!/^[A-Za-z0-9\-._~]{43,128}$/.test(verifier)) return tokenError('invalid_grant', 400, 'code_verifier is invalid')

  const codeHash = await sha256Hex(code)
  const entry = parseCode(JSON.parse((await kv.get(CODE_PREFIX + codeHash)) ?? 'null'))
  if (!entry) return tokenError('invalid_grant', 400, 'authorization code is invalid or already used')
  // KV는 지우기가 바로 퍼지지 않을 수 있어, 쓴 코드 표시를 따로 남겨 재사용을 거절한다.
  if ((await kv.get(USED_PREFIX + codeHash)) !== null) return tokenError('invalid_grant', 400, 'authorization code was already used')
  if (entry.expires_at <= now) {
    await kv.delete?.(CODE_PREFIX + codeHash)
    return tokenError('invalid_grant', 400, 'authorization code expired')
  }
  if (entry.client_id !== clientId) return tokenError('invalid_grant', 400, 'authorization code does not belong to this client')
  if (entry.redirect_uri !== redirectUri) return tokenError('invalid_grant', 400, 'redirect_uri does not match')
  if (!(await sameSecret(await s256(verifier), entry.code_challenge))) return tokenError('invalid_grant', 400, 'code_verifier does not match code_challenge')
  const scope = scopeOf(entry.scope, client.scope)
  if (!scope) return tokenError('invalid_grant', 400, 'scope is no longer allowed')

  // 1회용 코드 소모: 쓴 표시를 남기고 지운다.
  await kv.put(USED_PREFIX + codeHash, '1', { expirationTtl: CODE_TTL * 2 })
  await kv.delete?.(CODE_PREFIX + codeHash)

  const accessToken = randomToken(32)
  await kv.put(TOKEN_PREFIX + (await tokenHash(secret, accessToken)), JSON.stringify({ client_id: clientId, client_name: client.client_name, scope, issued_at: now, expires_at: now + TOKEN_TTL * 1000 }), { expirationTtl: TOKEN_TTL })
  return json({ access_token: accessToken, token_type: 'Bearer', expires_in: TOKEN_TTL, scope }, 200, { Pragma: 'no-cache' })
}

/** /mcp가 Authorization: Bearer <OAuth 액세스 토큰>을 확인할 때 쓴다. 해시로 찾고, 만료됐으면 null. */
export async function verifyAccessToken(env: Env, token: string, now: number): Promise<{ client_id: string; client_name: string; scope: string } | null> {
  const kv = env.HQ_KV
  const secret = env.CEO_TOKEN
  if (!kv || !secret || !token || token.length > 512) return null
  try {
    const raw = await kv.get(TOKEN_PREFIX + (await tokenHash(secret, token)))
    if (!raw) return null
    const data: unknown = JSON.parse(raw)
    if (!isRecord(data) || typeof data.expires_at !== 'number' || data.expires_at <= now) return null
    return { client_id: String(data.client_id ?? ''), client_name: cleanText(data.client_name, MAX_CLIENT_NAME), scope: typeof data.scope === 'string' ? data.scope : OAUTH_SCOPE }
  } catch {
    return null
  }
}

// ── 라우터 ──

type Route = [path: string, method: string, handle: (request: Request, env: Env) => Promise<Response>]
const ROUTES: Route[] = [
  ['/oauth/register', 'POST', register],
  ['/oauth/authorize', 'GET', authorizeGet],
  ['/oauth/authorize', 'POST', authorizePost],
  ['/oauth/token', 'POST', token],
]

export async function onRequest({ request, env }: { request: Request; env: Env }): Promise<Response> {
  const { origin, pathname } = new URL(request.url)
  const from = request.headers.get('Origin')
  if (from !== null && from !== origin) return json({ error: 'forbidden_origin' }, 403)
  const here = ROUTES.filter(([path]) => path === pathname)
  if (!here.length) return json({ error: 'not_found' }, 404)
  const route = here.find(([, method]) => method === request.method)
  if (!route) return json({ error: 'method_not_allowed' }, 405, { Allow: here.map(([, method]) => method).join(', ') })
  try {
    return await route[2](request, env)
  } catch {
    return json({ error: 'storage_failed' }, 503)
  }
}
