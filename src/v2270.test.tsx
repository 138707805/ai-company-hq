// v2.27.0 초단순 3칸 관제판(#/wall · 상황판 맨 위)과 AI 쪽지함(전체 공지 + AI별 스레드).
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { signSession } from '../functions/api/hq'
import App from './App'
import { QA_GATES } from './qa'
import type { RelayMessage } from './relayBridge'
import { TOKEN, jar, mockServer } from './test-session'
import { approvalsOf, urgentOf } from './urgent'
import { loadState } from './storage'
import { workerOf } from './views/Control3'

const GOING = '/api/commands?pending=1&limit=20&action=instruct'
const DONE = '/api/commands?status=done&limit=100'
const RELAY = '/api/relay?limit=50&status=all'
const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString()
const job = (id: string, over: object = {}) => ({ id, at: ago(60), action: 'instruct', status: 'running', text: `작업 ${id}`, ...over })
const mail = (id: string, from: string, to: string, over: object = {}) => ({ id, from, to, topic: `제목 ${id}`, body: `본문 ${id}`, needsReply: false, status: 'unread', createdAt: '2026-12-29T05:00:00.000Z', ...over }) as RelayMessage

let going: object[]
let finished: object[] | null
let letters: RelayMessage[]
let events: object[]
let manual: boolean
let calls: { url: string; method: string; body?: unknown }[]
/** 이 주소들은 실패로 답한다. */
let broken: string[]

/** 쪽지를 실제로 저장하는 가짜 서버 */
const server = () =>
  mockServer(async (url, init) => {
    const body = init?.body ? JSON.parse(String(init.body)) : undefined
    calls.push({ url, method: init?.method ?? 'GET', body })
    if (broken.some((b) => url.startsWith(b))) return Response.json({ error: 'boom' }, { status: 500 })
    if (url === '/api/live') return Response.json({ rev: 0, items: [], at: ago(0), events, agents: [{ id: 'pickle', seen: ago(1) }], checks: [], acting: 'pickle', auto: !manual, transitions: [], autonomy: null })
    if (url === GOING) return Response.json({ configured: true, commands: going })
    if (url === DONE) return finished ? Response.json({ configured: true, commands: finished }) : Response.json({ error: 'boom' }, { status: 500 })
    if (url === '/api/relay' && init?.method === 'POST') {
      const message = mail(`new${letters.length}`, body.from, body.to, { topic: body.topic, body: body.body })
      letters = [message, ...letters]
      return Response.json({ configured: true, ok: true, message }, { status: 201 })
    }
    if (url.startsWith('/api/relay/') && init?.method === 'PATCH') {
      const id = decodeURIComponent(url.split('/')[3])
      letters = letters.map((m) => (m.id === id ? { ...m, status: body.status } : m))
      return Response.json({ configured: true, ok: true, message: letters.find((m) => m.id === id) })
    }
    if (url.startsWith('/api/relay?')) return Response.json({ configured: true, count: letters.length, messages: letters, unread: { count: 0, total: 0, latest: [] } })
    if (url === '/api/agent/acting') {
      manual = body.ai !== null
      return Response.json({ ok: true, acting: 'pickle', auto: !manual, transitions: [] })
    }
    if (url === '/api/handover') return Response.json({ configured: true, packet: { acting: { ai: 'pickle', name: '피클', auto: !manual } } })
    return Response.json({ configured: true, ok: true, commands: [], messages: [], providers: {} })
  })
async function open(hash: string, signed = true) {
  const fetched = server()
  if (signed) jar.cookie = `hq_session=${(await signSession(TOKEN, Date.now())).value}`
  location.hash = hash
  render(<App />)
  return fetched
}
const board = () => within(screen.getByRole('region', { name: '3칸 관제판' }))
const box = (name: RegExp | string) => within(board().getByRole('region', { name }))
const panel = () => within(screen.getByRole('region', { name: 'AI 쪽지함' }))
const mailButton = () => box('오늘 실적').getByRole('button', { name: /^AI 쪽지함/ })
const tab = (name: RegExp) => panel().getByRole('button', { name })
const sent = (method: string, path: string) => calls.filter((c) => c.method === method && c.url.startsWith(path))

