import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { signSession } from '../functions/api/hq'
import App from './App'
import { chatBubbles } from './chat'
import { COMPLETION_ESTIMATE, pickupEtaLine } from './pickup'
import { TOKEN, jar, mockServer } from './test-session'

const at = '2026-12-28T05:00:00.000Z' // KST 14:00
const ALL_ON: Record<string, boolean> = { 'workers-ai': true, groq: true, openrouter: true, gemini: true, gamma: true }
const open = (hash: string) => {
  location.hash = hash
  return render(<App />)
}
async function openSigned(hash: string) {
  jar.cookie = `hq_session=${(await signSession(TOKEN, Date.now())).value}`
  return open(hash)
}
const base = async (url: string) => {
  if (url === '/api/providers') return Response.json({ configured: true, providers: ALL_ON })
  return Response.json({ configured: true, commands: [], messages: [] })
}
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})
beforeEach(() => {
  localStorage.clear()
})

describe('v2.26.2 대기 지시 수거 예상 한 줄(src/pickup.ts)', () => {
  it('수거 예상 HH:MM (약 N분 후) · 예상 완료: 단순 질문 1~3분 / 개발·제작 15~30분', () => {
    expect(pickupEtaLine(Date.parse('2026-12-28T05:05:00.000Z'))).toBe('수거 예상 14:14 (약 9분 후) · 예상 완료: 단순 질문 1~3분 / 개발·제작 15~30분')
    expect(COMPLETION_ESTIMATE).toBe('예상 완료: 단순 질문 1~3분 / 개발·제작 15~30분')
    // 1분 미만일 때만 곧 수거
    expect(pickupEtaLine(Date.parse('2026-12-28T05:13:30.000Z'))).toBe(`수거 예상 14:14 (곧 수거) · ${COMPLETION_ESTIMATE}`)
  })
})

describe('v2.26.2 중복 대표 말풍선 제거 · 대기 말풍선 ETA(src/chat.ts)', () => {
  const now = Date.parse('2026-12-28T05:05:00.000Z')
  const text = '실익관리부가 혜택을 잘 안가져와. 어떻게 된거야?'

  it('대기 지시 말풍선에 수거 예상·예상 완료 한 줄이 붙는다', () => {
    const bs = chatBubbles([{ id: 'c1', at, text, status: 'queued', note: '', division: 'benefits' }], [], now)
    const reply = bs.find((b) => b.kind === 'instruct')!
    expect(reply.text).toBe(['지시 접수됨 · 실익관리부 · 15분 자동 수거 대기', pickupEtaLine(now)].join('\n'))
    expect(reply.text).toContain('수거 예상 14:14 (약 9분 후) · 예상 완료: 단순 질문 1~3분 / 개발·제작 15~30분')
  })

  it('commandId 없이 저장된 옛 대표 대화가 같은 시각·같은 글의 지시 말풍선과 겹치면 한 번만 그린다', () => {
    const bs = chatBubbles(
      [{ id: 'c1', at, text, status: 'queued', note: '', division: 'benefits' }],
      [
        { id: 'm1', at, role: 'user', kind: 'question', text },
        { id: 'm2', at, role: 'secretary', kind: 'instruct', commandId: 'c1', text: '지시 접수됨 · 실익관리부 · 15분 자동 수거 대기' },
      ],
      now,
    )
    expect(bs.filter((b) => b.side === 'right')).toHaveLength(1)
    expect(bs.filter((b) => b.side === 'right')[0].key).toBe('c-c1-q')
    expect(bs.filter((b) => b.kind === 'instruct')).toHaveLength(1)
  })

  it('같은 시각·같은 대표 글이 연달아 와도 하나로 합치고, 시각이 다르면 따로 둔다', () => {
    const bs = chatBubbles(
      [],
      [
        { id: 'm1', at, role: 'user', kind: 'question', text: '같은 말' },
        { id: 'm2', at, role: 'user', kind: 'question', text: '같은 말' },
        { id: 'm3', at: '2026-12-28T05:01:00.000Z', role: 'user', kind: 'question', text: '같은 말' },
      ],
      now,
    )
    expect(bs.filter((b) => b.side === 'right')).toHaveLength(2)
  })
})

