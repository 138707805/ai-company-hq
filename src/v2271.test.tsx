// v2.27.1 #/wall 4AI 점등 바 · 새 창 링크 · 벽 모드 워치독 · 벽 위 AI 쪽지함(v2.27.3부터 승인·권한대행은 두 번 탭).
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { signSession } from '../functions/api/hq'
import App from './App'
import { TAP_HINT, TAP_WINDOW_MS } from './TapTwiceButton'
import { hashOf, outsideHash, readEntry } from './history'
import type { RelayMessage } from './relayBridge'
import { TOKEN, jar, mockServer } from './test-session'
import { WALL_IDLE_MS, WALL_KEY } from './wallMode'

const GOING = '/api/commands?pending=1&limit=20&action=instruct'
const at = '2026-12-29T05:00:00.000Z'
const job = (id: string, over: object = {}) => ({ id, at, action: 'instruct', status: 'running', text: `작업 ${id}`, ...over })

let duty: { acting: string | null; auto: boolean }
let going: object[] | null
let letters: RelayMessage[]
let posts: unknown[]

async function open(hash: string, signed = true) {
  const fetched = mockServer(async (url, init) => {
    if (url === '/api/live') return Response.json({ rev: 0, items: [], at, events: [], agents: [], checks: [], ...duty, transitions: [], autonomy: null })
    if (url === GOING) return going ? Response.json({ configured: true, commands: going }) : Response.json({ error: 'boom' }, { status: 500 })
    if (url.startsWith('/api/relay')) return Response.json({ configured: true, messages: letters })
    if (url === '/api/agent/acting') {
      const body = JSON.parse(String(init!.body)) as { ai: string | null }
      posts.push(body)
      duty.auto = body.ai === null
      return Response.json({ ok: true, ...duty, transitions: [] })
    }
    if (url === '/api/handover') return Response.json({ configured: true, packet: { acting: { ai: duty.acting, name: '피클', auto: duty.auto } } })
    return Response.json({ configured: true, ok: true, commands: [], messages: [], providers: {} })
  })
  if (signed) jar.cookie = `hq_session=${(await signSession(TOKEN, Date.now())).value}`
  location.hash = hash
  render(<App />)
  return fetched
}
const bar = () => within(screen.getByRole('region', { name: '4AI 실시간 상태' }))
const badge = () => document.querySelector('.wall-now')!
const chips = () => bar().getAllByRole('listitem').map((li) => `${li.textContent}${li.classList.contains('on') ? ' 초록' : ''}`)
const mailButton = () => screen.getByRole('button', { name: /^AI 쪽지함 안 읽음/ })
const approve = () => screen.queryByRole('button', { name: 'Cell-Scientist 승인' })
const toggle = () => document.querySelector<HTMLButtonElement>('.wall-switch')!
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
const fakeTimers = () => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
/** 가짜 타이머에 걸린 jsdom의 프레임을 흘려보내고 되돌린다. 남겨 두면 그 뒤로 requestAnimationFrame이 돌지 않는다. */
function realTimers() {
  if (vi.isFakeTimers()) act(() => vi.advanceTimersByTime(100))
  vi.useRealTimers()
}

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  duty = { acting: 'pickle', auto: true }
  going = []
  letters = []
  posts = []
})
afterEach(() => {
  realTimers()
  sessionStorage.clear()
  vi.unstubAllGlobals()
})

