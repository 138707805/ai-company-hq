import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { version } from '../package.json'
import headers from '../public/_headers?raw'
import swCode from '../public/sw.js?raw'
import App from './App'
import { loginLabel } from './kv'
import { saveKey } from './storage'
import { keepFresh } from './swUpdate'
import { TOKEN, jar, logIn, mockServer } from './test-session'

const T = Date.parse('2027-01-04T09:00:00+09:00')
const DAY = 86_400_000
const LOCAL = '폰에만 저장됨 (서버 미전송)'
const NOTE = '한 번 로그인하면 이 브라우저에서 30일 동안 유지돼요. 토큰은 저장하지 않아요'
const open = (tab: string) => {
  location.hash = `#/${tab}`
  return render(<App />)
}
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
/** 헤더의 버튼. 홈의 보고 카드에도 같은 이름의 버튼이 있다. */
const openPanel = () => fireEvent.click(within(screen.getByRole('banner')).getByRole('button', { name: '명령창 열기' }))
const dialog = () => within(screen.getByRole('dialog'))
const link = () => within(dialog().getByRole('group', { name: '서버 연결' }))
const live = () => within(screen.getByRole('region', { name: '실시간 현황' }))
const authCalls = () => vi.mocked(fetch).mock.calls.filter(([url]) => String(url).startsWith('/api/auth/')).map(([url, init]) => `${init?.method ?? 'GET'} ${url}`)
/** 토큰이 남으면 안 되는 곳을 모두 이은 글 */
const traces = () => JSON.stringify([{ ...localStorage }, { ...sessionStorage }, location.href, document.cookie, document.documentElement.outerHTML])
const ok = () => Response.json({ configured: true, ok: true, id: 'r1', commands: [], state: {} })

