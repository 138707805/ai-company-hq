// Cloudflare Pages Functions. 바인딩 HQ_KV와 비밀값 CEO_TOKEN은 Cloudflare 설정에만 둔다.
import { cleanText, isRecord } from '../../src/logic'
import { OSINT_GROUPS, OSINT_SAMPLE, readOsint } from '../../src/osint'

interface KV {
  get(key: string): Promise<string | null>
  put(key: string, value: string): Promise<void>
}
export interface Env {
  HQ_KV?: KV
  CEO_TOKEN?: string
}

const COMMANDS = 'hq:commands'
const STATE = 'hq:state'
const OSINT = 'hq:osint'
const MAX_BODY = 32 * 1024
const MAX_TEXT = 2000
const MAX_COMMANDS = 200
const RATE = { limit: 30, windowMs: 60_000 }

/** 결재와 지시마다 저장하는 항목. 여기 없는 것은 버린다. */
const FIELDS: Record<string, readonly string[]> = {
  approve: ['projectId', 'name', 'division', 'from', 'to'],
  hold: ['projectId', 'name', 'division', 'from', 'to'],
  instruct: ['projectId', 'name', 'division', 'tool', 'text'],
}

/** `_headers`는 Functions 응답에 붙지 않으므로 여기서 직접 붙인다. */
const json = (body: object, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store',
      'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
      ...headers,
    },
  })

async function read(kv: KV, key: string): Promise<unknown> {
  try {
    return JSON.parse((await kv.get(key)) ?? 'null')
  } catch (error) {
    if (error instanceof SyntaxError) return null // 깨진 값은 없는 것으로 본다.
    throw error
  }
}

/** 두 해시의 모든 바이트를 견줘, 어디까지 맞았는지가 걸린 시간으로 새지 않게 한다. */
async function sameSecret(a: string, b: string) {
  const [x, y] = await Promise.all([a, b].map(async (s) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))))
  return x.reduce((diff, byte, i) => diff | (byte ^ y[i]), 0) === 0
}

// shortcut: 실행 중인 인스턴스 안에서만 센다. KV로 세면 하루 1,000번인 무료 쓰기를 공격자가 써 버린다. 엄격한 한도가 필요하면 Cloudflare Rate Limiting 규칙을 쓴다.
const hits = new Map<string, { since: number; count: number }>()
/** 한도를 넘었으면 기다릴 초를, 아니면 0을 돌려준다. */
function overLimit(ip: string, now: number) {
  for (const [key, hit] of hits) if (now - hit.since >= RATE.windowMs) hits.delete(key)
  const hit = hits.get(ip) ?? { since: now, count: 0 }
  hits.set(ip, { ...hit, count: hit.count + 1 })
  return hit.count >= RATE.limit ? Math.ceil((hit.since + RATE.windowMs - now) / 1000) : 0
}

const rows = (list: unknown, fields: readonly string[]) =>
  (Array.isArray(list) ? list : [])
    .filter(isRecord)
    .slice(0, 100)
    .map((row) => ({ ...Object.fromEntries(fields.map((f) => [f, cleanText(row[f], 200)])), ...(typeof row.progress === 'number' && { progress: row.progress }) }))

async function command(request: Request, env: Env): Promise<Response> {
  const kv = env.HQ_KV
  if (!kv) return json({ configured: false })
  const now = Date.now()
  const wait = overLimit(request.headers.get('CF-Connecting-IP') ?? 'unknown', now)
  if (wait) return json({ error: 'rate_limited' }, 429, { 'Retry-After': String(wait) })
  const token = /^Bearer (.+)$/.exec(request.headers.get('Authorization') ?? '')?.[1]
  if (!env.CEO_TOKEN || !token || !(await sameSecret(token, env.CEO_TOKEN))) return json({ error: 'unauthorized' }, 401)

  if (Number(request.headers.get('Content-Length')) > MAX_BODY) return json({ error: 'body_too_large' }, 413)
  const raw = await request.arrayBuffer()
  if (raw.byteLength > MAX_BODY) return json({ error: 'body_too_large' }, 413)
  let body: unknown
  try {
    body = JSON.parse(new TextDecoder().decode(raw))
  } catch {
    return json({ error: 'invalid_json' }, 400)
  }
  if (!isRecord(body)) return json({ error: 'invalid_json' }, 400)
  const { action, text } = body
  const at = new Date(now).toISOString()

  if (action === 'sync') {
    if (!isRecord(body.state)) return json({ error: 'state_required' }, 400)
    const { active, done, deadlines, tokens } = body.state
    const project = ['id', 'name', 'division', 'status']
    await kv.put(STATE, JSON.stringify({ updatedAt: at, active: rows(active, project), done: rows(done, project), deadlines: rows(deadlines, ['id', 'name', 'deadline']), tokens: cleanText(tokens, 200) }))
    return json({ configured: true, ok: true, updatedAt: at })
  }
  if (typeof action !== 'string' || !Object.hasOwn(FIELDS, action)) return json({ error: 'invalid_action' }, 400)
  if (typeof text === 'string' && text.length > MAX_TEXT) return json({ error: 'text_too_long' }, 400)
  if (!cleanText(action === 'instruct' ? text : body.projectId, 200)) return json({ error: 'missing_field' }, 400)

  const id = crypto.randomUUID()
  const entry = { id, at, action, ...Object.fromEntries(FIELDS[action].map((f) => [f, cleanText(body[f], f === 'text' ? MAX_TEXT : 200)])) }
  const log = await read(kv, COMMANDS)
  // shortcut: KV에는 원자적 추가가 없어 같은 순간에 온 두 건 중 하나가 빠질 수 있다. 여러 사람이 쓰게 되면 D1으로 옮긴다.
  await kv.put(COMMANDS, JSON.stringify([...(Array.isArray(log) ? log : []), entry].slice(-MAX_COMMANDS)))
  return json({ configured: true, ok: true, id })
}

async function state(_: Request, { HQ_KV }: Env) {
  if (!HQ_KV) return json({ configured: false })
  return json({ configured: true, state: await read(HQ_KV, STATE) })
}

async function osint(_: Request, { HQ_KV }: Env) {
  const cached = HQ_KV ? readOsint(await read(HQ_KV, OSINT)) : null
  const configured = Boolean(HQ_KV)
  if (cached) return json({ configured, osint: cached, feeds: OSINT_GROUPS })
  return json({
    configured,
    osint: null,
    message: '피드를 모으는 Workers가 아직 없습니다. 아래 공개 피드를 직접 열거나, sample 모양의 JSON을 KV의 hq:osint에 저장하세요.',
    feeds: OSINT_GROUPS,
    sample: OSINT_SAMPLE,
  })
}

const ROUTES: [path: string, method: string, handle: (request: Request, env: Env) => Promise<Response>][] = [
  ['/api/command', 'POST', command],
  ['/api/state', 'GET', state],
  ['/api/osint', 'GET', osint],
]

export async function onRequest({ request, env }: { request: Request; env: Env }): Promise<Response> {
  const { origin, pathname } = new URL(request.url)
  const from = request.headers.get('Origin')
  if (from !== null && from !== origin) return json({ error: 'forbidden_origin' }, 403)
  const route = ROUTES.find(([path]) => path === pathname)
  if (!route) return json({ error: 'not_found' }, 404)
  const [, method, handle] = route
  if (request.method !== method) return json({ error: 'method_not_allowed' }, 405, { Allow: method })
  try {
    return await handle(request, env)
  } catch {
    return json({ error: 'storage_failed' }, 503) // KV 장애나 무료 한도 초과. 자세한 내용은 응답과 로그에 남기지 않는다.
  }
}