describe('v2.26.2 말풍선 전체 전문 보기 버튼은 실제로 잘린 긴 글에만', () => {
  const SHORT = '실익관리부가 혜택을 잘 안가져와. 어떻게 된거야?'
  const LONG = '아주 긴 보고 문장을 여러 번 이어 쓴 본문입니다. '.repeat(12)
  let origScroll: PropertyDescriptor | undefined
  let origClient: PropertyDescriptor | undefined
  beforeEach(() => {
    origScroll = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollHeight')
    origClient = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientHeight')
    // jsdom에는 레이아웃이 없으니, 다섯 줄(약 120자)을 넘는 clamp 문단만 세로로 넘친 것으로 흉내 낸다.
    Object.defineProperty(HTMLElement.prototype, 'scrollHeight', {
      configurable: true,
      get(this: HTMLElement) {
        return this.classList?.contains('clamp') && (this.textContent ?? '').length > 120 ? 240 : 40
      },
    })
    Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => 40 })
  })
  afterEach(() => {
    if (origScroll) Object.defineProperty(HTMLElement.prototype, 'scrollHeight', origScroll)
    else delete (HTMLElement.prototype as { scrollHeight?: unknown }).scrollHeight
    if (origClient) Object.defineProperty(HTMLElement.prototype, 'clientHeight', origClient)
    else delete (HTMLElement.prototype as { clientHeight?: unknown }).clientHeight
  })

  it('짧은 대기 말풍선에는 버튼이 없고, 다섯 줄을 넘어 잘린 긴 글에만 버튼이 붙는다', async () => {
    mockServer(async (url) => {
      if (url === '/api/providers') return Response.json({ configured: true, providers: ALL_ON })
      if (url === '/api/chat') return Response.json({ configured: true, messages: [] })
      if (url === '/api/commands?action=instruct&limit=60') {
        return Response.json({
          configured: true,
          commands: [
            { id: 'c1', at, action: 'instruct', status: 'queued', text: SHORT, division: 'benefits' },
            { id: 'c2', at: '2026-12-28T05:02:00.000Z', action: 'instruct', status: 'done', text: '긴 보고 정리해 줘', division: 'dev', note: LONG },
          ],
        })
      }
      return base(url)
    })
    await openSigned('#/chat')
    await waitFor(() => expect(document.querySelectorAll('.chat-row')).toHaveLength(4))
    const rows = [...document.querySelectorAll('.chat-row')]
    const shortRows = rows.filter((r) => r.classList.contains('right') && (r.textContent ?? '').includes(SHORT))
    expect(shortRows).toHaveLength(1)
    const ackRow = rows.find((r) => (r.textContent ?? '').includes('지시 접수됨'))!
    expect(ackRow).toBeTruthy()
    for (const row of [shortRows[0], ackRow]) {
      expect(row.querySelector('.bubble-text')).toHaveClass('clamp')
      expect(row.querySelector('.bubble-open')).toBeNull()
    }
    const buttons = [...document.querySelectorAll('.bubble-open')]
    expect(buttons).toHaveLength(1)
    expect(buttons[0].closest('.chat-row')).toHaveTextContent(LONG.slice(0, 30))
    fireEvent.click(buttons[0])
    expect(await screen.findByRole('dialog')).toBeInTheDocument()
  })
})

describe('v2.26.2 #/wall 초경량 · 터치 선택 방지', () => {
  it('비로그인 안내는 2줄(두 span)로 나뉘고 문구가 그대로다', () => {
    mockServer()
    open('#/wall')
    const login = document.querySelector('.wall-login')!
    expect(login.querySelectorAll('span')).toHaveLength(2)
    expect(login).toHaveTextContent('로그인 필요 · 실시간 표시는 로그인 후 켜집니다')
    expect(login).toHaveTextContent('(지금은 정적 조직도)')
  })
})