beforeEach(() => void vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'], now: T }))

describe('로그인 상태의 복원', () => {
  /** 먼저 로그인해 두고 앱을 닫는다. */
  async function visited() {
    const server = mockServer(async () => ok())
    const { unmount } = open('security')
    await logIn()
    unmount()
    vi.mocked(fetch).mockClear()
    return server
  }

  it('앱을 다시 열면 세션 확인 한 번으로 로그인돼 있고, 토큰을 묻지 않으며 명령창의 잠금도 풀린다', async () => {
    saveKey('commands', [{ id: 'c1', text: '보고서 다듬어 줘', division: 'dev', at: '2027-01-03T23:30:00.000Z', done: false }])
    await visited()
    open('overview')
    expect(await live().findByText('로그인됨 (30일 유지)')).toBeVisible()
    expect(authCalls()).toEqual(['GET /api/auth/session'])
    openPanel()
    expect(link().getByText('서버 연결됨 · 새 지시 바로 전송')).toBeVisible()
    expect(link().getByText('로그인됨 (30일 유지)')).toBeVisible()
    expect(link().getByRole('button', { name: '로그아웃' })).toBeVisible()
    fireEvent.click(await dialog().findByRole('button', { name: '미전송 지시 서버로 보내기' }))
    expect(await dialog().findByText('서버 전송됨 · KV 대기')).toBeVisible()
    expect(document.querySelector('input[type="password"]')).toBeNull()
    expect(screen.queryByText(LOCAL)).toBeNull()
    expect(traces()).not.toContain(TOKEN)
    expect(JSON.stringify([{ ...localStorage }, { ...sessionStorage }])).not.toContain('hq_session')
  })

  it('로그인한 적이 없으면 폰에만 저장한다고 적고, 확인이 실패해도 알리지 않는다', async () => {
    mockServer()
    const { unmount } = open('overview')
    await vi.waitFor(() => expect(authCalls()).toEqual(['GET /api/auth/session']))
    openPanel()
    expect(link().getByText(LOCAL)).toBeVisible()
    expect(link().getByText(NOTE)).toBeVisible()
    expect(link().getByRole('button', { name: '로그인' })).toHaveAttribute('aria-expanded', 'false')
    expect(document.querySelector('.notice')).toBeEmptyDOMElement()
    unmount()
    for (const answer of [() => Promise.reject(new TypeError('failed')), async () => new Response('<html>', { status: 404 }), async () => Response.json({ authenticated: 'yes' })]) {
      const fetched = vi.spyOn(globalThis, 'fetch').mockImplementation(answer)
      fetched.mockClear()
      const view = open('overview')
      await vi.waitFor(() => expect(fetched).toHaveBeenCalledOnce())
      await act(async () => {})
      expect(live().getByLabelText('CEO 토큰')).toBeVisible()
      expect(document.querySelector('.notice')).toBeEmptyDOMElement()
      view.unmount()
    }
  })

  it('오프라인에서 열었다가 연결되면 다시 확인하고, 이미 로그인했으면 묻지 않는다', async () => {
    await visited()
    vi.mocked(fetch).mockRejectedValueOnce(new TypeError('failed'))
    open('security')
    await vi.waitFor(() => expect(authCalls()).toHaveLength(1))
    expect(screen.getByLabelText('CEO 토큰')).toBeVisible()
    fireEvent(window, new Event('online'))
    expect(await screen.findByText('KV 연결됨')).toBeVisible()
    fireEvent(window, new Event('online'))
    expect(authCalls()).toHaveLength(2)
  })

  it('늦게 온 첫 확인은 그사이에 한 로그인을 풀지 않는다', async () => {
    mockServer(async () => ok())
    let answer = (_: Response) => {}
    vi.mocked(fetch).mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)))
    open('security')
    await logIn()
    await act(async () => answer(Response.json({ authenticated: false, version })))
    expect(screen.getByText('KV 연결됨')).toBeVisible()
    expect(screen.getByText('로그인됨 (30일 유지)')).toBeVisible()
  })

  it('남은 기간에 따라 배지의 문구가 달라진다', () => {
    const label = (left: number) => loginLabel(new Date(T + left).toISOString(), T)
    expect([30 * DAY, 30 * DAY - 1, 29 * DAY + 1, 29 * DAY, 12.5 * DAY, DAY, DAY - 1, 0, -1].map(label)).toEqual([
      '로그인됨 (30일 유지)', '로그인됨 (30일 유지)', '로그인됨 (30일 유지)', '로그인됨 (29일 남음)', '로그인됨 (13일 남음)', '로그인됨 (1일 남음)', '로그인됨 (1일 미만 남음)', '로그인됨 (1일 미만 남음)', '로그인됨 (1일 미만 남음)',
    ])
    expect(loginLabel(undefined, T)).toBe('로그인됨 (30일 유지)')
  })
})

