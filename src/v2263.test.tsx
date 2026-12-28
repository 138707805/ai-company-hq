import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { signSession } from '../functions/api/hq'
import App from './App'
import { TOKEN, jar, mockServer } from './test-session'

const at = '2026-12-28T05:00:00.000Z'
const PICKLE = { acting: 'pickle', auto: true, transitions: [] }
const DUET = { acting: 'claude', auto: false, transitions: [] }
const liveOf = (duty: object) => Response.json({ rev: 0, items: [], at, events: [], agents: [{ id: 'pickle', seen: at }], checks: [], ...duty })

beforeEach(() => localStorage.clear())
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

async function open(tab: 'chat' | 'overview', live: () => Response | Promise<Response>, acting: (ai: string | null) => Response | Promise<Response>) {
  mockServer(async (url, init) => {
    if (url === '/api/live') return live()
    if (url === '/api/agent/acting') return acting(JSON.parse(String(init?.body)).ai)
    return Response.json({ configured: true, commands: [], messages: [], count: 0, providers: {} })
  })
  jar.cookie = `hq_session=${(await signSession(TOKEN, Date.now())).value}`
  location.hash = `#/${tab}`
  render(<App />)
  const group = await screen.findByRole('group', { name: '총괄 한 번에 교대' })
  await waitFor(() => expect(group).toHaveTextContent('지금 피클 총괄 · 자동 교대'))
  return { group, status: within(group).getByRole('status'), button: (name: string) => within(group).getByRole('button', { name }) }
}
const DUET_BUTTON = '총괄을 듀엣으로 바꾸기'
const AUTO_BUTTON = '자동 교대로 되돌리기'

describe('v2.26.3 총괄 한 번 터치 교대', () => {
  it.each(['chat', 'overview'] as const)('%s 맨 위에서 확인 창 없이 한 번 눌러 바꾸고, 서버가 답한 뒤에만 바뀐 것으로 보이며, 자동으로 되돌린다', async (tab) => {
    let duty: object = PICKLE
    const pins: unknown[] = []
    let answer!: () => void
    const { group, button, status } = await open(tab, () => liveOf(duty), async (ai) => {
      pins.push(ai)
      await new Promise<void>((resolve) => (answer = resolve))
      duty = ai ? { ...DUET, acting: ai } : PICKLE
      return Response.json({ ok: true, ...duty })
    })
    expect(button(AUTO_BUTTON)).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(button(DUET_BUTTON))
    await waitFor(() => expect(pins).toEqual(['claude']))
    expect(status).toHaveTextContent('듀엣 전환 중')
    expect(button(DUET_BUTTON)).toHaveAttribute('aria-pressed', 'false')
    expect(button(DUET_BUTTON)).toBeDisabled()
    await act(async () => answer())
    await waitFor(() => expect(group).toHaveTextContent('지금 듀엣 총괄 · 고정'))
    expect(button(DUET_BUTTON)).toHaveAttribute('aria-pressed', 'true')
    expect(document.querySelector('.mode-now')).toHaveTextContent('듀엣')

    fireEvent.click(button(AUTO_BUTTON))
    await waitFor(() => expect(pins).toEqual(['claude', null]))
    await act(async () => answer())
    await waitFor(() => expect(group).toHaveTextContent('지금 피클 총괄 · 자동 교대'))
  })

  it.each([
    ['서버 오류', () => Response.json({ error: 'db_missing' }, { status: 501 })],
    ['바뀌지 않은 총괄을 답함', () => Response.json({ ok: true, ...PICKLE })],
    ['총괄이 없는 답', () => Response.json({ ok: true })],
  ])('%s이면 실패와 지금 총괄을 적고 바뀐 것으로 보이지 않는다', async (_, reply) => {
    const { button, status } = await open('chat', () => liveOf(PICKLE), reply)
    fireEvent.click(button(DUET_BUTTON))
    await waitFor(() => expect(status).toHaveTextContent('듀엣 전환 실패 · 지금 피클 총괄 · 자동 교대'))
    expect(status).toHaveClass('error')
    expect(button(DUET_BUTTON)).toHaveAttribute('aria-pressed', 'false')
    expect(screen.queryByText(/총괄을 .*고정했습니다/)).toBeNull()
  })

  it('답은 실패했지만 서버에서 바뀌었으면 바로 다시 읽어 바뀐 총괄을 보인다', async () => {
    let duty: object = PICKLE
    const { button, status } = await open('chat', () => liveOf(duty), () => {
      duty = DUET
      return Response.json({ error: 'x' }, { status: 500 })
    })
    fireEvent.click(button(DUET_BUTTON))
    await waitFor(() => expect(status).toHaveTextContent('지금 듀엣 총괄 · 고정'))
    expect(status).not.toHaveTextContent('실패')
  })

  it('바꾸기 전에 물어본 늦은 답이 바뀐 총괄을 되돌려 보이지 않는다', async () => {
    let late: ((r: Response) => void) | undefined
    let hold = false
    const { button, status } = await open('chat', () => (hold ? new Promise<Response>((resolve) => (late = resolve)) : liveOf(PICKLE)), () => Response.json({ ok: true, ...DUET }))
    hold = true
    fireEvent(document, new Event('visibilitychange'))
    await waitFor(() => expect(late).toBeTruthy())
    fireEvent.click(button(DUET_BUTTON))
    await waitFor(() => expect(status).toHaveTextContent('지금 듀엣 총괄 · 고정'))
    await act(async () => late!(liveOf(PICKLE)))
    expect(status).toHaveTextContent('지금 듀엣 총괄 · 고정')
  })

  it('로그인하기 전에는 보이지 않는다', () => {
    mockServer(() => Response.json({}))
    location.hash = '#/overview'
    render(<App />)
    expect(screen.queryByRole('group', { name: '총괄 한 번에 교대' })).toBeNull()
  })
})
