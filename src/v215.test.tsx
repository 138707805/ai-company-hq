import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { signSession } from '../functions/api/hq'
import swCode from '../public/sw.js?raw'
import App from './App'
import { UNITS } from './data'
import { DISPATCH } from './dispatch'
import { agenda, countDueSoon } from './ops'
import { DEFAULTS, saveKey } from './storage'
import { TOKEN, jar, logIn, mockServer } from './test-session'
import { toBase64Url } from './webpush'

const INTEL_TOOL = 'Claude (Opus 5.6 엑스트라 · 심층 공개출처 종합 분석) + RSS · Cloudflare Workers AI · Gemini'
const MEDIA_TOOL = '클로드 코드 (기획·모션그래픽·ffmpeg 편집 조립) + 내장 AI·Google Flow (클립·음성·음악 생성)'
const GUIDE = 'Android Chrome은 바로 켤 수 있어요. iPhone·iPad는 Safari 공유 → 홈 화면에 추가로 설치한 뒤 홈 화면의 범용 비서실에서 켜야 알림이 와요. 브라우저 알림 권한을 허용해야 도착해요.'
const open = (tab: string) => {
  location.hash = `#/${tab}`
  return render(<App />)
}
const day = () => within(screen.getByRole('region', { name: '최근 보고' }))
const push = () => within(screen.getByRole('region', { name: 'BY 알림 (Web Push)' }))
const jobs = () => day().getAllByRole('listitem').map((li) => li.textContent)
/** 로그인한 브라우저에서 연다. */
async function openSigned(tab: string) {
  jar.cookie = `hq_session=${(await signSession(TOKEN, Date.now())).value}`
  return open(tab)
}
const job = (id: string, more: object = {}) => ({ id, action: 'instruct', at: '2026-12-27T01:23:00.000Z', text: `지시 ${id}`, status: 'done', ...more })