describe('로그인과 로그아웃', () => {
  it('명령창의 폼은 POST /api/auth/login으로 한 번만 보내고 입력칸을 비우며, 그 뒤 요청에는 Authorization이 없다', async () => {
    const server = mockServer(async () => ok())
    open('overview')
    openPanel()
    fireEvent.click(link().getByRole('button', { name: '로그인' }))
    const field = link().getByLabelText<HTMLInputElement>('CEO 토큰')
    expect([field.type, field.autocomplete, field.required]).toEqual(['password', 'off', true])
    fireEvent.change(field, { target: { value: TOKEN } })
    expect(document.documentElement.outerHTML).not.toContain(TOKEN)
    fireEvent.submit(field.form!)
    expect(await link().findByText('로그인됨 (30일 유지)')).toBeVisible()
    expect(field.value).toBe('')
    expect(authCalls()).toEqual(['GET /api/auth/session', 'POST /api/auth/login'])
    const [, init] = vi.mocked(fetch).mock.calls.find(([url]) => url === '/api/auth/login')!
    expect([init!.body, init!.headers]).toEqual([JSON.stringify({ token: TOKEN }), { 'Content-Type': 'application/json' }])
    await vi.waitFor(() => expect(server).toHaveBeenCalled())
    for (const [, sent] of server.mock.calls) expect(new Headers(sent?.headers).has('Authorization')).toBe(false)
    expect(jar.cookie).not.toContain(TOKEN)
    expect(traces()).not.toContain(TOKEN)
  })

  it('로그인 시도가 너무 많으면 잠시 막혔다고 알리고, 입력칸은 그대로 둔다', async () => {
    mockServer()
    open('security')
    vi.mocked(fetch).mockImplementationOnce(async () => Response.json({ error: 'rate_limited' }, { status: 429 }))
    const field = screen.getByLabelText<HTMLInputElement>('CEO 토큰')
    fireEvent.change(field, { target: { value: TOKEN } })
    fireEvent.submit(field.form!)
    expect(await screen.findByText(/요청이 많아 잠시 막혔습니다/)).toHaveAttribute('role', 'alert')
    expect([field.value, document.activeElement]).toEqual([TOKEN, field])
    expect(screen.getAllByText(/KV 미연결 · 로컬 모드/)[0]).toBeVisible()
  })

  it.each([
    ['명령창', async () => {
      openPanel()
      fireEvent.click(await link().findByRole('button', { name: '로그아웃' }))
      expect(await link().findByText(LOCAL)).toBeVisible()
      expect(link().getByRole('button', { name: '로그인' })).toBeVisible()
      expect(dialog().getByText('로그아웃했어요. 새 지시는 폰에만 저장돼요')).toBeVisible()
    }],
    ['보안실', async () => {
      click('로그아웃')
      expect(await screen.findByText('로그아웃했습니다')).toBeVisible()
      expect(screen.getByLabelText('CEO 토큰')).toHaveValue('')
    }],
  ])('%s에서 로그아웃하면 쿠키를 지우고 로그인 화면으로 돌아가며, 다시 열어도 로그아웃 상태다', async (_, leave) => {
    mockServer(async () => ok())
    const { unmount } = open('security')
    await logIn()
    expect(jar.cookie).toMatch(/^hq_session=v1\./)
    await leave()
    expect(authCalls().at(-1)).toBe('POST /api/auth/logout')
    expect(jar.cookie).toBe('')
    unmount()
    open('security')
    await vi.waitFor(() => expect(authCalls().at(-1)).toBe('GET /api/auth/session'))
    await act(async () => {})
    expect(screen.getByLabelText('CEO 토큰')).toBeVisible()
  })

  it('로그아웃을 보내지 못하면 쿠키가 남아 있으므로 로그인한 상태로 두고 까닭을 적는다', async () => {
    mockServer(async () => ok())
    open('security')
    await logIn()
    vi.mocked(fetch).mockRejectedValueOnce(new TypeError('failed'))
    click('로그아웃')
    expect(await screen.findByText(/^로그아웃하지 못했습니다/)).toHaveAttribute('role', 'alert')
    expect(screen.getByText('로그인됨 (30일 유지)')).toBeVisible()
  })

  it('개요에서 로그아웃하면 실시간 연결도 끊고, 로그인만으로는 연결을 켜지 않는다', async () => {
    const server = mockServer(async (url) => (url === '/api/live' ? Response.json({ rev: 1, at: new Date(T).toISOString(), full: true, items: [], agents: [], events: [], runs: [] }) : ok()))
    open('overview')
    fireEvent.change(live().getByLabelText('CEO 토큰'), { target: { value: TOKEN } })
    fireEvent.click(live().getByRole('button', { name: '연결' }))
    await vi.waitFor(() => expect(server.mock.calls.filter(([url]) => url === '/api/live').length).toBeGreaterThan(0))
    expect(live().queryByLabelText('CEO 토큰')).toBeNull()
    fireEvent.click(live().getByRole('button', { name: '로그아웃' }))
    expect(await live().findByLabelText('CEO 토큰')).toBeVisible()
    server.mockClear()
    await act(() => vi.advanceTimersByTimeAsync(60_000))
    expect(server).not.toHaveBeenCalled()
  })
})

