// 결과물 파일 보관함(R2 선택 바인딩 HQ_FILES)에서 파일을 꺼내 준다. 로그인한 대표에게만 주고, 바인딩이 없으면 이 주소만 닫힌다.
// 파일은 https 결과물 주소로도 충분히 보여 줄 수 있으므로, R2는 무료 한도 안에서만 쓴다.
import { identify, json, type Env, type R2ObjectBody } from '../hq'

const KEY = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,200}$/
const DEFAULT_TYPE = 'application/octet-stream'

/** `bytes=시작-끝` 범위 하나만 받는다. 영상은 브라우저가 일부만 먼저 받는다. */
function byteRange(header: string | null, size: number) {
  const found = /^bytes=(\d*)-(\d*)$/.exec(header ?? '')
  if (!found || (!found[1] && !found[2])) return null
  const [start, end] = found[1] ? [Number(found[1]), found[2] ? Number(found[2]) : size - 1] : [Math.max(0, size - Number(found[2])), size - 1]
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start >= size) return null
  return { start, end: Math.min(end, size - 1) }
}

const headers = (type: string, extra: Record<string, string> = {}) => ({
  'Content-Type': type,
  'X-Content-Type-Options': 'nosniff',
  'Cache-Control': 'private, max-age=3600',
  'Accept-Ranges': 'bytes',
  ...extra,
})

async function file(request: Request, env: Env): Promise<Response> {
  const bucket = env.HQ_FILES
  if (!bucket) return json({ error: 'files_not_configured' }, 404)
  if (!env.CEO_TOKEN || !(await identify(request, env, Date.now()))) return json({ error: 'unauthorized' }, 401)
  let key: string
  try {
    key = decodeURIComponent(new URL(request.url).pathname.slice('/api/files/'.length))
  } catch {
    return json({ error: 'invalid_key' }, 400)
  }
  if (!KEY.test(key) || key.includes('..') || key.includes('//')) return json({ error: 'invalid_key' }, 400)
  if (request.method === 'HEAD') {
    const meta = await bucket.head(key)
    if (!meta) return json({ error: 'not_found' }, 404)
    return new Response(null, { status: 200, headers: headers(meta.httpMetadata?.contentType || DEFAULT_TYPE, { 'Content-Length': String(meta.size) }) })
  }
  const meta = await bucket.head(key)
  if (!meta) return json({ error: 'not_found' }, 404)
  const type = meta.httpMetadata?.contentType || DEFAULT_TYPE
  const range = byteRange(request.headers.get('Range'), meta.size)
  if (request.headers.has('Range') && !range) return new Response(null, { status: 416, headers: headers(type, { 'Content-Range': `bytes */${meta.size}` }) })
  let object: R2ObjectBody | null
  try {
    object = await bucket.get(key, range ? { range: { offset: range.start, length: range.end - range.start + 1 } } : undefined)
  } catch {
    return json({ error: 'storage_failed' }, 503)
  }
  if (!object) return json({ error: 'not_found' }, 404)
  if (range) {
    return new Response(object.body, { status: 206, headers: headers(type, { 'Content-Length': String(range.end - range.start + 1), 'Content-Range': `bytes ${range.start}-${range.end}/${meta.size}` }) })
  }
  return new Response(object.body, { status: 200, headers: headers(type, { 'Content-Length': String(meta.size) }) })
}

export const onRequest = async ({ request, env }: { request: Request; env: Env }) => {
  if (!new URL(request.url).pathname.startsWith('/api/files/')) return json({ error: 'not_found' }, 404)
  if (request.method !== 'GET' && request.method !== 'HEAD') return json({ error: 'method_not_allowed' }, 405, { Allow: 'GET, HEAD' })
  try {
    return await file(request, env)
  } catch {
    return json({ error: 'storage_failed' }, 503)
  }
}
