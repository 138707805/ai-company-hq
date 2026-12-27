import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { onRequest, type Env } from '../functions/api/hq'
import App from './App'
import type { Command } from './commands'
import { loadState, saveKey } from './storage'
import { TOKEN, jar, logIn, mockServer } from './test-session'

const T = Date.now()
const iso = (minutes: number) => new Date(T + minutes * 60_000).toISOString()
const local = (id: string, text: string, minutes: number, more: Partial<Command> = {}): Command => ({ id, at: iso(minutes), text, division: 'dev', done: false, ...more })
const sent = (id: string, text: string, minutes: number, more: object = {}) => ({ id, at: iso(minutes), action: 'instruct', text, ...more })
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
/** 헤더의 버튼. 홈의 보고 카드에도 같은 이름의 버튼이 있다. */
const openPanel = () => fireEvent.click(within(screen.getByRole('banner')).getByRole('button', { name: '명령창 열기' }))
const panel = () => within(screen.getByRole('dialog', { name: 'CEO 명령창' }))
const row = (text: string) => panel().getByText(text).closest('li')!
const badge = (text: string) => within(row(text)).queryByRole('img')?.getAttribute('aria-label')

let store: Map<string, string>
let env: Env
let ip = 0
/** 로그인 확인을 뺀 요청. auth는 화면이 스스로 붙인 Authorization이다. */
let calls: { method: string; path: string; auth: string | null }[]
let server: ReturnType<typeof mockServer>
/** 응답을 보내기 전에 부른다. 던지면 끊긴 연결이 된다. */
let before: (path: string) => unknown
const commands = () => JSON.parse(store.get('hq:commands') ?? '[]')
const put = (...items: object[]) => store.set('hq:commands', JSON.stringify(items))
const reads = () => calls.filter((c) => c.path === '/api/commands?limit=100')

/** 실제 서버 처리기를 메모리 KV에 붙인다. */
beforeEach(() => {
  store = new Map()
  env = { CEO_TOKEN: TOKEN, HQ_KV: { get: async (key) => store.get(key) ?? null, put: async (key, value) => void store.set(key, value) } }
  calls = []
  before = () => {}
  ip++
  server = mockServer(async (url, init) => {
    // v2.24.0: 로그인한 세션이면 스스로 도는 자동 호출(실시간 연결·0원 AI 등록 확인)은 명시 요청 기록에서 뺀다.
    if (url === '/api/live') return Response.json({ rev: 0, items: [], at: new Date().toISOString(), events: [], agents: [], checks: [], acting: null })
    if (url === '/api/providers') return Response.json({ configured: true, providers: { 'workers-ai': false, groq: false, openrouter: false, gemini: false, gamma: false } })
    const headers = new Headers(init?.headers)
    calls.push({ method: init?.method ?? 'GET', path: url, auth: headers.get('Authorization') })
    await before(url)
    headers.set('CF-Connecting-IP', `198.51.100.${ip}`)
    headers.set('Cookie', jar.cookie)
    return onRequest({ request: new Request(`https://hq.example${url}`, { method: init?.method, headers, body: init?.body }), env })
  })
})

async function connect() {
  location.hash = '#/security'
  render(<App />)
  await logIn()
  calls = []
}
function say(text: string) {
  fireEvent.change(screen.getByLabelText('화면 명령 또는 업무 지시'), { target: { value: text } })
  click('실행')
}