describe('홈 맨 위의 비서실 보고', () => {
  let commands: unknown[]
  let answer: () => Response
  const server = () => mockServer(undefined, undefined, (url) => (url.startsWith('/api/push/') ? Response.json({ configured: true, count: 0 }) : answer()))
  const asked = () => vi.mocked(fetch).mock.calls.filter(([url]) => url === '/api/commands?action=instruct&limit=5')
  beforeEach(() => {
    commands = []
    answer = () => Response.json({ configured: true, commands })
  })

  it('상황판 제목 아래에 한 줄씩 있고, 로그인 전에는 로그인 안내만 보이며 서버를 부르지 않는다', async () => {
    server()
    open('overview')
    await act(async () => {})
    const title = screen.getAllByRole('heading', { level: 2 })[0]
    const card = screen.getByRole('region', { name: '최근 보고' })
    expect(title).toHaveTextContent('상황판')
    expect(card.previousElementSibling).toBe(screen.getByRole('group', { name: '상황판 숫자 칩' }))
    expect(card).toHaveClass('day')
    expect(day().getByRole('heading', { level: 3, name: '최근 보고' })).toBeVisible()
    expect(day().getByText('로그인하면 서버가 처리한 최근 보고를 여기에 보여 드려요.')).toBeVisible()
    expect(day().getByRole('link', { name: '로그인' })).toHaveAttribute('href', '#/security')
    expect(day().queryByRole('button', { name: '새로고침' })).toBeNull()
    expect(vi.mocked(fetch).mock.calls.map(([url]) => url)).toEqual(['/api/auth/session'])
  })

  it('숫자 칩은 결재 대기와 D-7 이내를 같은 자료에서 세고, 화면에는 중복 요약 카드를 두지 않는다', () => {
    const now = Date.parse('2026-12-27T11:00:00+09:00')
    vi.useFakeTimers({ toFake: ['Date'], now })
    server()
    open('overview')
    const items = agenda(DEFAULTS, now)
    expect(day().queryByLabelText('오늘의 핵심')).toBeNull()
    const chips = within(screen.getByRole('group', { name: '상황판 숫자 칩' })).getAllByRole('link')
    expect(chips[1]).toHaveTextContent(`D-7${countDueSoon(items)}`)
    expect(chips[0]).toHaveTextContent(/^결재\d+$/)
    expect(screen.getByRole('region', { name: '최근 보고' }).previousElementSibling).toBe(screen.getByRole('group', { name: '상황판 숫자 칩' }))
  })

  it('로그인한 채 열면 최근 결과를 스스로 불러와 발신자, 상태, 메모, 시각을 보여 준다', async () => {
    commands = [
      job('1', { note: '[정보부] 오늘 날씨는 맑음', division: 'dev' }),
      job('2', { status: 'running', division: 'security' }),
      job('3', { status: 'queued' }),
      job('4', { status: 'blocked', note: '[정보부 × 개발부] 확인이 필요해요' }),
      { id: 'x', action: 'approve', at: '2026-12-27T01:00:00.000Z', name: 'IRONFRONT' },
    ]
    const rest = server()
    await openSigned('overview')
    await waitFor(() => expect(jobs()).toHaveLength(3)) // 최근 3줄까지만 보여 준다.
    // 최근 보고는 3줄 이하로 제목만 적고, 메모·보고 전문은 누르면 열리는 상세 창에서 본다.
    expect(jobs()).toEqual([
      '[정보부]완료지시 12026-12-27 10:23',
      '[보안실]처리 중지시 22026-12-27 10:23',
      '[총괄 비서실]대기지시 32026-12-27 10:23',
    ])
    expect(day().queryByTitle('오늘 날씨는 맑음')).toBeNull()
    expect(asked().map(([, init]) => [init?.method, init?.headers])).toEqual([[undefined, {}]]) // 토큰 없이 쿠키로만 부른다.
    // 상황판의 3칸 관제판(진행 중 지시·오늘 완료·AI 쪽지함)·인수인계 패킷·AI 간 쪽지·카카오 백업 상태 확인과 자동 실시간 연결·0원 AI 등록 확인을 따로 부른다(로그인한 채 열 때).
    expect(rest.mock.calls.map(([url]) => url).sort()).toEqual(['/api/commands?pending=1&limit=20&action=instruct', '/api/commands?status=done&limit=100', '/api/handover', '/api/kakao/callback', '/api/live', '/api/providers', '/api/relay?limit=50&status=all', '/api/relay?status=unread&limit=50'])

    commands = [job('9', { note: '새 결과' })]
    fireEvent.click(day().getByRole('button', { name: '새로고침' }))
    await waitFor(() => expect(jobs()).toEqual(['[총괄 비서실]완료지시 92026-12-27 10:23']))
    expect(asked()).toHaveLength(2)
  })

  it('빈 목록과 오류를 구별하고, 오류는 다시 시도할 수 있으며, 로그인이 풀렸으면 로그인으로 안내한다', async () => {
    server()
    await openSigned('overview')
    expect(await day().findByText('아직 처리된 결과가 없어요.')).toBeVisible()
    commands = [{ id: 'x', action: 'approve', at: '2026-12-27T01:00:00.000Z' }]
    fireEvent.click(day().getByRole('button', { name: '새로고침' }))
    expect(await day().findByText('아직 처리된 결과가 없어요.')).toBeVisible()
    answer = () => Response.json({ error: 'rate_limited' }, { status: 429 })
    fireEvent.click(day().getByRole('button', { name: '새로고침' }))
    expect(await day().findByRole('alert')).toHaveTextContent(/요청이 많아/)
    answer = () => Response.json({ configured: true, commands: [job('1')] })
    fireEvent.click(day().getByRole('button', { name: '다시 시도' }))
    await waitFor(() => expect(jobs()).toHaveLength(1))
    expect(day().queryByRole('alert')).toBeNull()
    answer = () => Response.json({ error: 'unauthorized' }, { status: 401 })
    fireEvent.click(day().getByRole('button', { name: '새로고침' }))
    expect(await day().findByRole('link', { name: '로그인' })).toBeVisible()
  })

  it('상세 현황의 명령 버튼으로 명령창을 열고, 닫으면 초점이 버튼으로 돌아오며, 알림 상태는 BY 알림 카드에 적는다', async () => {
    server()
    await openSigned('overview')
    const button = within(screen.getByRole('main')).getByRole('button', { name: '명령창 열기' })
    fireEvent.click(button)
    expect(within(screen.getByRole('dialog')).getByLabelText('화면 명령 또는 업무 지시')).toHaveValue('')
    await waitFor(() => expect(push().getByText('알림 꺼짐')).toBeVisible())
  })
})