beforeEach(() => {
  localStorage.clear()
  going = []
  finished = []
  letters = []
  events = []
  manual = false
  calls = []
  broken = []
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('1칸 내 결재 대기', () => {
  it('승인 대기 프로젝트를 배지와 승인 버튼으로 보여 주고, 승인하면 기존 결재 그대로 처리되어 목록에서 빠진다', async () => {
    await open('#/overview')
    const list = box(/^내 결재 대기/)
    await waitFor(() => expect(list.queryByText(/^로그인 필요/)).toBeNull())
    const approve = list.getByRole('button', { name: 'Cell-Scientist 승인' })
    expect(list.getByRole('link', { name: '초안 Cell-Scientist' })).toHaveAttribute('href', '#/projects?status=review')
    fireEvent.click(approve)
    await waitFor(() => expect(list.queryByRole('button', { name: 'Cell-Scientist 승인' })).toBeNull())
    expect(JSON.parse(localStorage.getItem('ai-company-hq:v1:projects')!)['cell-scientist'].status).toBe('active')
    await waitFor(() => expect(sent('POST', '/api/command')[0]?.body).toMatchObject({ action: 'approve', projectId: 'cell-scientist' }))
  })

  it('PR은 열려 있는 것만, 화면마다 알맞은 곳으로 보내고, 많으면 다섯 줄 뒤를 접는다', async () => {
    const pr = (id: string, state: string, url: string, kind = 'pr') => ({ id, at: ago(1), repo: 'a/b', kind, title: `#${id} 변경`, state, url })
    events = [pr('9', 'merged', 'https://github.com/a/b/pull/1', 'merge'), pr('2', 'open', 'https://github.com/a/b/pull/2'), pr('1', 'open', 'https://github.com/a/b/pull/1'), pr('3', 'open', 'https://github.com/a/b/pull/3')]
    localStorage.setItem('ai-company-hq:v1:qa', JSON.stringify({ requests: [{ id: 'cmd-1', name: '행사 표 정리', division: 'intel', note: '지시 결과' }], marks: { 'cmd-1': { gates: QA_GATES.map((g) => g.id), verdict: 'pass', at: ago(5) } } }))
    await open('#/overview')
    const list = box(/^내 결재 대기/)
    const link = await list.findByRole('link', { name: 'PR #2 변경 확인' })
    expect([link.getAttribute('href'), link.getAttribute('rel')]).toEqual(['https://github.com/a/b/pull/2', 'noopener noreferrer'])
    expect(list.queryByText('#1 변경')).toBeNull() // 머지한 PR
    expect(list.getByRole('link', { name: '검수 행사 표 정리 확인' })).toHaveAttribute('href', '#/qa')
    expect(list.getAllByRole('listitem')).toHaveLength(5)
    expect(list.queryByText('#3 변경')).toBeNull()
    fireEvent.click(list.getByRole('button', { name: /^외 \d+건$/ }))
    expect(list.getByText('#3 변경')).toBeVisible()
    expect(list.getByRole('button', { name: '접기' })).toHaveAttribute('aria-expanded', 'true')
  })

  it('승인 대기 셋의 합은 긴급 결재 배너의 수와 같다', () => {
    const { state } = loadState()
    const { reviews, alone, relays } = approvalsOf(state)
    expect(urgentOf(state, Date.now()).approval).toBe(reviews.length + alone.length + relays.length)
    expect(reviews.map((p) => p.id)).toEqual(['cell-scientist', 'daesung-ad', 'sangju'])
  })

  it('가장 급한 마감을 N일 전으로 적고 일정이나 공모전으로 보낸다. 남은 것이 없으면 대기 없음이다', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2027-01-05T12:00:00+09:00') })
    try {
      await open('#/overview', false)
      const due = box(/^내 결재 대기/).getAllByRole('link')[0]
      expect(due).toHaveTextContent(/^마감 (\d+일 전|D-day) /)
      expect(due.getAttribute('href')).toMatch(/^#\/(schedule|contests)$/)
      cleanup()
      // 모든 마감이 지나고 승인할 프로젝트도 없는 날
      vi.setSystemTime(Date.parse('2030-01-01T12:00:00+09:00'))
      localStorage.setItem('ai-company-hq:v1:projects', JSON.stringify(Object.fromEntries(['cell-scientist', 'daesung-ad', 'sangju'].map((id) => [id, { status: 'done' }]))))
      await open('#/overview', false)
      expect(box(/^내 결재 대기/).getByText('대기 없음')).toBeVisible()
      expect(box(/^내 결재 대기/).getByText(/^로그인 필요/)).toBeVisible()
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('2칸 진행 중', () => {
  it('담당 AI: 맡긴 AI → 클로드 코드(도구·개발·공모전·영상) → 지금 총괄 순서로 적는다', () => {
    expect(['pickle', 'claude', 'muse', 'dots'].map((id) => workerOf({ ai: [id] }))).toEqual(['피클', '듀엣', '뮤즈', '닷츠'])
    expect(workerOf({ ai: ['pickle', 'muse'], division: 'dev' })).toBe('피클·뮤즈')
    for (const c of [{ tool: 'Claude Code 최신판' }, { tool: '클로드 코드' }, { division: 'dev' }, { division: 'contest' }, { division: 'media' }]) expect(workerOf(c, 'pickle')).toBe('클로드 코드')
    expect(workerOf({ ai: ['모르는 AI'], division: 'intel' }, 'muse')).toBe('뮤즈')
    expect(workerOf({ division: 'intel' })).toBe('총괄 미확인')
  })

  it('최근에 바뀐 순서로 다섯 줄까지, 상태·작업명·담당 AI·KST 시각을 한 줄에 적는다', async () => {
    const at = (minute: number) => `2026-12-28T05:${String(minute).padStart(2, '0')}:00.000Z`
    going = [
      job('1', { at: at(1), division: 'dev' }),
      job('2', { at: at(2), updatedAt: at(50), division: 'intel', status: 'queued' }),
      job('3', { at: at(3), ai: ['muse'] }),
      job('4', { at: at(4) }),
      job('5', { at: at(5) }),
      job('6', { at: at(6) }),
      { id: 'x', at: at(59), action: 'approve', name: '지시가 아닌 기록' },
    ]
    await open('#/overview')
    const list = within(await box('진행 중').findByRole('list', { name: '진행 중 작업' }))
    await waitFor(() => expect(list.queryByText(/총괄 미확인/)).toBeNull()) // 지금 총괄은 실시간 연결의 답으로 안다.
    expect(list.getAllByRole('listitem').map((li) => li.textContent)).toEqual(['대기 작업 2 피클 14:50', '진행 중 작업 6 피클 14:06', '진행 중 작업 5 피클 14:05', '진행 중 작업 4 피클 14:04', '진행 중 작업 3 뮤즈 14:03'])
  })

  it('비어 있으면 진행 중인 작업 없음, 실패하면 실패로 적는다', async () => {
    await open('#/overview')
    expect(await box('진행 중').findByText('진행 중인 작업 없음')).toBeVisible()
    cleanup()
    broken = [GOING]
    await open('#/overview')
    expect(await box('진행 중').findByRole('status')).toHaveTextContent(/^새로 읽지 못했습니다/)
    expect(box('진행 중').queryByText('진행 중인 작업 없음')).toBeNull()
  })

  it('화면이 가려져 있으면 읽지 않고, 돌아오면 읽는다', async () => {
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
    await open('#/overview')
    await waitFor(() => expect(calls.length).toBeGreaterThan(0))
    expect(calls.some((c) => [GOING, DONE, RELAY].includes(c.url))).toBe(false)
    hidden.mockReturnValue(false)
    fireEvent(document, new Event('visibilitychange'))
    await waitFor(() => expect([GOING, DONE, RELAY].every((url) => calls.some((c) => c.url === url))).toBe(true))
  })
})

describe('3칸 오늘 실적과 권한대행', () => {
  it('오늘(KST) 완료된 지시만 세고, 읽지 못하면 —로 적는다', async () => {
    const now = new Date().toISOString()
    finished = [job('a', { status: 'done', updatedAt: now }), job('b', { status: 'done', updatedAt: now }), job('c', { status: 'done', updatedAt: ago(60 * 24 * 2) }), job('d', { status: 'done' })]
    await open('#/overview')
    expect(await box('오늘 실적').findByText('2건')).toBeVisible()
    cleanup()
    finished = null
    letters = [mail('1', 'claude', 'pickle')]
    await open('#/overview')
    await waitFor(() => expect(mailButton()).toHaveTextContent('안 읽음 1'))
    expect(box('오늘 실적').getByText('—')).toBeVisible()
  })

  it('상황판에서도 두 번 눌러 권한대행을 끄고, 인수인계로 다시 확인해 배지에 적는다', async () => {
    await open('#/overview')
    const toggle = () => box('오늘 실적').getByRole('button', { name: /권한대행/ })
    await waitFor(() => expect(toggle()).toHaveTextContent('대행 ON · 피클'))
    fireEvent.click(toggle())
    expect(box('오늘 실적').getByRole('status')).toHaveTextContent('한 번 더 누르면 대행 OFF 전환 (2.5초)')
    expect(sent('POST', '/api/agent/acting')).toEqual([])
    const before = sent('GET', '/api/handover').length
    fireEvent.click(toggle())
    await waitFor(() => expect(toggle()).toHaveTextContent('대행 OFF · 피클'))
    expect(sent('POST', '/api/agent/acting').map((c) => c.body)).toEqual([{ ai: 'pickle' }])
    await waitFor(() => expect(box('오늘 실적').getByRole('status')).toHaveTextContent('대행 OFF · 총괄 피클'))
    expect(sent('GET', '/api/handover')).toHaveLength(before + 1)
  })
})

describe('AI 쪽지함', () => {
  beforeEach(() => {
    letters = [mail('공지', 'claude', 'all'), mail('받음', 'claude', 'pickle', { needsReply: true }), mail('보냄', 'pickle', 'claude', { status: 'read' }), mail('남남', 'muse', 'dots'), mail('끝', 'pickle', 'all', { status: 'done' })]
  })

  it('안 읽은 수 배지를 누르면 펼쳐지고, 전체 공지와 AI별 스레드를 오가며 본다', async () => {
    await open('#/overview')
    await waitFor(() => expect(mailButton()).toHaveTextContent('안 읽음 3'))
    expect(screen.queryByRole('region', { name: 'AI 쪽지함' })).toBeNull()
    fireEvent.click(mailButton())
    expect(mailButton()).toHaveAttribute('aria-expanded', 'true')
    const shown = () => panel().getAllByRole('listitem').map((li) => within(li).getByText(/^본문/).textContent)
    expect(within(panel().getByRole('group', { name: '쪽지 상대' })).getAllByRole('button').map((b) => b.textContent)).toEqual(['전체 공지1', '피클1', '듀엣1', '뮤즈', '닷츠'])
    expect(shown()).toEqual(['본문 공지', '본문 끝'])
    fireEvent.click(tab(/^듀엣/))
    expect(shown()).toEqual(['본문 받음', '본문 보냄'])
    expect(panel().getByText('답장 필요')).toBeVisible()
    expect(panel().getByText(/클로드 듀엣 → 피클/)).toHaveTextContent('2026-12-29 14:00 KST')
    fireEvent.click(tab(/^뮤즈/))
    expect(panel().getByText('쪽지 없음')).toBeVisible()
    // 다른 AI끼리의 쪽지는 보내는 AI를 바꿔 본다.
    expect(panel().getByText(/다른 AI끼리 주고받은 안 읽은 쪽지 1건/)).toBeVisible()
    fireEvent.change(panel().getByLabelText('보내는 AI'), { target: { value: 'dots' } })
    expect(shown()).toEqual(['본문 남남'])
  })

  it('읽음·완료를 누르면 PATCH로 표시하고 배지 수가 바로 준다', async () => {
    await open('#/overview')
    await waitFor(() => expect(mailButton()).toHaveTextContent('안 읽음 3'))
    fireEvent.click(mailButton())
    fireEvent.click(panel().getByRole('button', { name: '‘제목 공지’ 쪽지 읽음' }))
    await waitFor(() => expect(mailButton()).toHaveTextContent('안 읽음 2'))
    expect(panel().queryByRole('button', { name: '‘제목 공지’ 쪽지 읽음' })).toBeNull()
    fireEvent.click(panel().getByRole('button', { name: '‘제목 공지’ 쪽지 완료' }))
    await waitFor(() => expect(panel().queryByRole('button', { name: '‘제목 공지’ 쪽지 완료' })).toBeNull())
    expect(sent('PATCH', '/api/relay/').map((c) => [decodeURIComponent(c.url), c.body])).toEqual([['/api/relay/공지', { status: 'read' }], ['/api/relay/공지', { status: 'done' }]])
  })

  it('전체 공지와 상대에게 보내면 POST하고 목록에 바로 나타난다. 제목을 비우면 본문 첫 줄을 쓴다', async () => {
    await open('#/overview')
    await waitFor(() => expect(mailButton()).toHaveTextContent('안 읽음 3'))
    fireEvent.click(mailButton())
    const write = (topic: string, body: string) => {
      fireEvent.change(panel().getByLabelText('쪽지 제목'), { target: { value: topic } })
      fireEvent.change(panel().getByLabelText('쪽지 본문'), { target: { value: body } })
      fireEvent.click(panel().getByRole('button', { name: '보내기' }))
    }
    expect(panel().getByRole('button', { name: '보내기' })).toBeDisabled()
    write('', '첫 줄입니다\n둘째 줄')
    expect(await panel().findByText('전체 공지로 보냈습니다')).toBeVisible()
    expect(within(panel().getAllByRole('listitem')[0]).getByText('첫 줄입니다')).toBeVisible()
    expect(panel().getByLabelText('쪽지 본문')).toHaveValue('')
    expect(mailButton()).toHaveTextContent('안 읽음 4')
    fireEvent.click(tab(/^닷츠/))
    fireEvent.change(panel().getByLabelText('보내는 AI'), { target: { value: 'muse' } })
    write('표 요청', '정리본 주세요')
    expect(await panel().findByText('GPT 닷츠에게 보냈습니다')).toBeVisible()
    expect(sent('POST', '/api/relay').map((c) => c.body)).toEqual([
      { from: 'pickle', to: 'all', topic: '첫 줄입니다', body: '첫 줄입니다\n둘째 줄' },
      { from: 'muse', to: 'dots', topic: '표 요청', body: '정리본 주세요' },
    ])
  })

  it('보내지 못하면 까닭을 적고 쓰던 글을 남긴다. 받는 AI가 나와 같으면 보낼 수 없다', async () => {
    await open('#/overview')
    await waitFor(() => expect(mailButton()).toHaveTextContent('안 읽음 3'))
    fireEvent.click(mailButton())
    broken = ['/api/relay']
    fireEvent.change(panel().getByLabelText('쪽지 본문'), { target: { value: '남아 있어야 하는 글' } })
    fireEvent.click(panel().getByRole('button', { name: '보내기' }))
    expect(await panel().findByText(/^보내지 못했습니다 · /)).toHaveClass('error')
    expect(panel().getByLabelText('쪽지 본문')).toHaveValue('남아 있어야 하는 글')
    fireEvent.click(tab(/^피클/))
    expect(panel().queryByRole('button', { name: '보내기' })).toBeNull()
  })
})

describe('#/wall 관제 화면', () => {
  it('비로그인: 정적 3칸과 로그인 안내, 조직도·상황판 링크만 있고 서버를 부르지 않는다', async () => {
    const fetched = await open('#/wall', false)
    const wall = screen.getByTestId('wall')
    expect(within(wall).getByRole('heading', { level: 2, name: '자동 성과·혜택 공장' })).toBeVisible()
    for (const name of [/^내 결재 대기/, '진행 중', '오늘 실적']) expect(board().getByRole('region', { name })).toBeVisible()
    expect(box('진행 중').getByText('로그인 필요')).toBeVisible()
    expect(within(wall).getByRole('link', { name: '조직도로 돌아가기' })).toHaveTextContent('조직도')
    expect(within(wall).getByRole('link', { name: '상황판' })).toHaveAttribute('href', expect.stringMatching(/#\/overview\?wall=0$/)) // v2.27.1: 새 창
    expect(wall.querySelector('.wall-org')).not.toHaveAttribute('open')
    fireEvent.click(mailButton())
    expect(panel().getByRole('link', { name: /^로그인하면/ })).toHaveAttribute('href', expect.stringMatching(/#\/security\?wall=0$/))
    expect(fetched).not.toHaveBeenCalled()
  })

  it('로그인: 같은 3칸이 살아 있고, 승인하면 벽지에서도 알림이 보인다', async () => {
    going = [job('1', { division: 'dev' })]
    letters = [mail('1', 'pickle', 'all')]
    await open('#/wall')
    expect(await box('진행 중').findByText('작업 1')).toBeVisible()
    await waitFor(() => expect(mailButton()).toHaveTextContent('안 읽음 1'))
    const approveButton = box(/^내 결재 대기/).getByRole('button', { name: 'Cell-Scientist 승인' })
    fireEvent.click(approveButton) // v2.27.3: 첫 탭 무장
    expect(approveButton).toHaveClass('armed')
    expect(screen.queryByText(/‘Cell-Scientist’ 승인 → /)).toBeNull()
    fireEvent.click(approveButton) // 두 번째 탭 실행
    expect(await screen.findByText(/‘Cell-Scientist’ 승인 → /, undefined, { timeout: 3000 })).toBeVisible()
    expect(document.querySelector('header.top')).toBeNull()
    // 쪽지함 안에서는 길게 눌러 붙여넣을 수 있고, 나머지는 메뉴를 막는다.
    fireEvent.click(mailButton())
    expect(fireEvent.contextMenu(panel().getByLabelText('쪽지 본문'))).toBe(true)
    expect(fireEvent.contextMenu(mailButton())).toBe(false)
  })
})