describe('연결했을 때', () => {
  it('열면 로그인 쿠키로 한 번 읽어, 지시마다 처리 상태와 메모를 보여 준다', async () => {
    saveKey('commands', [local('1', '예전 지시', -50), local('2', '하는 일', -40, { remoteId: 'b' }), local('3', '끝난 일', -30, { remoteId: 'c' }), local('4', '막힌 일', -20, { remoteId: 'd' }), local('5', '서버에 없는 일', -10)])
    put(sent('a', '예전 지시', -50), sent('b', '하는 일', -40, { status: 'running', note: '초안 작성 중' }), sent('c', '끝난 일', -30, { status: 'done' }), sent('d', '막힌 일', -20, { status: 'blocked', note: '<b>승인</b> 필요' }), { id: 'e', at: iso(-5), action: 'approve', name: '승인 기록' })
    await connect()
    openPanel()
    await waitFor(() => expect(badge('하는 일')).toBe('처리 상태: 진행 중'))
    expect(calls).toEqual([{ method: 'GET', path: '/api/commands?limit=100', auth: null }])
    expect(['예전 지시', '하는 일', '끝난 일', '막힌 일', '서버에 없는 일'].map(badge)).toEqual(['처리 상태: 대기', '처리 상태: 진행 중', '처리 상태: 완료', '처리 상태: 보류', undefined])
    expect(['예전 지시', '하는 일', '끝난 일', '막힌 일'].map((t) => within(row(t)).getByRole('img').className)).toEqual(['badge wait', 'badge review', 'badge on', 'badge warn'])
    expect(row('하는 일')).toHaveTextContent('초안 작성 중')
    expect(row('막힌 일')).toHaveTextContent('<b>승인</b> 필요') // 태그로 그리지 않는다.
    expect(panel().getAllByRole('listitem')).toHaveLength(5)
    expect(panel().getByText(/15분 이내 자동 수거 · 대기\/진행\/완료 상태가 여기에 반영됩니다/)).toBeVisible()
    expect(JSON.stringify([{ ...localStorage }]) + screen.getByRole('dialog').outerHTML).not.toContain(TOKEN)
  })

  it('다른 기기에서 보낸 지시는 시각 순서에 맞춰 읽기만 하는 줄로 보여 준다', async () => {
    saveKey('commands', [local('1', '여기서 보낸 일', -30, { remoteId: 'a' })])
    put(sent('z', '더 예전 일', -60, { status: 'cancelled' }), sent('a', '여기서 보낸 일', -30), sent('b', '폰에서 보낸 일', -10, { status: 'running', note: '메모' }))
    await connect()
    openPanel()
    await panel().findByText('폰에서 보낸 일')
    expect(panel().getAllByRole('listitem').map((li) => li.querySelector('span')!.textContent)).toEqual(['폰에서 보낸 일', '여기서 보낸 일', '더 예전 일'])
    expect(row('폰에서 보낸 일')).toHaveTextContent(/KST 진행 중 서버 기록전체 전문 보기메모$/)
    expect(within(row('폰에서 보낸 일')).queryAllByRole('checkbox')).toEqual([])
    expect(within(row('폰에서 보낸 일')).getAllByRole('button').map((b) => b.textContent)).toEqual(['전체 전문 보기'])
    expect(badge('더 예전 일')).toBe('처리 상태: 대기(cancelled)')
    expect(panel().getByRole('heading', { name: '업무 지시 3' })).toBeVisible()
    expect(loadState().state.commands).toHaveLength(1)
  })

  it('보낸 지시에 서버의 id를 기억하고, 상태를 다시 읽어 바로 보여 준다', async () => {
    await connect()
    openPanel()
    await waitFor(() => expect(reads()).toHaveLength(1))
    say('보고서 다듬어 줘')
    await waitFor(() => expect(badge('보고서 다듬어 줘')).toBe('처리 상태: 대기'))
    expect(reads()).toHaveLength(2)
    expect(loadState().state.commands).toMatchObject([{ text: '보고서 다듬어 줘', remoteId: commands()[0].id }])
    expect(panel().getAllByRole('listitem')).toHaveLength(1)

    // 감시기가 상태를 바꾸면 새로고침 버튼으로 받는다.
    const { id } = commands()[0]
    const changed = await onRequest({ request: new Request('https://hq.example/api/command/status', { method: 'POST', headers: { Authorization: `Bearer ${TOKEN}` }, body: JSON.stringify({ id, status: 'done', note: '링크를 남겼어요' }) }), env })
    expect(changed.status).toBe(200)
    expect(badge('보고서 다듬어 줘')).toBe('처리 상태: 대기')
    const { length } = history
    click('상태 새로고침')
    await waitFor(() => expect(badge('보고서 다듬어 줘')).toBe('처리 상태: 완료'))
    expect(row('보고서 다듬어 줘')).toHaveTextContent('링크를 남겼어요')
    expect(history.length).toBe(length)
  })

  it('답을 기다리는 동안 지운 지시를 되살리지 않는다', async () => {
    await connect()
    openPanel()
    let go = () => {}
    before = (path) => path === '/api/command' && new Promise<void>((resolve) => (go = resolve))
    say('첫 지시')
    click('‘첫 지시’ 삭제')
    click('확인')
    expect(loadState().state.commands).toEqual([])
    go()
    await screen.findByText(/KV에도 기록했어요/)
    await panel().findByText('첫 지시') // 서버에는 남아 있어 읽기만 하는 줄로 보인다.
    expect(loadState().state.commands).toEqual([])
  })

  it('읽지 못하면 알리지 않고 보던 상태를 그대로 두고, 로그인이 풀렸을 때만 로그인 칸을 보인다', async () => {
    saveKey('commands', [local('1', '하는 일', -1, { remoteId: 'a' })])
    put(sent('a', '하는 일', -1, { status: 'running' }))
    await connect()
    openPanel()
    await waitFor(() => expect(badge('하는 일')).toBe('처리 상태: 진행 중'))
    const { HQ_KV } = env
    for (const fail of [() => Promise.reject(new TypeError('failed')), () => void (env.HQ_KV = undefined)]) {
      before = fail
      const { length } = calls
      click('상태 새로고침')
      await waitFor(() => expect(calls).toHaveLength(length + 1))
      await new Promise((resolve) => setTimeout(resolve, 20))
      expect(badge('하는 일')).toBe('처리 상태: 진행 중')
      expect(screen.queryByRole('alert')?.textContent ?? '').toBe('')
    }
    // 서버의 CEO_TOKEN을 바꾸면 이 브라우저의 쿠키도 맞지 않는다.
    before = () => {}
    Object.assign(env, { HQ_KV, CEO_TOKEN: 'changed' })
    click('상태 새로고침')
    expect(await panel().findByRole('button', { name: '로그인' })).toBeVisible()
    expect(screen.queryByRole('button', { name: '상태 새로고침' })).toBeNull()
  })

  it('늦게 온 예전 답이 새 상태를 덮지 않는다', async () => {
    saveKey('commands', [local('1', '하는 일', -1, { remoteId: 'a' })])
    put(sent('a', '하는 일', -1))
    await connect()
    let release = () => {}
    server.mockImplementationOnce(() => new Promise((resolve) => (release = () => resolve(Response.json({ configured: true, commands: [sent('a', '하는 일', -1, { status: 'queued' })] })))))
    openPanel()
    put(sent('a', '하는 일', -1, { status: 'done' }))
    click('상태 새로고침')
    await waitFor(() => expect(badge('하는 일')).toBe('처리 상태: 완료'))
    release()
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(badge('하는 일')).toBe('처리 상태: 완료')
  })
})