describe('BY 알림 카드', () => {
  const KEY = toBase64Url(Uint8Array.from([4, ...Array(64).fill(7)]))
  const ENDPOINT = 'https://fcm.googleapis.com/fcm/send/abc'
  let configured: boolean
  let count: number
  let calls: [string, string, unknown][]
  let current: { endpoint: string; options?: { applicationServerKey: ArrayBuffer }; toJSON: () => object; unsubscribe: () => Promise<boolean> } | null
  let permission: string
  let reply: (url: string, init?: RequestInit) => Response
  const subscribe = vi.fn(async (_: PushSubscriptionOptionsInit) => (current = made()))
  const made = () => ({ endpoint: ENDPOINT, toJSON: () => ({ endpoint: ENDPOINT, keys: { p256dh: 'p', auth: 'a' } }), unsubscribe: vi.fn(async () => ((current = null), true)) })
  const server = () => {
    const handler = (url: string, init?: RequestInit) => {
      if (url.startsWith('/api/push/')) calls.push([init?.method ?? 'GET', url.slice(10), init?.body ? JSON.parse(String(init.body)) : undefined])
      return reply(url, init)
    }
    return mockServer(handler, undefined, handler)
  }
  function support() {
    const pushManager = { getSubscription: async () => current, subscribe }
    const registration = { pushManager }
    Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: { ready: Promise.resolve(registration), getRegistration: async () => registration } })
    vi.stubGlobal('PushManager', class {})
    vi.stubGlobal('Notification', { requestPermission: async () => permission })
  }
  const state = () => document.querySelector('.push .badge')!.textContent
  const said = (text: string | RegExp) => waitFor(() => expect(push().getByRole('status')).toHaveTextContent(text))
  const press = (name: string) => fireEvent.click(push().getByRole('button', { name }))

  beforeEach(() => {
    configured = true
    count = 0
    calls = []
    current = null
    permission = 'granted'
    subscribe.mockClear()
    reply = (url, init) => {
      if (url === '/api/push/public-key') return Response.json({ configured, publicKey: configured ? KEY : null })
      if (url === '/api/push/status') return Response.json({ configured, count })
      if (url === '/api/push/subscribe') return Response.json({ configured: true, ok: true, count: (count = init?.method === 'DELETE' ? 0 : 1) })
      if (url === '/api/push/send') return configured ? Response.json({ configured: true, ok: true, sent: count, failed: 0, removed: 0, total: count, from: '범용 비서실' }) : Response.json({ error: 'push_not_configured', configured: false }, { status: 503 })
      return Response.json({ configured: true, commands: [] })
    }
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    Reflect.deleteProperty(navigator, 'serviceWorker')
  })

  it.each(['overview', 'security'])('#/%s에 한 번만 있고, 로그인 전에는 꺼짐과 안내만 보여 준다', async (tab) => {
    support()
    server()
    open(tab)
    await act(async () => {})
    expect(screen.getAllByRole('heading', { level: 3, name: 'BY 알림 (Web Push)' })).toHaveLength(1)
    expect(state()).toBe('알림 꺼짐')
    expect(push().getAllByRole('button').map((b) => b.textContent)).toEqual(['알림 켜기', '알림 끄기', '테스트 알림 보내기'])
    expect(push().getByText(GUIDE)).toBeVisible()
    for (const name of ['알림 켜기', '알림 끄기', '테스트 알림 보내기']) {
      press(name)
      await said('로그인한 뒤에 켜고 끌 수 있어요.')
    }
    expect([calls, subscribe.mock.calls]).toEqual([[], []])
    expect(document.querySelector('footer')).toHaveTextContent('스마트폰 알림은 상황판과 보안실에서 켜고 끕니다.')
  })

  it('지원하지 않는 브라우저에는 조용히 꺼짐과 안내를 보여 준다', async () => {
    const errors = vi.spyOn(console, 'error')
    server()
    await openSigned('overview')
    await waitFor(() => expect(calls).toEqual([['GET', 'status', undefined]]))
    expect(state()).toBe('알림 꺼짐')
    expect(push().getByText('이 브라우저는 알림을 지원하지 않아요.')).toBeVisible()
    press('알림 켜기')
    await said(/알림을 지원하지 않아요/)
    press('알림 끄기')
    await said('이 기기에는 켜 둔 알림이 없어요.')
    expect(errors).not.toHaveBeenCalled()
  })

  it('서버에 키가 없으면 그렇게 적고, 켜거나 보내지 않는다', async () => {
    configured = false
    support()
    server()
    await openSigned('overview')
    await waitFor(() => expect(state()).toBe('VAPID 키 설정 필요'))
    press('알림 켜기')
    await said(/VAPID 키를 아직 넣지 않아/)
    press('테스트 알림 보내기')
    await said(/VAPID 키를 아직 넣지 않아/)
    expect(subscribe).not.toHaveBeenCalled()
    expect(calls.map(([method, path]) => `${method} ${path}`)).toEqual(['GET status', 'GET public-key', 'POST send'])
  })

  it('켜고, 시험해 보고, 끈다. 공개키와 구독 주소, 토큰은 화면과 저장소에 남지 않는다', async () => {
    support()
    server()
    await openSigned('overview')
    await waitFor(() => expect(push().getByText('구독 기기 0대')).toBeVisible())
    press('알림 켜기')
    await waitFor(() => expect(state()).toBe('이 기기 알림 켜짐'))
    await said('이 기기에서 알림을 켰어요.')
    expect(push().getByText('구독 기기 1대')).toBeVisible()
    expect(state()).toBe('이 기기 알림 켜짐')
    expect(subscribe.mock.calls[0][0]).toEqual({ userVisibleOnly: true, applicationServerKey: Uint8Array.from([4, ...Array(64).fill(7)]) })
    press('테스트 알림 보내기')
    await said('1대에 보냈어요')
    const traces = JSON.stringify([{ ...localStorage }, { ...sessionStorage }, location.href, document.documentElement.outerHTML])
    for (const secret of [KEY, ENDPOINT, TOKEN]) expect(traces).not.toContain(secret)
    const { unsubscribe } = current!
    press('알림 끄기')
    await waitFor(() => expect(state()).toBe('알림 꺼짐'))
    await said('이 기기의 알림을 껐어요.')
    expect(unsubscribe).toHaveBeenCalledOnce()
    expect(calls).toEqual([
      ['GET', 'status', undefined],
      ['GET', 'public-key', undefined],
      ['POST', 'subscribe', { subscription: { endpoint: ENDPOINT, keys: { p256dh: 'p', auth: 'a' } } }],
      ['POST', 'send', { title: '범용 비서실', body: '테스트 알림이에요. 이 기기에서 BY 알림이 잘 도착했어요.', url: '/' }],
      ['DELETE', 'subscribe', { endpoint: ENDPOINT }],
    ])
  })

  it('이미 있는 구독은 다시 쓰고, 다른 공개키로 만든 구독은 새로 만든다', async () => {
    support()
    server()
    count = 1
    current = { ...made(), options: { applicationServerKey: Uint8Array.from([4, ...Array(64).fill(7)]).buffer } }
    await openSigned('overview')
    await waitFor(() => expect(state()).toBe('이 기기 알림 켜짐')) // 다시 열어도 켜져 있다.
    press('알림 켜기')
    await said('이 기기에서 알림을 켰어요.')
    expect(subscribe).not.toHaveBeenCalled()
    const old = (current = { ...made(), options: { applicationServerKey: new Uint8Array(65).buffer } })
    press('알림 켜기')
    await waitFor(() => expect(subscribe).toHaveBeenCalledOnce())
    expect(old.unsubscribe).toHaveBeenCalledOnce()
    await said('이 기기에서 알림을 켰어요.')
  })

  it('권한을 거절했거나 서버가 받지 않으면 켜진 것으로 보이지 않는다', async () => {
    support()
    server()
    await openSigned('overview')
    await waitFor(() => expect(push().getByText('구독 기기 0대')).toBeVisible())
    permission = 'denied'
    press('알림 켜기')
    await said(/브라우저 알림 권한을 허용해야 도착해요/)
    expect(calls.map(([, path]) => path)).toEqual(['status'])
    permission = 'granted'
    const ok = reply
    reply = (url, init) => (url === '/api/push/subscribe' ? Response.json({ error: 'too_many_devices' }, { status: 400 }) : ok(url, init))
    press('알림 켜기')
    await said(/알림은 10대까지 켤 수 있습니다/)
    expect(state()).toBe('알림 꺼짐')
    reply = () => Response.json({ error: 'unauthorized' }, { status: 401 })
    press('테스트 알림 보내기')
    await said(/로그인이 필요합니다/)
    await waitFor(() => expect(push().getByText(/로그인하면 이 기기의 알림을 켜고 상태를 볼 수 있어요\./)).toBeVisible()) // 앞 시험이 남긴 구독이 있으면 뒤에 '이 기기에 남은 구독은…' 문장이 붙는다.
  })

  it('보안실에서 로그인하면 바로 상태를 확인한다', async () => {
    configured = false
    support()
    server()
    open('security')
    await logIn()
    await waitFor(() => expect(state()).toBe('VAPID 키 설정 필요'))
    expect(calls).toEqual([['GET', 'status', undefined]])
  })
})