describe('버전 배지와 새 버전 알림', () => {
  it('헤더와 명령창, 저장 안내에 같은 버전을 적는다', () => {
    mockServer()
    open('overview')
    expect(version).toBe('2.17.0')
    expect(screen.getByTestId('app-version')).toHaveTextContent('v2.17.0')
    expect(screen.getByTestId('app-version').closest('header .brand')).not.toBeNull()
    openPanel()
    expect(dialog().getByRole('img', { name: '앱 버전 v2.17.0' })).toHaveTextContent('v2.17.0')
    expect(document.querySelector('footer summary')).toHaveTextContent('v2.17.0')
  })

  it('서버의 버전이 다르면 알리고, 새로고침은 버튼을 눌러야 한다', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ authenticated: false, version: '9.9.9' }))
    const reload = vi.fn()
    open('overview')
    expect(await screen.findByText('새 버전 v9.9.9가 있어요')).toBeVisible()
    vi.stubGlobal('location', { reload })
    click('새로고침')
    vi.unstubAllGlobals()
    expect(reload).toHaveBeenCalledOnce()
    click('알림 닫기')
    expect(screen.queryByText(/^새 버전 v/)).toBeNull()
  })

  it('버전이 같으면 알리지 않는다', async () => {
    mockServer()
    open('overview')
    await vi.waitFor(() => expect(authCalls()).toHaveLength(1))
    await act(async () => {})
    expect(screen.queryByText(/^새 버전 v/)).toBeNull()
  })
})

describe('캐시 정책', () => {
  it('화면과 서비스 워커는 저장하지 않게 하고, 이름에 해시가 있는 파일만 오래 둔다', () => {
    const rules = Object.fromEntries(headers.trim().split(/\n\n/).map((block) => [block.split('\n')[0], block.split('\n').slice(1).map((l) => l.trim())]))
    const fresh = ['Cache-Control: no-cache, no-store, must-revalidate']
    expect(rules).toMatchObject({
      '/': fresh, '/index.html': fresh, '/sw.js': fresh,
      '/manifest.webmanifest': ['Cache-Control: no-cache'],
      '/assets/*': ['Cache-Control: public, max-age=31536000, immutable'],
      '/icons/*': ['Cache-Control: public, max-age=86400'], '/favicon.svg': ['Cache-Control: public, max-age=86400'],
    })
    expect(rules['/*'].join()).not.toContain('Cache-Control') // 겹치면 값이 이어 붙으므로 전체 규칙에는 두지 않는다.
    expect(rules['/*']).toHaveLength(6)
  })
})