describe('연결하지 않았을 때', () => {
  const offline = () => {
    expect(screen.queryByRole('button', { name: '상태 새로고침' })).toBeNull()
    expect(panel().getByText('로그인하면 서버로 보낼 수 있고, 급하면 ‘비서 채팅용 복사’로 붙여넣어도 돼요')).toBeVisible()
    expect(panel().queryByText(/15분 이내/)).toBeNull()
  }

  it('서버를 부르지 않고 폰에만 저장됐다고 알린다', () => {
    render(<App />)
    openPanel()
    say('일')
    offline()
    expect(loadState().state.commands![0]).not.toHaveProperty('remoteId')
    expect(calls).toEqual([])
  })

  it('로그인하지 않고 연결을 확인하면 연결되지 않으므로 처리 상태를 부르지 않는다', async () => {
    location.hash = '#/security'
    render(<App />)
    click('연결 확인')
    await screen.findByText(/로그인이 필요합니다/)
    openPanel()
    offline()
    expect(calls).toEqual([{ method: 'GET', path: '/api/state', auth: null }])
  })
})

describe('한 줄기 구조', () => {
  it('지시를 삭제한 뒤에도 분류 기준, 맡길 AI, 상태 메시지는 하나씩이고 모두 본문 하나에 들어 있다', () => {
    saveKey('commands', [local('1', '남길 지시', -2), local('2', '지울 지시', -1)])
    render(<App />)
    openPanel()
    click('‘지울 지시’ 삭제')
    click('확인')
    const dialogs = screen.getAllByRole('dialog')
    expect(dialogs).toHaveLength(1)
    const [dialog] = dialogs
    expect([...dialog.children].map((el) => el.className)).toEqual(['command-head', 'command-body'])
    const body = within(dialog.querySelector<HTMLElement>('.command-body')!)
    expect(body.getAllByText(/분류 기준/)).toHaveLength(1)
    expect(body.getAllByRole('group', { name: '맡길 AI' })).toHaveLength(1)
    expect(dialog.querySelectorAll('fieldset')).toHaveLength(1)
    expect(body.getAllByRole('status').map((el) => el.textContent)).toEqual(['지시를 삭제했어요.'])
    expect(body.getAllByRole('listitem')).toHaveLength(1)
    expect(within(dialog.querySelector<HTMLElement>('.command-head')!).getByRole('button', { name: '명령창 닫기' })).toBeVisible()
  })
})