describe('서비스 워커의 알림(public/sw.js)', () => {
  const ORIGIN = 'https://hq.example'
  let on: Record<string, (event: object) => void>
  let windows: object[]
  const showNotification = vi.fn(async () => {})
  const openWindow = vi.fn(async () => {})
  beforeEach(() => {
    on = {}
    windows = []
    showNotification.mockClear()
    openWindow.mockClear()
    const self = { location: { origin: ORIGIN }, registration: { showNotification }, clients: { matchAll: async () => windows, openWindow }, addEventListener: (type: string, f: (event: object) => void) => void (on[type] = f) }
    new Function('self', 'clients', 'caches', 'fetch', swCode)(self, self.clients, {}, vi.fn())
  })
  async function send(type: string, extra: object) {
    const waits: Promise<unknown>[] = []
    on[type]({ waitUntil: (p: Promise<unknown>) => waits.push(p), ...extra })
    await Promise.all(waits)
  }
  const icons = { icon: '/icons/icon-192.png', badge: '/icons/icon-192.png' }
  const data = (text: string) => ({ text: () => text, json: () => JSON.parse(text) })

  it('받은 내용으로 알림을 띄우고, 다른 사이트의 주소는 홈으로 바꾼다', async () => {
    await send('push', { data: data(JSON.stringify({ title: '[정보부] 날씨', body: '맑음', url: '/#/intel', tag: 'day' })) })
    expect(showNotification).toHaveBeenLastCalledWith('[정보부] 날씨', { body: '맑음', ...icons, data: { url: '/#/intel' }, tag: 'day' })
    for (const url of ['https://evil.example/x', '//evil.example', 'javascript:alert(1)', 'https://', undefined, null]) {
      await send('push', { data: data(JSON.stringify({ body: '맑음', url })) })
      expect(showNotification, String(url)).toHaveBeenLastCalledWith('범용 비서실', { body: '맑음', ...icons, data: { url: '/' }, tag: undefined })
    }
  })

  it('JSON이 아니면 글자를 그대로 보여 주고, 내용이 없어도 알림은 띄운다', async () => {
    await send('push', { data: data('그냥 글자') })
    expect(showNotification).toHaveBeenLastCalledWith('범용 비서실', expect.objectContaining({ body: '그냥 글자' }))
    for (const empty of [null, data('null'), data('')]) await send('push', { data: empty })
    expect(showNotification).toHaveBeenCalledTimes(4)
  })

  it('누르면 알림을 닫고, 열린 창이 있으면 그 창을, 없으면 새 창을 연다', async () => {
    const close = vi.fn()
    const click = (url: unknown) => send('notificationclick', { notification: { close, data: { url } } })
    await click('/#/intel')
    expect(openWindow).toHaveBeenLastCalledWith('/#/intel')
    await click('https://evil.example')
    expect(openWindow).toHaveBeenLastCalledWith('/')
    const page = { url: `${ORIGIN}/#/qa`, focus: vi.fn(async () => page), navigate: vi.fn(async () => Promise.reject(new TypeError('uncontrolled'))) }
    windows = [{ url: 'https://other.example/' }, page]
    openWindow.mockClear()
    await click('/#/intel')
    expect([page.focus.mock.calls.length, page.navigate.mock.calls, openWindow.mock.calls]).toEqual([1, [['/#/intel']], []])
    windows = [{ url: `${ORIGIN}/`, focus: async () => ({}) }] // navigate가 없는 브라우저
    await click('/')
    expect(close).toHaveBeenCalledTimes(4)
  })
})

