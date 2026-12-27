// 결과물 영상 스트리밍. 모바일 Chrome에서 Google Drive 미리보기 틀(iframe)이 차단되는 문제를 없애려고,
// 허용 목록(scr/media)에 있는 영상만 같은 사이트 주소로 흘려보낸다. 네이티브 <video>가 HTTP Range(206)로 읽는다.
// 로그인한 대표(CEO 토큰 또는 30일 세션 쿠키)에게만 준다. 영상 요청은 브라우저가 같은 사이트 쿠키를 함께 보낸다.
import { identify, json, type Env } from '../hq'
import { MEDIA_PATH, mediaById } from '../../../src/media'

/** Drive가 아니라 이 서버가 먼저 받는 상한. 영상 첫 조각(Range)은 금방 온다. */
const UPSTREAM = 'https://drive.usercontent.google.com/download'
/** pages.dev는 이름(User-Agent) 없는 요청을 막을 수 있다. */
const UA = 'beomyong-watcher/1.0'
const RANGE = /^bytes=(\d*)-(\d*)$/

const headers = (type: string, extra: Record<string, string> = {}) => ({
  'Content-Type': type,
  'X-Content-Type-Options': 'nosniff',
  'Cache-Control': 'private, max-age=3600',
  'Accept-Ranges': 'bytes',
  ...extra,
})

/** `bytes=시작-끝` 범위 하나만 읽는다. 전체 길이를 알면 빠진 끝을 채운다. */
export function byteRange(header: string | null, size: number): { start: number; end: number } | null {
  const found = RANGE.exec(header ?? '')
  if (!found || (!found[1] && !found[2])) return null
  const [start, end] = found[1] ? [Number(found[1]), found[2] ? Number(found[2]) : size - 1] : [Math.max(0, size - Number(found[2])), size - 1]
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end < start || start >= size) return null
  return { start, end: Math.min(end, size - 1) }
}

async function media(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url)
  if (url.pathname !== MEDIA_PATH) return json({ error: 'not_found' }, 404)
  if (request.method !== 'GET' && request.method !== 'HEAD') return json({ error: 'method_not_allowed' }, 405, { Allow: 'GET, HEAD' })
  if (!env.CEO_TOKEN || !(await identify(request, env, Date.now()))) return json({ error: 'unauthorized' }, 401)
  const item = mediaById(url.searchParams.get('id'))
  if (!item) return json({ error: 'unknown_media' }, 404)

  const rangeHeader = request.headers.get('Range')
  const range = rangeHeader ? byteRange(rangeHeader, item.sizeBytes) : null
  if (rangeHeader && !range) return new Response(null, { status: 416, headers: headers(item.mime, { 'Content-Range': `bytes */${item.sizeBytes}` }) })

  const target = `${UPSTREAM}?id=${encodeURIComponent(item.driveId)}&export=download`
  let upstream: Response
  try {
    upstream = await fetch(target, {
      method: request.method,
      headers: { 'User-Agent': UA, ...(rangeHeader && { Range: rangeHeader }) },
      redirect: 'follow',
    })
  } catch {
    return json({ error: 'upstream_unavailable' }, 502)
  }
  const type = upstream.headers.get('Content-Type') ?? ''
  // Drive 바이러스 경고·차단·로그인 HTML이 내려오면 성공으로 보지 않는다.
  if (!upstream.ok || !type.toLowerCase().startsWith('video/')) {
    upstream.body?.cancel?.().catch(() => {})
    return json({ error: 'upstream_unavailable', status: upstream.status }, 502)
  }
  if (request.method === 'HEAD') {
    upstream.body?.cancel?.().catch(() => {})
    return new Response(null, { status: 200, headers: headers(item.mime, { 'Content-Length': String(item.sizeBytes) }) })
  }
  if (range) {
    if (upstream.status === 206) {
      return new Response(upstream.body, {
        status: 206,
        headers: headers(item.mime, {
          'Content-Length': String(range.end - range.start + 1),
          'Content-Range': upstream.headers.get('Content-Range') ?? `bytes ${range.start}-${range.end}/${item.sizeBytes}`,
        }),
      })
    }
    // Drive가 범위를 무시하고 전체를 준 경우에는 여기서 잘라 낸다. 파일은 7.8MB로 작아 메모리에 올려도 된다.
    const full = new Uint8Array(await upstream.arrayBuffer())
    const chunk = full.slice(range.start, Math.min(range.end + 1, full.byteLength))
    if (!chunk.byteLength) return new Response(null, { status: 416, headers: headers(item.mime, { 'Content-Range': `bytes */${full.byteLength}` }) })
    return new Response(chunk, {
      status: 206,
      headers: headers(item.mime, {
        'Content-Length': String(chunk.byteLength),
        'Content-Range': `bytes ${range.start}-${range.start + chunk.byteLength - 1}/${full.byteLength}`,
      }),
    })
  }
  return new Response(upstream.body, {
    status: 200,
    headers: headers(item.mime, { 'Content-Length': upstream.headers.get('Content-Length') ?? String(item.sizeBytes) }),
  })
}

export const onRequest = async ({ request, env }: { request: Request; env: Env }): Promise<Response> => {
  try {
    return await media(request, env)
  } catch {
    return json({ error: 'storage_failed' }, 503)
  }
}