describe('서버 전송 상태', () => {
  const LOCAL = '폰에만 저장됨 (서버 미전송)'
  const SENT = '서버 전송됨 · KV 대기'
  const link = () => within(panel().getByRole('group', { name: '서버 연결' }))
  const status = () => panel().getByRole('status').textContent
  const posts = () => calls.filter((c) => c.method === 'POST')
  const field = () => panel().getByLabelText('CEO 토큰') as HTMLInputElement
  const typeToken = (token: string) => {
    fireEvent.change(field(), { target: { value: token } })
    fireEvent.click(link().getByRole('button', { name: '로그인' }))
  }
  /** 로그인하지 않은 채 명령창을 열고 토큰 칸을 편다. */
  const open = (...saved: Command[]) => {
    saveKey('commands', saved)
    location.hash = '#/security' // 첫 화면이 채팅이 되면서, 로그인 뒤 채팅이 스스로 읽지 않는 화면에서 연다.
    render(<App />)
    openPanel()
    fireEvent.click(link().getByRole('button', { name: '로그인' }))
  }
  /** 여러 건 사이의 1.1초를 기다리지 않는다. */
  const hurry = () => {
    const real = setTimeout
    return vi.spyOn(globalThis, 'setTimeout').mockImplementation(((run: () => void, ms?: number) => real(run, ms === 1100 ? 0 : ms)) as typeof setTimeout)
  }
  const linked = async () => {
    typeToken(TOKEN)
    await link().findByText('서버 연결됨 · 새 지시 바로 전송')
    await waitFor(() => expect(reads()).toHaveLength(1))
  }

  it('로그인 전에는 위와 지시마다 폰에만 저장됐다고 적고, 토큰 칸을 펴도 서버를 부르지 않는다', () => {
    saveKey('commands', [local('1', '아직 안 보낸 일', -2), local('2', '예전에 보낸 일', -1, { remoteId: 'a' })])
    render(<App />)
    openPanel()
    expect(link().getByText(LOCAL)).toBeVisible()
    expect(link().getByText('한 번 로그인하면 이 브라우저에서 30일 동안 유지돼요. 토큰은 저장하지 않아요')).toBeVisible()
    expect(row('아직 안 보낸 일')).toHaveTextContent(LOCAL)
    // 이미 서버에 간 지시를 미전송이라고 하지 않는다.
    expect(row('예전에 보낸 일')).toHaveTextContent('서버 전송됨 · 연결하면 상태 표시')
    const button = link().getByRole('button', { name: '로그인' })
    expect(button).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(button)
    expect(button).toHaveAttribute('aria-expanded', 'true')
    expect(button).toHaveTextContent('접기') // 펴면 폼의 [로그인]과 헷갈리지 않게 이름을 바꾼다.
    expect(field()).toHaveAttribute('type', 'password')
    expect(field()).toHaveAttribute('autocomplete', 'off')
    expect(field()).toBeRequired()
    say('새 지시')
    expect(row('새 지시')).toHaveTextContent(LOCAL)
    expect(panel().queryByRole('button', { name: '미전송 지시 서버로 보내기' })).toBeNull()
    expect(panel().queryByRole('button', { name: /재전송$/ })).toBeNull()
    expect(panel().getByRole('button', { name: '비서 채팅용 복사' })).toBeEnabled()
    expect(calls).toEqual([])
  })

  it('창 안에서 로그인하고 미전송 지시를 오래된 순으로 보내, 성공한 것마다 서버의 id를 잇는다', async () => {
    const waits = hurry()
    open(local('2', '나중 일', -20, { ai: ['muse'], projectId: 'ironfront', tool: '도구' }), local('1', '먼저 할 일', -30), local('3', '끝낸 일', -10, { done: true }))
    await linked()
    expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual(['GET /api/commands?limit=100']) // 로그인만 하고 스스로 보내지 않는다.
    expect(row('먼저 할 일')).toHaveTextContent(LOCAL)
    fireEvent.click(await link().findByRole('button', { name: '미전송 지시 서버로 보내기' }))
    await waitFor(() => expect(status()).toBe('서버로 보냈어요 · 성공 2건·실패 0건'))
    expect(waits.mock.calls.filter(([, ms]) => ms === 1100)).toHaveLength(1) // KV의 한 키에 1초에 한 번만 쓴다.
    expect(commands().map((c: { text: string }) => c.text)).toEqual(['먼저 할 일', '나중 일'])
    const bodies = server.mock.calls.filter(([url]) => url === '/api/command').map(([, init]) => JSON.parse(String(init!.body)))
    expect(bodies).toEqual([
      { action: 'instruct', text: '먼저 할 일', division: 'dev' },
      { action: 'instruct', projectId: 'ironfront', name: 'IRONFRONT', text: '나중 일', division: 'dev', tool: '도구', ai: ['muse'] },
    ])
    await waitFor(() => expect(badge('먼저 할 일')).toBe('처리 상태: 대기'))
    const saved = loadState().state.commands!
    expect(saved.map((c) => Boolean(c.remoteId))).toEqual([true, true, false])
    expect(new Set(saved.map((c) => c.id)).size).toBe(3)
    // 끝낸 지시는 AI가 다시 하지 않게 보내지 않고, 보낼 것이 없으면 버튼도 없다.
    expect(row('끝낸 일')).toHaveTextContent(LOCAL)
    expect(panel().queryByRole('button', { name: '미전송 지시 서버로 보내기' })).toBeNull()
  })

  it('로그인하면 칸을 비우고, 토큰을 화면의 속성이나 저장소, 히스토리에 남기지 않는다', async () => {
    open()
    const input = field()
    await linked()
    expect(input.value).toBe('')
    expect(panel().queryByLabelText('CEO 토큰')).toBeNull()
    expect(screen.getByRole('dialog').outerHTML).not.toContain(TOKEN)
    // 뒤에 깔린 개요의 실시간 연결 칸과, 보안실의 KV 카드에도 속성으로 적히지 않는다.
    const traces = () => JSON.stringify([document.documentElement.outerHTML, { ...localStorage }, { ...sessionStorage }, history.state, location.href])
    expect(traces()).not.toContain(TOKEN)
    click('명령창 닫기')
    fireEvent.click(within(screen.getByRole('navigation')).getByRole('link', { name: '보안실' }))
    expect(await screen.findByText('KV 연결됨')).toBeVisible()
    expect(jar.cookie).not.toContain(TOKEN)
    expect(traces()).not.toContain(TOKEN)
  })

  it('틀린 토큰과 끊긴 연결은 사유를 알리고 그대로 두며, 확인하는 동안 두 번 보내지 않는다', async () => {
    open(local('1', '아직 안 보낸 일', -1))
    typeToken('wrong-value')
    expect(await link().findByRole('alert')).toHaveTextContent('CEO 토큰이 맞지 않습니다. 다시 확인해 주세요')
    expect(field()).toHaveFocus()
    vi.mocked(fetch).mockImplementationOnce(() => Promise.reject(new TypeError('failed')))
    typeToken(TOKEN)
    await waitFor(() => expect(link().getByRole('alert')).toHaveTextContent('KV가 연결되지 않아 로컬 모드로 동작합니다'))
    expect(link().getByText(LOCAL)).toBeVisible()
    expect(calls).toEqual([])
    const logins = () => vi.mocked(fetch).mock.calls.filter(([url]) => url === '/api/auth/login').length
    const tried = logins()
    const real = vi.mocked(fetch).getMockImplementation()!
    let go = () => {}
    vi.mocked(fetch).mockImplementationOnce(async (...args) => (await new Promise<void>((resolve) => (go = resolve)), real(...args)))
    typeToken(TOKEN)
    fireEvent.submit(field().form!)
    expect(logins()).toBe(tried + 1)
    go()
    await link().findByText('서버 연결됨 · 새 지시 바로 전송')
    expect(logins()).toBe(tried + 1)
  })

  it('보내지 못한 지시에는 사유와 재전송을 두고, 누르면 같은 내용으로 다시 보내 id를 잇는다', async () => {
    await connect()
    fireEvent.click(within(screen.getByRole('navigation')).getByRole('link', { name: '프로젝트' }))
    click('IRONFRONT 지시')
    await waitFor(() => expect(reads()).toHaveLength(1))
    before = (path) => path === '/api/command' && Promise.reject(new TypeError('failed'))
    say('[IRONFRONT] 다듬어 줘')
    await waitFor(() => expect(status()).toContain('KV에는 기록하지 못했어요. KV가 연결되지 않아'))
    expect(row('[IRONFRONT] 다듬어 줘')).toHaveTextContent(`${LOCAL}`)
    expect(row('[IRONFRONT] 다듬어 줘')).toHaveTextContent('서버로 보내지 못했어요. KV가 연결되지 않아 로컬 모드로 동작합니다')
    expect(link().getByText(LOCAL)).toBeVisible() // 끊긴 것을 위에도 적는다.
    // 창을 닫았다 열어도 실패한 것을 잊지 않는다.
    click('명령창 닫기')
    openPanel()
    before = () => {}
    click('‘[IRONFRONT] 다듬어 줘’ 재전송')
    expect(row('[IRONFRONT] 다듬어 줘')).toHaveTextContent('서버로 보내는 중')
    expect(panel().queryByRole('button', { name: /재전송$/ })).toBeNull()
    await waitFor(() => expect(badge('[IRONFRONT] 다듬어 줘')).toBe('처리 상태: 대기'))
    expect(link().getByText('서버 연결됨 · 새 지시 바로 전송')).toBeVisible()
    const [first, second] = server.mock.calls.filter(([url]) => url === '/api/command').slice(-2).map(([, init]) => JSON.parse(String(init!.body)))
    expect(first).toMatchObject({ action: 'instruct', projectId: 'ironfront', name: 'IRONFRONT', division: 'dev' })
    expect(second).toEqual(first)
    expect(commands()).toHaveLength(1)
    expect(loadState().state.commands).toMatchObject([{ remoteId: commands()[0].id }])
  })

  it('목록에 아직 없는 지시는 서버 전송됨 · KV 대기로 적는다', async () => {
    await connect()
    openPanel()
    await waitFor(() => expect(reads()).toHaveLength(1))
    before = (path) => path.startsWith('/api/commands') && Promise.reject(new TypeError('failed'))
    say('목록이 늦는 일')
    await waitFor(() => expect(row('목록이 늦는 일')).toHaveTextContent(SENT))
    expect(row('목록이 늦는 일')).not.toHaveTextContent(LOCAL)
    expect(panel().queryByRole('button', { name: '미전송 지시 서버로 보내기' })).toBeNull()
  })

  it('일괄 전송은 한 건이 거절돼도 이어 가고, 연결이 끊기면 멈춰 남은 건수를 알린다', async () => {
    hurry()
    open(...['가', '나', '다', '라'].map((name, i) => local(name, `${name} 지시`, i - 10)))
    await linked()
    const button = await link().findByRole('button', { name: '미전송 지시 서버로 보내기' })
    let n = 0
    const real = server.getMockImplementation()!
    server.mockImplementation(async (url, init) => {
      if (url !== '/api/command') return real(url, init)
      n++
      if (n === 1) return Response.json({ error: 'bad_request' }, { status: 400 })
      if (n === 3) throw new TypeError('failed')
      return real(url, init)
    })
    fireEvent.click(button)
    expect(panel().getAllByText('서버로 보내는 중')).toHaveLength(4) // 차례를 기다리는 것도 또 보낼 수 없다.
    expect(panel().queryByRole('button', { name: '미전송 지시 서버로 보내기' })).toBeNull()
    await waitFor(() => expect(status()).toBe('서버로 보냈어요 · 성공 1건·실패 2건 · KV가 요청을 받지 않았습니다(400) · KV가 연결되지 않아 로컬 모드로 동작합니다 · 남은 1건은 보내지 않았어요'))
    expect(n).toBe(3)
    expect(panel().getAllByRole('button', { name: /재전송$/ }).map((b) => b.getAttribute('aria-label'))).toEqual(['‘다 지시’ 재전송', '‘가 지시’ 재전송'])
    expect(loadState().state.commands!.map((c) => Boolean(c.remoteId))).toEqual([false, true, false, false])
    expect(row('라 지시')).toHaveTextContent(LOCAL)

    // 연결이 잠깐 끊겨도 로그인은 남아 있어, 토큰을 다시 묻지 않고 이어 간다.
    server.mockImplementation(real)
    expect(link().getByText(LOCAL)).toBeVisible()
    expect(link().getByText('로그인됨 (30일 유지)')).toBeVisible()
    expect(panel().queryByLabelText('CEO 토큰')).toBeNull()
    fireEvent.click(link().getByRole('button', { name: '다시 연결' }))
    fireEvent.click(await link().findByRole('button', { name: '미전송 지시 서버로 보내기' }))
    await waitFor(() => expect(status()).toBe('서버로 보냈어요 · 성공 3건·실패 0건'))
    expect(commands()).toHaveLength(4) // 두 번 올라간 것이 없다.
    expect(posts().every((c) => c.auth === null)).toBe(true) // 화면은 토큰을 갖고 있지 않다.
  })

  it('보내는 동안 지운 지시는 보내지도 되살리지도 않는다', async () => {
    hurry()
    open(local('1', '먼저', -2), local('2', '지울 일', -1))
    await linked()
    const button = await link().findByRole('button', { name: '미전송 지시 서버로 보내기' })
    let go = () => {}
    before = (path) => path === '/api/command' && new Promise<void>((resolve) => (go = resolve))
    fireEvent.click(button)
    click('‘지울 일’ 삭제')
    click('확인')
    before = () => {}
    go()
    await waitFor(() => expect(status()).toBe('서버로 보냈어요 · 성공 1건·실패 0건'))
    expect(commands().map((c: { text: string }) => c.text)).toEqual(['먼저'])
    expect(loadState().state.commands!.map((c) => c.text)).toEqual(['먼저'])
  })
})
