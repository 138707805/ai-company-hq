import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { signSession } from '../functions/api/hq'
import App from './App'
import { DIVISIONS } from './data'
import { nextPickup, pickupLabel, PICKUP_EVERY_MS } from './pickup'
import { TOKEN, jar, mockServer } from './test-session'

const at = '2026-12-28T05:00:00.000Z'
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

describe('v2.26.1 다음 수거 예상(src/pickup.ts) — v2.26.2 실제 감시기 경계(:14·:29·:44·:59) 기준', () => {
  it('KST 14:05에는 다음 경계 14:14까지 9분 뒤로 적고, 피클 신호(heartbeat)가 있어도 경계 기준만 쓴다', () => {
    const now = Date.parse('2026-12-28T05:05:00.000Z') // KST 14:05
    const eta = nextPickup(now, new Date(now - 5 * 60_000).toISOString())
    expect(eta).toEqual({ leftMs: 9 * 60_000, at: Date.parse('2026-12-28T05:14:00.000Z'), basis: 'boundary' })
    expect(pickupLabel(eta)).toBe('다음 수거 약 9분 후 (14:14 예상)')
    expect(pickupLabel(nextPickup(now, null))).toBe('다음 수거 약 9분 후 (14:14 예상)')
  })

  it('경계는 매시 :14·:29·:44·:59이고, 1분 미만일 때만 곧 수거, 경계를 지나면 다음 경계로 넘어간다', () => {
    const at = (kst: string) => Date.parse(kst + '+09:00')
    expect(pickupLabel(nextPickup(at('2026-12-28T14:13:30')))).toBe('다음 수거 곧 수거')
    expect(pickupLabel(nextPickup(at('2026-12-28T14:14:00')))).toBe('다음 수거 곧 수거')
    const just = nextPickup(at('2026-12-28T14:14:01'))
    expect(just.at).toBe(at('2026-12-28T14:29'))
    expect(pickupLabel(just)).toBe('다음 수거 약 15분 후 (14:29 예상)')
    expect(pickupLabel(nextPickup(at('2026-12-28T14:44:00')))).toBe('다음 수거 곧 수거')
    expect(nextPickup(at('2026-12-28T14:44:01')).at).toBe(at('2026-12-28T14:59'))
    expect(nextPickup(at('2026-12-28T14:59:01')).at).toBe(at('2026-12-28T15:14'))
    // heartbeat가 15분 넘게 오래돼도 옛 :00·:15·:30·:45 경계를 곧 수거로 보여 주지 않는다.
    const stale = nextPickup(at('2026-12-28T14:29:30'), new Date(at('2026-12-28T14:05:00')).toISOString())
    expect(stale.at).toBe(at('2026-12-28T14:44'))
    expect(pickupLabel(stale)).toBe('다음 수거 약 15분 후 (14:44 예상)')
    expect(PICKUP_EVERY_MS).toBe(15 * 60_000)
  })
})

