// 화면은 늘 서버에서 먼저 받고, 오프라인일 때만 저장해 둔 것을 연다. /api는 건드리지 않는다.
// 이 버전은 package.json과 함께 올린다. 파일이 바뀌어야 브라우저가 새 워커를 설치하고 옛 캐시를 지운다.
const VERSION = '2.14.0'
const CACHE = `hq-shell-${VERSION}`

self.addEventListener('install', () => self.skipWaiting())

self.addEventListener('activate', (event) => {
  const clean = async () => {
    const old = (await caches.keys()).filter((name) => name.startsWith('hq-') && name !== CACHE)
    await Promise.all(old.map((name) => caches.delete(name)))
  }
  event.waitUntil(clean().catch(() => {}).then(() => self.clients.claim()))
})

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting()
  if (event.data?.type === 'VERSION') (event.ports[0] ?? event.source).postMessage({ type: 'VERSION', version: VERSION })
})

const isHtml = (response) => (response.headers.get('Content-Type') ?? '').includes('text/html')

/** 응답을 저장한다. 저장 공간이 없어도 화면은 그대로 열린다. */
function keep(event, key, response) {
  const copy = response.clone()
  event.waitUntil(caches.open(CACHE).then((cache) => cache.put(key, copy)).catch(() => {}))
}

async function networkFirst(event, key, init) {
  try {
    const response = await fetch(event.request, init)
    if (response.ok && isHtml(response) === (key === '/index.html')) keep(event, key, response)
    return response
  } catch (error) {
    const saved = await caches.match(key).catch(() => undefined)
    if (saved) return saved
    throw error
  }
}

async function cacheFirst(event) {
  const saved = await caches.match(event.request).catch(() => undefined)
  if (saved) return saved
  const response = await fetch(event.request)
  // 없는 파일을 물으면 호스팅이 index.html을 줄 수 있다. 그것을 스크립트 자리에 저장하면 화면이 계속 깨진다.
  if (response.ok && !isHtml(response)) keep(event, event.request, response)
  return response
}

self.addEventListener('fetch', (event) => {
  const { request } = event
  const { origin, pathname } = new URL(request.url)
  if (request.method !== 'GET' || origin !== self.location.origin || pathname.startsWith('/api/')) return
  if (request.mode === 'navigate') event.respondWith(networkFirst(event, '/index.html', { cache: 'no-store' }))
  else if (pathname.startsWith('/assets/')) event.respondWith(cacheFirst(event))
  else if (pathname === '/manifest.webmanifest' || pathname === '/favicon.svg' || pathname.startsWith('/icons/')) event.respondWith(networkFirst(event, request))
})