describe('정보부와 영상·미디어부의 도구', () => {
  it('두 부의 도구는 ORG.md의 문구 그대로이고, 업무 분배표도 같다', () => {
    const tool = (id: string) => UNITS.find((u) => u.id === id)!.tool
    expect([tool('intel'), tool('media')]).toEqual([INTEL_TOOL, MEDIA_TOOL])
    expect(DISPATCH.filter((d) => [INTEL_TOOL, MEDIA_TOOL].includes(d.automation))).toHaveLength(2)
  })

  it('정보부 화면에 담당 AI·도구로 보인다', () => {
    mockServer()
    open('intel')
    expect(screen.getByText('담당 AI·도구').parentElement).toHaveTextContent(`담당 AI·도구 ${INTEL_TOOL}`)
  })
})

describe('AI 업무 게시판의 새로고침', () => {
  const order = { id: 'c1', at: '2026-12-27T01:00:00.000Z', text: '배포된 앱들 점검해 줘', division: 'dev' as const, done: false }
  /** 서버가 들고 있는 게시판. 처음에는 대기이고, stage를 바꾸면 다음에 받을 때 바뀐다. */
  function board() {
    const at = '2026-12-27T01:30:00.000Z'
    const store = { rev: 0, items: [] as [string, string][], lives: 0, lists: 0 }
    mockServer(
      async (url) => {
        if (url !== '/api/live') return Response.json({ configured: true })
        store.lives++
        return Response.json({ rev: store.rev, items: store.items, at, events: [], agents: [], checks: [], acting: null })
      },
      undefined,
      (url) => {
        if (url === '/api/commands?action=instruct&limit=5') store.lists++
        return Response.json(url.startsWith('/api/push/') ? { configured: false, count: 0 } : { configured: true, commands: [] })
      },
    )
    return store
  }
  const card = () => within(screen.getByRole('article', { name: 'AI 업무 게시판' }))

  it('누르면 30초를 기다리지 않고 서버의 단계와 보고를 받고, 부서 이름은 칩으로 뗀다', async () => {
    saveKey('commands', [order])
    const store = board()
    await openSigned('overview')
    fireEvent.click(await within(screen.getByRole('region', { name: '실시간 현황' })).findByRole('button', { name: '실시간 연결 켜기' }))
    const button = await screen.findByRole('button', { name: 'AI 업무 게시판 새로고침' })
    await waitFor(() => expect(card().getByText(/^마지막 동기화/)).toBeVisible())
    await act(async () => {})
    const before = store.lives
    store.rev = 5
    store.items = [
      ['relay:c1', JSON.stringify({ stage: 5, at: '2026-12-27T01:29:00.000Z' })],
      ['report:c1/pickle', JSON.stringify({ command: 'c1', ai: 'pickle', state: 'done', at: '2026-12-27T01:29:00.000Z', text: '[개발부·유지보수팀] 앱 여덟 곳 모두 정상' })],
    ]
    fireEvent.click(button)
    expect(await card().findByText('[개발부·유지보수팀]')).toBeVisible()
    expect(card().getByText('앱 여덟 곳 모두 정상', { exact: false })).toHaveTextContent(/^\[개발부·유지보수팀\] 앱 여덟 곳 모두 정상$/)
    expect(card().queryByText(/AI 보고 아직 없음/)).toBeNull()
    expect(store.lives).toBeGreaterThan(before)

    // 비서실 보고의 새로고침은 처리 결과와 게시판을 함께 받는다.
    const [lives, lists] = [store.lives, store.lists]
    fireEvent.click(day().getByRole('button', { name: '새로고침' }))
    await waitFor(() => expect([store.lives > lives, store.lists]).toEqual([true, lists + 1]))
  })
})