describe('① 4AI 점등 바', () => {
  it('총괄은 총괄, 진행 중인 지시를 맡은 AI는 작업 중으로 켜고 나머지는 대기로 끈다. AI를 적지 않은 클로드 코드 작업은 아무 칩도 켜지 않는다', async () => {
    going = [
      job('1', { ai: ['muse', 'pickle'] }), // 총괄이면서 작업도 있으면 총괄이 먼저다.
      job('2', { ai: ['claude'], status: 'queued' }),
      job('3', { tool: 'Claude Code', division: 'dev' }),
    ]
    await open('#/wall')
    await waitFor(() => expect(chips()).toEqual(['피클 총괄 초록', '듀엣 대기', '뮤즈 작업 중 초록', '닷츠 대기']))
    expect(badge()).toHaveTextContent('대행 ON · 피클')
    expect(badge()).toHaveClass('on')
    // 화면의 첫 요소다.
    expect(document.querySelector('.wall-frame')!.firstElementChild).toBe(screen.getByRole('region', { name: '4AI 실시간 상태' }))
  })

  it('고정이면 수동 배지(호박색)이고, 총괄 칩은 그대로 초록이다', async () => {
    duty = { acting: 'dots', auto: false }
    await open('#/wall')
    await waitFor(() => expect(badge()).toHaveTextContent('수동 · 닷츠'))
    expect(badge()).toHaveClass('manual')
    await waitFor(() => expect(chips()).toEqual(['피클 대기', '듀엣 대기', '뮤즈 대기', '닷츠 총괄 초록']))
  })

  it('로그인 전이나 서버가 답하지 않으면 모두 끄고 확인 중으로 적는다', async () => {
    const unknown = ['피클 확인 중', '듀엣 확인 중', '뮤즈 확인 중', '닷츠 확인 중']
    await open('#/wall', false)
    expect(badge()).toHaveTextContent('총괄 확인 중')
    expect(chips()).toEqual(unknown)
  })

  it('지시를 읽지 못하면 총괄만 켜고, 총괄을 답받지 못하면 전에 알던 총괄도 켜 두지 않는다', async () => {
    going = null
    await open('#/wall')
    await waitFor(() => expect(chips()).toEqual(['피클 총괄 초록', '듀엣 확인 중', '뮤즈 확인 중', '닷츠 확인 중']))
    duty.acting = null
    fireEvent(document, new Event('visibilitychange'))
    await waitFor(() => expect(badge()).toHaveTextContent('총괄 확인 중'))
    expect(chips()[0]).toBe('피클 확인 중')
  })

  it('상황판에는 나오지 않는다', async () => {
    await open('#/overview')
    expect(screen.getByRole('region', { name: '3칸 관제판' })).toBeVisible()
    expect(screen.queryByRole('region', { name: '4AI 실시간 상태' })).toBeNull()
  })
})