describe('v2.26.1 #/wall 실시간 블랙 조직도 배경화면 모드', () => {
  it('비로그인: 크롬(헤더·탭바·푸터) 없이 정적 조직도·3색 범례와 로그인 필요 안내만 보여 주고 서버를 부르지 않는다', async () => {
    const fetched = mockServer()
    open('#/wall')
    const wall = screen.getByTestId('wall')
    expect(document.querySelector('header.top')).toBeNull()
    expect(document.querySelector('nav')).toBeNull()
    expect(document.querySelector('footer')).toBeNull()
    expect(screen.getByRole('heading', { level: 1, name: '총괄 비서실' })).toBeVisible()
    expect(wall).toHaveTextContent('CEO (범용)')
    expect(wall).toHaveTextContent('피클 → 듀엣 → 뮤즈 → GPT 닷츠')
    for (const name of ['보안실', '검수실', '법무실', ...DIVISIONS.map((d) => d.name)]) expect(wall, name).toHaveTextContent(name)
    expect(wall).not.toHaveTextContent('BY')
    expect(wall.querySelectorAll('.wall-card')).toHaveLength(11)
    expect(wall.querySelector('.wall-card.running')).toBeNull()
    expect(wall).toHaveTextContent('로그인 필요')
    const legend = screen.getByRole('list', { name: '3색 자율 판단 범례' })
    expect([...legend.querySelectorAll('li')].map((li) => li.textContent)).toEqual(['자동 실행', '1탭 대기', '무조건 보류'])
    // 비로그인은 /api/commands·/api/live를 부르지 않는다(로그인 확인만).
    const urls = fetched.mock.calls.map(([u]) => String(u))
    expect(urls).not.toContain('/api/commands?pending=1')
    expect(urls).not.toContain('/api/live')
    // 돌아가기 링크는 조직도로 간다(v2.27.1: 새 창).
    expect(screen.getByRole('link', { name: '조직도로 돌아가기' })).toHaveAttribute('href', expect.stringMatching(/#\/org\?wall=0$/))
  })

  it('로그인: /api/live와 /api/commands?pending=1을 읽어 running 작업이 있는 부 카드만 초록으로 켜고 총괄·권한대행 상태를 적는다', async () => {
    let duty = { acting: 'pickle', auto: true, transitions: [] as object[] }
    const fetched = mockServer(async (url) => {
      if (url === '/api/live') {
        return Response.json({ rev: 0, items: [], at, events: [], agents: [{ id: 'pickle', seen: new Date(Date.now() - 3 * 60_000).toISOString() }], checks: [], ...duty, autonomy: null })
      }
      if (url === '/api/commands?pending=1') {
        return Response.json({
          configured: true,
          commands: [
            { id: 'c1', at, action: 'instruct', status: 'running', text: '개발부 작업', division: 'dev' },
            { id: 'c2', at, action: 'instruct', status: 'done', text: '끝난 작업', division: 'media' },
            { id: 'c3', at, action: 'instruct', status: 'running', text: '분류 안 됨', division: '' },
            { id: 'c4', at, action: 'instruct', status: 'queued', text: '대기', division: 'intel' },
          ],
        })
      }
      return base(url)
    })
    await openSigned('#/wall')
    await waitFor(() => expect(document.querySelector('.wall-card[data-unit="dev"]')).toHaveClass('running'))
    expect(document.querySelector('.wall-card[data-unit="media"]')).not.toHaveClass('running')
    expect(document.querySelector('.wall-card[data-unit="intel"]')).not.toHaveClass('running')
    expect(document.querySelectorAll('.wall-card.running')).toHaveLength(1)
    expect(document.querySelector('.wall-acting')).toHaveTextContent('대행 ON · 피클')
    expect(document.querySelector('.wall-ranks .now')).toHaveTextContent('피클')
    expect(document.body).not.toHaveTextContent('로그인 필요')
    // 폴링 본문: 남은 항목 없이 since만 크게 주고 changes는 비어 있다.
    const liveCall = fetched.mock.calls.find(([u]) => String(u) === '/api/live')
    expect(JSON.parse(String(liveCall![1]!.body))).toEqual({ since: 999_999_999, changes: [] })
    expect(fetched.mock.calls.some(([u]) => String(u) === '/api/commands?pending=1')).toBe(true)
  })

  it('수동 고정이면 총괄 비서실 줄에 ‘수동 · 뮤즈’로 적는다', async () => {
    mockServer(async (url) => {
      if (url === '/api/live') return Response.json({ rev: 0, items: [], at, events: [], agents: [{ id: 'muse', seen: at }], checks: [], acting: 'muse', auto: false, transitions: [], autonomy: null })
      if (url === '/api/commands?pending=1') return Response.json({ configured: true, commands: [] })
      return base(url)
    })
    await openSigned('#/wall')
    await waitFor(() => expect(document.querySelector('.wall-acting')).toHaveTextContent('수동 · 뮤즈'))
    expect(document.querySelector('.wall-ranks .now')).toHaveTextContent('뮤즈')
    expect(document.querySelectorAll('.wall-card.running')).toHaveLength(0)
  })

  it('조직도 화면의 ‘배경화면 모드 열기’로 열리고, 열면 크롬이 사라진다', async () => {
    mockServer(async (url) => base(url))
    await openSigned('#/org')
    expect(document.querySelector('header.top')).not.toBeNull()
    const link = screen.getByRole('link', { name: '조직도 배경화면 모드 열기' })
    expect(link).toHaveAttribute('href', '#/wall')
    fireEvent.click(link)
    await waitFor(() => expect(location.hash).toBe('#/wall'))
    expect(screen.getByTestId('wall')).toBeVisible()
    expect(document.querySelector('header.top')).toBeNull()
    expect(document.querySelector('nav')).toBeNull()
  })
})

describe('v2.26.1 헤더 권한대행 상태 배지', () => {
  it('대행 ON이면 ‘대행 ON · 피클’(초록 톤) 링크이고, 누르면 권한대행 현황이 있는 상황판으로 간다', async () => {
    mockServer(async (url) => {
      if (url === '/api/live') return Response.json({ rev: 0, items: [], at, events: [], agents: [{ id: 'pickle', seen: at }], checks: [], acting: 'pickle', auto: true, transitions: [], autonomy: null })
      return base(url)
    })
    await openSigned('#/org')
    const badge = document.querySelector<HTMLAnchorElement>('.mode-now')!
    expect(badge.tagName).toBe('A')
    expect(badge).toHaveAttribute('href', '#/overview')
    await waitFor(() => expect(badge).toHaveTextContent('대행 ON · 피클'))
    expect(badge.className).toContain('tone-on')
    expect(badge).toHaveAccessibleName('권한대행 ON · 지금 총괄 피클. 권한대행 현황 열기')
    fireEvent.click(badge)
    await waitFor(() => expect(location.hash).toBe('#/overview'))
    expect(screen.getByRole('heading', { level: 2, name: '상황판' })).toBeVisible()
  })

  it('수동 고정이면 ‘수동 · 듀엣’(주홍 톤), 권한대행 모드를 끄면 ‘대행 OFF · 피클’(회색 톤)이다', async () => {
    let duty = { acting: 'claude', auto: false, transitions: [] as object[] }
    mockServer(async (url) => {
      if (url === '/api/live') return Response.json({ rev: 0, items: [], at, events: [], agents: [{ id: 'claude', seen: at }], checks: [], ...duty, autonomy: null })
      if (url === '/api/providers') return Response.json({ configured: true, providers: ALL_ON })
      return base(url)
    })
    await openSigned('#/overview')
    const badge = document.querySelector<HTMLAnchorElement>('.mode-now')!
    await waitFor(() => expect(badge).toHaveTextContent('수동 · 듀엣'))
    expect(badge.className).toContain('tone-manual')
    // 권한대행 스위치를 끄면(기본 OFF → 켬 → 끔) ‘대행 OFF · 피클’이 된다.
    const sw = screen.getByRole('switch', { name: /권한대행 모드/ })
    fireEvent.click(sw)
    expect(document.querySelector('.mode-now')).toHaveTextContent('수동 · 듀엣')
    fireEvent.click(sw)
    expect(document.querySelector('.mode-now')).toHaveTextContent('대행 OFF · 듀엣')
    expect(document.querySelector('.mode-now')).toHaveClass('tone-off')
  })
})

describe('v2.26.1 채팅 · 명령창 긴급 토글과 다음 수거 표시', () => {
  const seen = () => new Date(Date.now() - 5 * 60_000).toISOString()
  it('채팅 상단에 다음 수거 예상을 보여 주고, 긴급 토글을 켜면 안내·priority: urgent·1차 분류·긴급 배지가 동작하고 보낸 뒤 꺼진다', async () => {
    const posts: unknown[] = []
    let sent = false
    mockServer(async (url, init) => {
      if (url === '/api/live') return Response.json({ rev: 0, items: [], at, events: [], agents: [{ id: 'pickle', seen: seen() }], checks: [], acting: 'pickle', auto: true, transitions: [], autonomy: null })
      if (url === '/api/providers') return Response.json({ configured: true, providers: ALL_ON })
      if (url === '/api/chat' && (!init?.method || init.method === 'GET')) return Response.json({ configured: true, messages: [] })
      if (url === '/api/chat' && init?.method === 'POST') {
        posts.push(JSON.parse(String(init.body)))
        sent = true
        return Response.json({
          configured: true, ok: true, instruction: true, commandId: 'c9', status: 'queued', priority: 'urgent',
          triage: { tier: 'green', label: '자동 실행', reason: '요약·정리(요약) 규칙', provider: 'rule' },
          reply: { id: 'r9', at, role: 'secretary', kind: 'instruct', commandId: 'c9', text: '[긴급] 접수됨 · 1차 분류 자동 실행' },
        })
      }
      if (url === '/api/commands?action=instruct&limit=60') {
        return Response.json({ configured: true, commands: sent ? [{ id: 'c9', at, action: 'instruct', status: 'queued', text: '안양 날씨 요약해 줘', division: 'intel', priority: 'urgent', note: '[긴급] [자동 실행] 왜 요약·정리(요약) 규칙' }] : [] })
      }
      return base(url)
    })
    await openSigned('#/chat')
    await screen.findByText('아직 대화가 없습니다. 아래에 메시지를 보내 보세요.')
    const eta = document.querySelector('.chat-eta')!
    await waitFor(() => expect(eta).toHaveTextContent(/다음 수거 (?:약 \d+분 후 \(\d{2}:\d{2} 예상\)|곧 수거)/))
    const urgent = screen.getByRole('button', { name: '긴급' })
    expect(urgent).toHaveAttribute('aria-pressed', 'false')
    expect(document.querySelector('.urgent-note')).toBeNull()
    fireEvent.click(urgent)
    expect(urgent).toHaveAttribute('aria-pressed', 'true')
    expect(urgent).toHaveClass('on')
    expect(document.querySelector('.urgent-note')).toHaveTextContent('피클 본체 수거는 15분 주기 · 긴급은 즉시 1차 접수·상단 우선 정렬됩니다.')
    fireEvent.change(screen.getByLabelText('메시지'), { target: { value: '안양 날씨 요약해 줘' } })
    fireEvent.click(screen.getByRole('button', { name: '보내기' }))
    await waitFor(() => expect(posts).toHaveLength(1))
    expect(posts[0]).toMatchObject({ text: '안양 날씨 요약해 줘', priority: 'urgent' })
    expect(await screen.findByText(/긴급 접수 · 1차 분류 자동 실행 · 요약·정리\(요약\) 규칙/)).toBeVisible()
    await waitFor(() => expect(screen.getByRole('button', { name: '긴급' })).toHaveAttribute('aria-pressed', 'false'))
    expect(document.querySelector('.urgent-note')).toBeNull()
    // 긴급 지시 말풍선에 ‘긴급’ 배지가 붙는다.
    await waitFor(() => expect(document.querySelector('.bubble .badge.urgent')).toHaveTextContent('긴급'))
  })

  it('명령창: 긴급 토글이 기본 OFF이고, 켜면 안내·priority: urgent·1차 분류가 붙으며 긴급 지시가 대기열 맨 앞에 온다', async () => {
    const posts: unknown[] = []
    mockServer(async (url, init) => {
      if (url === '/api/live') return Response.json({ rev: 0, items: [], at, events: [], agents: [{ id: 'pickle', seen: seen() }], checks: [], acting: 'pickle', auto: true, transitions: [], autonomy: null })
      if (url === '/api/providers') return Response.json({ configured: true, providers: ALL_ON })
      if (url === '/api/commands?limit=100') {
        return Response.json({
          configured: true,
          commands: [
            { id: 'n1', at: '2026-12-28T04:50:00.000Z', action: 'instruct', status: 'queued', text: '보통 지시 하나', division: 'dev' },
            { id: 'n2', at: '2026-12-28T04:55:00.000Z', action: 'instruct', status: 'queued', text: '보통 지시 둘', division: 'dev' },
            { id: 'u1', at: '2026-12-28T04:40:00.000Z', action: 'instruct', status: 'queued', text: '긴급 지시 옛것', division: 'dev', priority: 'urgent' },
          ],
        })
      }
      if (url === '/api/command' && init?.method === 'POST') {
        const body = JSON.parse(String(init.body))
        posts.push(body)
        return Response.json({ configured: true, ok: true, id: 'new1', priority: 'urgent', status: 'queued', triage: { tier: 'green', label: '자동 실행', reason: '요약·정리(요약) 규칙', provider: 'rule' } })
      }
      return base(url)
    })
    await openSigned('#/overview')
    fireEvent.click(screen.getAllByRole('button', { name: '명령창 열기' })[0])
    const dialog = await screen.findByRole('dialog')
    const urgent = within(dialog).getByRole('button', { name: '긴급' })
    expect(urgent).toHaveAttribute('aria-pressed', 'false')
    expect(dialog.querySelector('.urgent-note')).toBeNull()
    fireEvent.click(urgent)
    expect(urgent).toHaveAttribute('aria-pressed', 'true')
    expect(dialog.querySelector('.urgent-note')).toHaveTextContent('피클 본체 수거는 15분 주기 · 긴급은 즉시 1차 접수·상단 우선 정렬됩니다.')
    // 다음 수거 예상 한 줄
    await waitFor(() => expect(dialog.querySelector('.command-eta')).toHaveTextContent(/다음 수거 (?:약 \d+분 후 \(\d{2}:\d{2} 예상\)|곧 수거)/))
    // 긴급 지시가 대기열 맨 앞에 온다.
    await waitFor(() => expect(dialog.querySelectorAll('.command-log > li')).toHaveLength(3))
    const items = dialog.querySelectorAll('.command-log > li')
    expect(items[0]).toHaveTextContent('긴급 지시 옛것')
    expect(items[0]).toHaveTextContent('긴급')
    expect(items[0].querySelector('.badge.urgent')).not.toBeNull()
    fireEvent.change(within(dialog).getByLabelText('화면 명령 또는 업무 지시'), { target: { value: '안양 날씨 요약해 줘' } })
    fireEvent.click(within(dialog).getByRole('button', { name: '실행' }))
    await waitFor(() => expect(posts).toHaveLength(1))
    expect(posts[0]).toMatchObject({ action: 'instruct', text: '안양 날씨 요약해 줘', priority: 'urgent' })
    await waitFor(() => expect(within(dialog).getByRole('status')).toHaveTextContent('1차 분류 자동 실행 (요약·정리(요약) 규칙)'))
    await waitFor(() => expect(within(dialog).getByRole('button', { name: '긴급' })).toHaveAttribute('aria-pressed', 'false'))
    // 직접 추가한 지시에도 긴급 배지가 붙는다.
    expect(dialog.querySelectorAll('.badge.urgent').length).toBeGreaterThanOrEqual(2)
  })
})