// v2.27.1: 벽에서는 두 번 탭 대신 0.8초 길게 누르기로 전환했다가, v2.27.3부터 1.2초 안 두 번 탭(더블탭)으로 바꿨다. 상황판은 전처럼 두 번 탭(2.5초)이다.
describe('v2.26.2 #/wall 권한대행 ON/OFF 스위치', () => {
  it('비로그인: 탭해도 상태가 바뀌지 않고 아무 요청도 보내지 않는다', () => {
    const fetched = mockServer()
    open('#/wall')
    const sw = document.querySelector<HTMLButtonElement>('.wall-switch')!
    expect(sw).toHaveAttribute('aria-disabled', 'true')
    fireEvent.click(sw)
    expect(document.querySelector('.wall-switch-msg')).toBeNull()
    expect(document.querySelector('.wall-acting')).toHaveTextContent('총괄 미확인')
    expect(fetched.mock.calls.some(([u]) => String(u).includes('/api/agent/acting'))).toBe(false)
  })

  it('로그인: 첫 탭은 안내만, 1.2초 안 두 번째 탭에 POST /api/agent/acting(auto 유지·총괄 유지) → /api/handover 반영, 다시 두 번 탭하면 대행 ON', async () => {
    let manual = false
    const posts: unknown[] = []
    const handovers: number[] = []
    mockServer(async (url, init) => {
      if (url === '/api/live') return Response.json({ rev: 0, items: [], at, events: [], agents: [{ id: 'pickle', seen: at }], checks: [], acting: 'pickle', auto: !manual, transitions: [], autonomy: null })
      if (url === '/api/commands?pending=1') return Response.json({ configured: true, commands: [] })
      if (url === '/api/agent/acting' && init?.method === 'POST') {
        const body = JSON.parse(String(init.body)) as { ai: string | null }
        posts.push(body)
        manual = body.ai !== null
        return Response.json({ ok: true, acting: body.ai ?? 'pickle', auto: !manual, transitions: [] })
      }
      if (url === '/api/handover') {
        handovers.push(Date.now())
        return Response.json({ configured: true, packet: { acting: { ai: 'pickle', name: '피클', auto: !manual } } })
      }
      return base(url)
    })
    await openSigned('#/wall')
    await waitFor(() => expect(document.querySelector('.wall-acting')).toHaveTextContent('대행 ON · 피클'))
    const sw = () => document.querySelector<HTMLButtonElement>('.wall-switch')!
    expect(sw()).toHaveAttribute('aria-disabled', 'false')
    // 탭: 상태 변화 없음, 무장과 안내만
    fireEvent.click(sw())
    expect(sw()).toHaveClass('armed')
    expect(sw()).toHaveTextContent('한 번 더')
    expect(posts).toHaveLength(0)
    expect(handovers).toHaveLength(0)
    expect(document.querySelector('.wall-now')).toHaveTextContent('대행 ON · 피클')
    expect(screen.getByText('한 번 더 누르면 실행됩니다')).toBeVisible()
    // 두 번째 탭: auto OFF — 지금 총괄(피클)을 그대로 수동 고정
    fireEvent.click(sw())
    await waitFor(() => expect(posts).toHaveLength(1), { timeout: 3000 })
    expect(posts[0]).toEqual({ ai: 'pickle' })
    await waitFor(() => expect(document.querySelector('.wall-acting')).toHaveTextContent('대행 OFF · 피클'))
    expect(document.querySelector('.wall-acting')).toHaveClass('tone-off')
    await waitFor(() => expect(document.querySelector('.wall-switch-msg')).toHaveTextContent('대행 OFF · 총괄 피클'))
    expect(handovers).toHaveLength(1)
    // 다시 두 번 탭: auto ON — 고정 해제(ai: null)
    fireEvent.click(sw())
    expect(posts).toHaveLength(1)
    fireEvent.click(sw())
    await waitFor(() => expect(posts).toHaveLength(2), { timeout: 3000 })
    expect(posts[1]).toEqual({ ai: null })
    await waitFor(() => expect(document.querySelector('.wall-acting')).toHaveTextContent('대행 ON · 피클'))
    expect(document.querySelector('.wall-acting')).toHaveClass('tone-on')
    expect(handovers).toHaveLength(2)
  })

  it('전환이 실패하면 상태를 바꾸지 않고 정직한 오류 문구를 보여 준다', async () => {
    mockServer(async (url, init) => {
      if (url === '/api/live') return Response.json({ rev: 0, items: [], at, events: [], agents: [{ id: 'pickle', seen: at }], checks: [], acting: 'pickle', auto: true, transitions: [], autonomy: null })
      if (url === '/api/commands?pending=1') return Response.json({ configured: true, commands: [] })
      if (url === '/api/agent/acting' && init?.method === 'POST') return Response.json({ error: 'db_missing' }, { status: 501 })
      return base(url)
    })
    await openSigned('#/wall')
    await waitFor(() => expect(document.querySelector('.wall-acting')).toHaveTextContent('대행 ON · 피클'))
    fireEvent.click(document.querySelector('.wall-switch')!)
    fireEvent.click(document.querySelector('.wall-switch')!)
    await waitFor(() => expect(document.querySelector('.wall-switch-msg')).toHaveTextContent(/전환하지 못했습니다/), { timeout: 3000 })
    expect(document.querySelector('.wall-switch-msg')).toHaveClass('error')
    expect(document.querySelector('.wall-acting')).toHaveTextContent('대행 ON · 피클')
    expect(document.querySelector('.wall-acting')).toHaveClass('tone-on')
  })
})
