// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MEDIA, MEDIA_PATH, driveFileId, mediaById, posterOf, streamUrl } from '../../src/media'
import { onRequest } from './artifact/media'
import { signSession, type Env } from './hq'

const ORIGIN = 'https://hq.example'
const SECRET = 'test-only-value'
const DRIVE_ID = '1Kpqw_uZEaUKfhzuoUqdLf0znS4sN1xp8'
const SIZE = MEDIA[DRIVE_ID].sizeBytes
let ip = 0
afterEach(() => vi.unstubAllGlobals())

const env: Env = { CEO_TOKEN: SECRET }
const cookie = async () => ({ Cookie: `hq_session=${(await signSession(SECRET, Date.now())).value}` })
const call = (init: RequestInit = {}, on = env) => onRequest({ request: new Request(`${ORIGIN}${MEDIA_PATH}?id=${DRIVE_ID}`, { ...init, headers: { 'CF-Connecting-IP': `192.0.2.${++ip}`, ...init.headers } }), env: on })

describe('허용 목록(src/media.ts)', () => {
  it('기존 hq:commands의 Google Drive 영상 주소를 같은 사이트 스트림 주소로 바꾼다', () => {
    expect(driveFileId(`https://drive.google.com/file/d/${DRIVE_ID}/view`)).toBe(DRIVE_ID)
    expect(streamUrl(`https://drive.google.com/file/d/${DRIVE_ID}/view`)).toBe(`${MEDIA_PATH}?id=${DRIVE_ID}`)
    expect(streamUrl(`https://drive.google.com/uc?export=download&id=${DRIVE_ID}`)).toBe(`${MEDIA_PATH}?id=${DRIVE_ID}`)
    expect(streamUrl(`${MEDIA_PATH}?id=${DRIVE_ID}`)).toBe(`${MEDIA_PATH}?id=${DRIVE_ID}`)
    expect(streamUrl('https://drive.google.com/file/d/다른파일/view')).toBeNull()
    expect(streamUrl(`https://evil.example/file/d/${DRIVE_ID}`)).toBeNull()
    expect(mediaById('__proto__')).toBeNull()
    expect(mediaById('constructor')).toBeNull()
    expect(posterOf(`https://drive.google.com/file/d/${DRIVE_ID}/view`)).toBe('/media/nk-missile-brief-20261227-poster.jpg')
    expect(mediaById(DRIVE_ID)?.mime).toBe('video/mp4')
  })
})

describe('GET /api/artifact/media — 같은 사이트 영상 스트림', () => {
  it('로그인(CEO 토큰·30일 쿠키) 없이는 401, 모르는 파일은 404, 다른 메서드는 405', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(new Uint8Array(8), { status: 200, headers: { 'Content-Type': 'video/mp4' } })))
    expect((await call()).status).toBe(401)
    expect((await call({ headers: { Authorization: 'Bearer wrong' } })).status).toBe(401)
    expect((await call({ headers: { Authorization: `Bearer ${SECRET}` } })).status).toBe(200)
    expect((await call({ headers: await cookie() })).status).toBe(200)
    const unknown = await onRequest({ request: new Request(`${ORIGIN}${MEDIA_PATH}?id=nope`, { headers: await cookie() }), env })
    expect([unknown.status, (await unknown.json()).error]).toEqual([404, 'unknown_media'])
    const proto = await onRequest({ request: new Request(`${ORIGIN}${MEDIA_PATH}?id=__proto__`, { headers: await cookie() }), env })
    expect(proto.status).toBe(404)
    const post = await call({ method: 'POST', headers: await cookie() })
    expect([post.status, post.headers.get('Allow')]).toEqual([405, 'GET, HEAD'])
  })

  it('Range: bytes=0-1023 → 206 · Content-Type: video/mp4 · Content-Range를 그대로 흘려보낸다', async () => {
    const upstream = new Response(new Uint8Array(1024), {
      status: 206,
      headers: { 'Content-Type': 'video/mp4', 'Content-Length': '1024', 'Content-Range': `bytes 0-1023/${SIZE}` },
    })
    const fetchMock = vi.fn(async () => upstream)
    vi.stubGlobal('fetch', fetchMock)
    const response = await call({ headers: { ...(await cookie()), Range: 'bytes=0-1023' } })
    expect(response.status).toBe(206)
    expect(response.headers.get('Content-Type')).toBe('video/mp4')
    expect(response.headers.get('Accept-Ranges')).toBe('bytes')
    expect(response.headers.get('Content-Length')).toBe('1024')
    expect(response.headers.get('Content-Range')).toBe(`bytes 0-1023/${SIZE}`)
    expect(new Uint8Array(await response.arrayBuffer()).byteLength).toBe(1024)
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    const sent = init.headers as Record<string, string>
    expect(url).toBe(`https://drive.usercontent.google.com/download?id=${DRIVE_ID}&export=download`)
    expect([sent['Range'], sent['User-Agent'], init.redirect]).toEqual(['bytes=0-1023', 'beomyong-watcher/1.0', 'follow'])
  })

  it('Drive가 200 전체 파일을 주면 그 응답에서 범위만 잘라 206으로 준다', async () => {
    const full = Uint8Array.from({ length: 16 }, (_, i) => i)
    vi.stubGlobal('fetch', vi.fn(async () => new Response(full, { status: 200, headers: { 'Content-Type': 'video/mp4' } })))
    const response = await call({ headers: { ...(await cookie()), Range: 'bytes=2-5' } })
    expect(response.status).toBe(206)
    expect(response.headers.get('Content-Range')).toBe('bytes 2-5/16')
    expect([...new Uint8Array(await response.arrayBuffer())]).toEqual([2, 3, 4, 5])
  })

  it('Range 없이 부르면 200 · video/mp4 전체를 준다', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(new Uint8Array(8), { status: 200, headers: { 'Content-Type': 'video/mp4', 'Content-Length': '8' } })))
    const response = await call({ headers: await cookie() })
    expect(response.status).toBe(200)
    expect([response.headers.get('Content-Type'), response.headers.get('Content-Length')]).toEqual(['video/mp4', '8'])
  })

  it('Drive가 HTML 경고·차단 페이지를 주면 성공으로 보지 않고 502를 돌려준다', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<html>이 콘텐츠는 차단되어 있습니다</html>', { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } })))
    const response = await call({ headers: await cookie() })
    expect([response.status, (await response.json()).error]).toEqual([502, 'upstream_unavailable'])
  })

  it('잘못된 Range는 416, 잘못된 시도(파일 없음)는 502로 거절한다', async () => {
    const bad = await call({ headers: { ...(await cookie()), Range: 'bytes=abc' } })
    expect([bad.status, bad.headers.get('Content-Range')]).toEqual([416, `bytes */${SIZE}`])
    const tooFar = await call({ headers: { ...(await cookie()), Range: `bytes=${SIZE + 10}-` } })
    expect(tooFar.status).toBe(416)
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new Error('network'))))
    const down = await call({ headers: await cookie() })
    expect([down.status, (await down.json()).error]).toEqual([502, 'upstream_unavailable'])
  })

  it('HEAD는 본문 없이 200과 길이를 준다', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 200, headers: { 'Content-Type': 'video/mp4' } })))
    const response = await call({ method: 'HEAD', headers: await cookie() })
    expect(response.status).toBe(200)
    expect(response.headers.get('Content-Length')).toBe(String(SIZE))
    expect(await response.text()).toBe('')
  })
})