describe('② #/wall 링크는 새 창', () => {
  it('벽 안의 링크는 모두 새 창으로 열고, 앱 화면이면 해제 표시(?wall=0)를 붙인다', async () => {
    await open('#/wall', false)
    fireEvent.click(mailButton()) // 쪽지함 안의 로그인 링크까지 본다.
    const links = within(screen.getByTestId('wall')).getAllByRole('link')
    expect(links.length).toBeGreaterThan(5)
    for (const a of links) {
      expect([a.getAttribute('target'), a.getAttribute('rel')], a.textContent!).toEqual(['_blank', 'noopener noreferrer'])
      expect(a.getAttribute('href')).toMatch(/^http.*#\/\w+\?(.+&)?wall=0$/)
    }
    expect(screen.getByRole('link', { name: '초안 Cell-Scientist' })).toHaveAttribute('href', `${location.origin}/#/projects?status=review&wall=0`)
  })

  it('상황판에서는 전처럼 같은 창에서 옮긴다', async () => {
    await open('#/overview', false)
    const a = screen.getByRole('link', { name: '초안 Cell-Scientist' })
    expect([a.getAttribute('href'), a.getAttribute('target')]).toEqual(['#/projects?status=review', null])
    fireEvent.click(a)
    await waitFor(() => expect(location.hash).toBe('#/projects?status=review'))
  })

  it('새 창에서 로그인하고 벽으로 돌아오면 로그인된 것으로 바뀐다', async () => {
    await open('#/wall', false)
    expect(screen.getAllByText(/^로그인 필요/).length).toBeGreaterThan(0)
    jar.cookie = `hq_session=${(await signSession(TOKEN, Date.now())).value}`
    fireEvent(document, new Event('visibilitychange'))
    await waitFor(() => expect(screen.queryByText(/^로그인 필요/)).toBeNull())
  })
})

describe('③ 두 번 탭(더블탭) 실행 — v2.27.3', () => {
  it('승인: 첫 탭은 무장(armed·한 번 더·하단 안내)만 하고, 1.2초 안 두 번째 탭에 한 번 실행된다', async () => {
    await open('#/wall', false)
    fakeTimers()
    const button = approve()!
    fireEvent.click(button)
    expect(button).toHaveClass('armed')
    expect(button).toHaveTextContent('한 번 더')
    expect(button).toHaveAccessibleName('Cell-Scientist 승인')
    expect(screen.getByText(TAP_HINT)).toBeVisible()
    expect(localStorage.getItem('ai-company-hq:v1:projects')).toBeNull()
    await pass(TAP_WINDOW_MS - 1)
    fireEvent.click(approve()!)
    expect(approve()).toBeNull()
    expect(screen.getByText(/‘Cell-Scientist’ 승인 → /)).toBeVisible()
    // 같은 자리로 올라온 다음 줄 버튼은 한 번 탭에 무장만 하고 실행되지 않는다.
    const next = screen.getAllByRole('button', { name: / 승인$/ })
    fireEvent.click(next[0])
    expect(next[0]).toHaveClass('armed')
    await pass(TAP_WINDOW_MS * 2)
    expect(screen.getAllByRole('button', { name: / 승인$/ })).toHaveLength(next.length)
    expect(next[0]).not.toHaveClass('armed')
  })

  it('1.2초가 지나면 무장이 스스로 풀리고, 그 뒤 한 번 탭은 다시 무장만 한다', async () => {
    await open('#/wall', false)
    fakeTimers()
    const button = approve()!
    fireEvent.click(button)
    expect(button).toHaveClass('armed')
    await pass(TAP_WINDOW_MS)
    expect(approve()).not.toBeNull()
    expect(button).not.toHaveClass('armed')
    expect(button).toHaveTextContent('승인')
    fireEvent.click(button)
    expect(button).toHaveClass('armed')
    expect(approve()).not.toBeNull()
    await pass(TAP_WINDOW_MS - 1)
    fireEvent.click(approve()!)
    expect(approve()).toBeNull()
  })

  it('권한대행: 첫 탭은 무장만, 1.2초 안 두 번째 탭에 한 번 전환한다', async () => {
    await open('#/wall')
    await waitFor(() => expect(toggle()).toHaveTextContent('대행 ON · 피클'))
    expect(toggle()).toHaveAccessibleName('대행 ON · 피클 — 두 번 탭하면 권한대행 OFF 전환')
    fakeTimers()
    fireEvent.click(toggle())
    expect(toggle()).toHaveClass('armed')
    expect(toggle()).toHaveTextContent('한 번 더')
    expect(screen.getByText(TAP_HINT)).toBeVisible()
    expect(posts).toEqual([])
    await pass(TAP_WINDOW_MS - 1)
    fireEvent.click(toggle())
    await pass(0)
    expect(posts).toEqual([{ ai: 'pickle' }])
    expect(toggle()).not.toHaveClass('armed')
    realTimers()
    await waitFor(() => expect(badge()).toHaveTextContent('수동 · 피클'))
    expect(toggle()).toHaveTextContent('대행 OFF · 피클')
  })

  it('1.2초를 넘긴 두 번째 탭은 실행하지 않고 다시 무장만 한다', async () => {
    await open('#/wall')
    await waitFor(() => expect(toggle()).toHaveTextContent('대행 ON · 피클'))
    fakeTimers()
    fireEvent.click(toggle())
    await pass(TAP_WINDOW_MS)
    expect(posts).toEqual([])
    fireEvent.click(toggle())
    expect(posts).toEqual([])
    expect(toggle()).toHaveClass('armed')
    fireEvent.click(toggle())
    await pass(0)
    expect(posts).toEqual([{ ai: 'pickle' }])
    realTimers()
  })

  it('키보드(Enter/Space)가 만드는 click도 두 번 탭과 똑같이 동작한다', async () => {
    await open('#/wall', false)
    fakeTimers()
    const button = approve()!
    fireEvent.click(button) // 키보드 Enter/Space가 만드는 것과 같은 click
    expect(button).toHaveClass('armed')
    await pass(TAP_WINDOW_MS - 1)
    fireEvent.click(approve()!)
    expect(approve()).toBeNull()
  })

  it('상황판의 승인은 전처럼 한 번 탭이다', async () => {
    await open('#/overview', false)
    fireEvent.click(approve()!)
    expect(approve()).toBeNull()
  })
})

describe('④ 벽 모드 워치독', () => {
  const back = () => screen.queryByRole('button', { name: '벽으로' })

  it('벽 모드에서 다른 화면에 있으면 30초 입력이 없을 때 #/wall로 돌아간다. 입력하면 다시 30초를 센다', async () => {
    localStorage.setItem(WALL_KEY, '1')
    fakeTimers()
    await open('#/qa', false)
    expect(back()).toBeVisible()
    await pass(WALL_IDLE_MS - 1)
    fireEvent.pointerDown(document.body)
    await pass(WALL_IDLE_MS - 1)
    fireEvent.keyDown(document.body, { key: 'a' })
    await pass(WALL_IDLE_MS - 1)
    expect(location.hash).toBe('#/qa')
    await pass(1)
    expect(screen.getByTestId('wall')).toBeVisible()
    expect(location.hash).toBe('#/wall')
  })

  it('#/wall에 들어가면 켜지고, 벗어나면 ‘벽으로’가 보이며, 누르면 바로 돌아간다', async () => {
    await open('#/wall?wall=1', false)
    expect(location.hash).toBe('#/wall')
    expect(localStorage.getItem(WALL_KEY)).toBe('1')
    expect(back()).toBeNull()
    location.hash = '#/qa'
    await waitFor(() => expect(back()).toBeVisible())
    fireEvent.click(back()!)
    expect(screen.getByTestId('wall')).toBeVisible()
    await waitFor(() => expect(location.hash).toBe('#/wall'))
  })

  it('채팅에서 명령창이 열려 있어도 닫고 돌아가며, 히스토리에 창의 엔트리가 남지 않는다', async () => {
    localStorage.setItem(WALL_KEY, '1')
    await open('#/chat', false)
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true })
    expect(await screen.findByRole('dialog')).toBeVisible()
    await waitFor(() => expect(history.state.layer).toBe(1))
    fireEvent.click(screen.getByText('벽으로'))
    expect(screen.queryByRole('dialog')).toBeNull()
    await waitFor(() => expect([location.hash, history.state.layer]).toEqual(['#/wall', 0]))
    location.hash = '#/qa'
    await waitFor(() => expect(back()).toBeVisible())
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('?wall=0으로 연 창은 그 창에서만 끄고, 그 창에서 #/wall로 들어가면 다시 켠다', async () => {
    localStorage.setItem(WALL_KEY, '1')
    fakeTimers()
    await open('#/projects?status=review&wall=0', false)
    expect(location.hash).toBe('#/projects?status=review')
    expect([localStorage.getItem(WALL_KEY), sessionStorage.getItem(WALL_KEY)]).toEqual(['1', '0'])
    expect(back()).toBeNull()
    await pass(WALL_IDLE_MS * 2)
    expect(location.hash).toBe('#/projects?status=review')
    realTimers()
    location.hash = '#/wall'
    await screen.findByTestId('wall')
    expect(sessionStorage.getItem(WALL_KEY)).toBeNull()
    location.hash = '#/qa'
    await waitFor(() => expect(back()).toBeVisible())
  })

  it('새 창을 못 여는 배경화면 앱이 ?wall=0 링크를 벽 창에서 바로 열면 워치독은 꺼지지 않는다', async () => {
    await open('#/wall', false)
    location.hash = '#/qa?wall=0'
    await waitFor(() => expect(back()).toBeVisible())
    expect(sessionStorage.getItem(WALL_KEY)).toBeNull()
  })

  it('벽 모드를 켠 적이 없으면 버튼도 복귀도 없다', async () => {
    fakeTimers()
    await open('#/qa', false)
    expect(back()).toBeNull()
    await pass(WALL_IDLE_MS * 2)
    expect(location.hash).toBe('#/qa')
  })
})

describe('⑤ 벽 위의 AI 쪽지함', () => {
  const dialog = () => screen.queryByRole('dialog', { name: 'AI 쪽지함' })

  it('화면을 옮기지 않고 벽 위에 열리고, 닫기 버튼·바깥 탭·Escape·뒤로가기로 닫힌다', async () => {
    letters = [{ id: '1', from: 'claude', to: 'all', topic: '공지', body: '본문', needsReply: false, status: 'unread', createdAt: at }]
    await open('#/wall')
    await waitFor(() => expect(mailButton()).toHaveTextContent('안 읽음 1'))
    const show = async () => {
      fireEvent.click(mailButton())
      expect(dialog()).toBeVisible()
      await waitFor(() => expect(history.state.layer).toBe(1))
    }
    const closed = async () => {
      await waitFor(() => expect(dialog()).toBeNull())
      await waitFor(() => expect(history.state?.layer ?? 0).toBe(0)) // 처음 연 엔트리에는 상태가 없다.
      expect(location.hash).toBe('#/wall')
    }
    await show()
    // 안쪽을 눌러도, 누른 버튼이 사라져도 닫히지 않는다.
    fireEvent.click(within(dialog()!).getByText('본문'))
    fireEvent.click(within(dialog()!).getByRole('button', { name: /^피클/ }))
    fireEvent.change(within(dialog()!).getByLabelText('보내는 AI'), { target: { value: 'muse' } })
    fireEvent.change(within(dialog()!).getByLabelText('쪽지 본문'), { target: { value: '입력' } })
    expect(within(dialog()!).getByLabelText('쪽지 본문')).toHaveValue('입력')
    expect(bar().getAllByRole('listitem')).toHaveLength(4)
    fireEvent.click(within(dialog()!).getByRole('button', { name: 'AI 쪽지함 닫기' }))
    await closed()
    await waitFor(() => expect(mailButton()).toHaveFocus())
    await show()
    fireEvent.click(badge())
    await closed()
    await show()
    fireEvent.keyDown(dialog()!, { key: 'Escape' })
    await closed()
    await show()
    history.back()
    await closed()
    await show()
    fireEvent.click(mailButton())
    await closed()
  })

  it('상황판에서는 전처럼 칸 아래에 펼쳐진다', async () => {
    await open('#/overview')
    fireEvent.click(mailButton())
    expect(screen.getByRole('region', { name: 'AI 쪽지함' })).toBeVisible()
    expect(dialog()).toBeNull()
  })
})

describe('⑥ 벽 모드 주소', () => {
  it('#/wall?wall=1은 벽이고, ?wall=0은 화면과 필터를 그대로 두고 해제 표시만 읽는다', () => {
    const at = { layer: 0, base: [] }
    expect(readEntry('#/wall?wall=1', null)).toEqual({ tab: 'chat', wall: true, ...at })
    expect(readEntry('#/qa?wall=0', null)).toEqual({ tab: 'qa', wallOff: true, ...at })
    expect(readEntry('#/projects?status=review&wall=0', null)).toEqual({ tab: 'projects', status: 'review', wallOff: true, ...at })
    expect(readEntry('#/projects?division=legal&wall=0', null)).toEqual({ tab: 'legal', wallOff: true, ...at })
    expect(readEntry('#/qa?wall=2', null)).toEqual({ tab: 'chat', ...at })
    expect([outsideHash({ tab: 'qa' }), outsideHash({ tab: 'projects', status: 'review' })]).toEqual(['#/qa?wall=0', '#/projects?status=review&wall=0'])
    expect(hashOf('qa', readEntry('#/qa?wall=0', null))).toBe('#/qa')
  })
})