describe('서비스 워커(public/sw.js)', () => {
  type Listener = (event: object) => void
  const ORIGIN = 'https://hq.example'
  let on: Record<string, Listener>
  let stores: Map<string, Map<string, Response>>
  let net: ReturnType<typeof vi.fn<(request: { url: string }, init?: RequestInit) => Promise<Response>>>
  const self = { location: { origin: ORIGIN }, addEventListener: (type: string, f: Listener) => void (on[type] = f), skipWaiting: vi.fn(), clients: { claim: vi.fn(async () => {}) } }
  const page = (text: string, type = 'text/html; charset=utf-8', status = 200) => new Response(text, { status, headers: { 'Content-Type': type } })
  const keyOf = (key: string | { url: string }) => (typeof key === 'string' ? ORIGIN + key : key.url)

  beforeEach(() => {
    on = {}
    stores = new Map()
    net = vi.fn(async () => page('새 화면'))
    self.skipWaiting.mockClear()
    self.clients.claim.mockClear()
    const caches = {
      keys: async () => [...stores.keys()],
      delete: async (name: string) => stores.delete(name),
      open: async (name: string) => ({ put: async (key: string | { url: string }, response: Response) => void stores.set(name, (stores.get(name) ?? new Map()).set(keyOf(key), response)) }),
      match: async (key: string | { url: string }) => [...stores.values()].map((s) => s.get(keyOf(key))?.clone()).find(Boolean),
    }
    new Function('self', 'caches', 'fetch', swCode)(self, caches, net)
  })

  /** 이벤트를 보내고, 워커가 미룬 일까지 기다린다. */
  async function send(type: string, extra: object = {}) {
    const waits: Promise<unknown>[] = []
    let answer: Promise<Response> | undefined
    on[type]({ waitUntil: (p: Promise<unknown>) => waits.push(p), respondWith: (p: Promise<Response>) => (answer = p), ...extra })
    const response = await answer
    await Promise.all(waits)
    return response
  }
  const get = (path: string, { mode = 'no-cors', method = 'GET' } = {}) => send('fetch', { request: { url: path.startsWith('/') ? ORIGIN + path : path, mode, method } })
  const shell = () => stores.get(`hq-shell-${version}`)

  it('버전은 앱과 같고, 바로 넘겨받으며, 옛 hq- 캐시만 지운다', async () => {
    for (const name of ['hq-shell-2.13.0', 'hq-old', `hq-shell-${version}`, 'other']) stores.set(name, new Map())
    await send('install')
    expect(self.skipWaiting).toHaveBeenCalledOnce()
    await send('activate')
    expect([...stores.keys()]).toEqual([`hq-shell-${version}`, 'other'])
    expect(self.clients.claim).toHaveBeenCalledOnce()
    const postMessage = vi.fn()
    await send('message', { data: { type: 'VERSION' }, ports: [{ postMessage }] })
    expect(postMessage).toHaveBeenCalledWith({ type: 'VERSION', version })
    await send('message', { data: { type: 'SKIP_WAITING' }, ports: [] })
    expect(self.skipWaiting).toHaveBeenCalledTimes(2)
    await send('message', { data: null, ports: [] })
  })

  it('화면은 저장한 것이 있어도 서버에서 먼저 받고, 오프라인일 때만 저장한 것을 연다', async () => {
    expect(await (await get('/', { mode: 'navigate' }))!.text()).toBe('새 화면')
    expect(net).toHaveBeenLastCalledWith(expect.objectContaining({ url: `${ORIGIN}/` }), { cache: 'no-store' })
    expect([...shell()!.keys()]).toEqual([`${ORIGIN}/index.html`])
    net.mockResolvedValueOnce(page('더 새 화면'))
    expect(await (await get('/', { mode: 'navigate' }))!.text()).toBe('더 새 화면')
    net.mockResolvedValueOnce(page('서버 오류', 'text/html', 500))
    expect((await get('/', { mode: 'navigate' }))!.status).toBe(500) // 오류 화면은 저장하지 않는다.
    net.mockRejectedValue(new TypeError('failed'))
    expect(await (await get('/?source=pwa', { mode: 'navigate' }))!.text()).toBe('더 새 화면')
    stores.clear()
    await expect(get('/', { mode: 'navigate' })).rejects.toThrow('failed')
  })

  it('해시가 붙은 파일은 저장한 것을 먼저 쓰고, 파일 자리에 온 HTML은 저장하지 않는다', async () => {
    net.mockImplementation(async () => page('js', 'text/javascript'))
    await get('/assets/index-abc.js')
    expect(await (await get('/assets/index-abc.js'))!.text()).toBe('js')
    expect(net).toHaveBeenCalledOnce()
    net.mockImplementation(async () => page('없는 파일 대신 온 화면'))
    await get('/assets/gone.js')
    expect([...shell()!.keys()]).toEqual([`${ORIGIN}/assets/index-abc.js`])
  })

  it('아이콘과 매니페스트는 서버에서 먼저 받고, 안 되면 저장한 것을 쓴다', async () => {
    for (const path of ['/manifest.webmanifest', '/icons/icon-192.png', '/favicon.svg']) {
      net.mockResolvedValueOnce(page(path, 'image/any'))
      await get(path)
      net.mockRejectedValueOnce(new TypeError('failed'))
      expect(await (await get(path))!.text()).toBe(path)
    }
  })

  it('/api와 다른 주소, GET이 아닌 요청은 건드리지 않는다', async () => {
    for (const [path, init] of [['/api/auth/session'], ['/api/state'], ['https://other.example/a.js'], ['/robots.txt'], ['/assets/a.js', { method: 'POST' }], ['/api/live', { mode: 'navigate' }]] as const) expect(await get(path, init), path).toBeUndefined()
    expect(net).not.toHaveBeenCalled()
  })
})

describe('새 버전으로 자동 갱신(keepFresh)', () => {
  const reload = vi.fn()
  const setup = (controller: object | null, waiting: object | null = null) => {
    const registration = Object.assign(new EventTarget(), { waiting, installing: null as unknown, update: vi.fn(async () => {}) })
    const serviceWorker = Object.assign(new EventTarget(), { controller, register: vi.fn(async (..._: unknown[]) => registration) })
    vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { serviceWorker }))
    vi.stubGlobal('location', { reload })
    return { registration, serviceWorker }
  }
  beforeEach(() => void reload.mockClear())
  afterEach(() => void vi.unstubAllGlobals())

  it('sw.js를 캐시 없이 등록하고, 열 때와 화면이 다시 보일 때 새 버전을 찾는다', async () => {
    const { registration, serviceWorker } = setup(null)
    await keepFresh()
    expect(serviceWorker.register).toHaveBeenCalledWith('/sw.js', { scope: '/', updateViaCache: 'none' })
    expect(registration.update).toHaveBeenCalledTimes(1)
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
    fireEvent(document, new Event('visibilitychange'))
    expect(registration.update).toHaveBeenCalledTimes(1)
    hidden.mockReturnValue(false)
    registration.update.mockRejectedValueOnce(new TypeError('failed'))
    fireEvent(document, new Event('visibilitychange'))
    expect(registration.update).toHaveBeenCalledTimes(2)
  })

  it('처음 설치한 워커가 맡을 때는 새로고침하지 않고, 새 버전이 맡으면 한 번만 한다', async () => {
    const first = setup(null).serviceWorker
    await keepFresh()
    first.dispatchEvent(new Event('controllerchange'))
    expect(reload).not.toHaveBeenCalled()
    first.dispatchEvent(new Event('controllerchange')) // 열어 둔 탭에 다음 버전이 왔다.
    first.dispatchEvent(new Event('controllerchange'))
    expect(reload).toHaveBeenCalledTimes(1)
    const again = setup({}).serviceWorker
    await keepFresh()
    again.dispatchEvent(new Event('controllerchange'))
    expect(reload).toHaveBeenCalledTimes(2)
  })

  it('기다리는 워커에는 바로 넘겨받으라고 알린다', async () => {
    const waiting = { postMessage: vi.fn() }
    const { registration } = setup({}, waiting)
    await keepFresh()
    expect(waiting.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' })
    const worker = Object.assign(new EventTarget(), { state: 'installing', postMessage: vi.fn() })
    registration.installing = worker
    registration.dispatchEvent(new Event('updatefound'))
    worker.dispatchEvent(new Event('statechange'))
    expect(worker.postMessage).not.toHaveBeenCalled()
    worker.state = 'installed'
    worker.dispatchEvent(new Event('statechange'))
    expect(worker.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' })
  })

  it('등록이 막혔거나 지원하지 않으면 조용히 넘어간다', async () => {
    const { serviceWorker } = setup(null)
    serviceWorker.register.mockRejectedValueOnce(new Error('blocked'))
    await expect(keepFresh()).resolves.toBeUndefined()
    vi.stubGlobal('navigator', {})
    await expect(keepFresh()).resolves.toBeUndefined()
  })
})
