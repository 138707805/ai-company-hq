import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { signSession } from '../functions/api/hq'
import App from './App'
import { RANKS, RANKED } from './agents'
import { buildHandoverPacket, FORBIDDEN, RECENT_MAX } from './handoverPacket'
import { REPO_CACHE_MINUTES, repoState, summarizeRepos } from './repos'
import { classify, screenCommand } from './commands'
import { divisionRoute } from './history'
import { DEFAULTS } from './storage'
import { TOKEN, jar, mockServer } from './test-session'
import { urgentOf } from './urgent'

const at = '2026-12-27T05:00:00.000Z'
const open = (tab = '') => {
  location.hash = tab ? `#/${tab}` : ''
  return render(<App />)
}
async function openSigned(tab = '') {
  jar.cookie = `hq_session=${(await signSession(TOKEN, Date.now())).value}`
  return open(tab)
}
const rows = () => [...screen.getByRole('list', { name: '비서실 채팅 대화' }).querySelectorAll<HTMLElement>(':scope > li.chat-row')]
const commands = [
  { id: 'queued', at: '2026-12-27T04:00:00Z', action: 'instruct', status: 'queued', text: '공모전 제안서 마감 점검해 줘', division: 'contest' },
  { id: 'running', at: '2026-12-27T03:30:00Z', action: 'instruct', updatedAt: '2026-12-27T04:30:00Z', status: 'running', text: '북한 미사일 영상만들어와', division: 'media' },
  { id: 'blocked', at: '2026-12-27T03:00:00Z', action: 'instruct', updatedAt: '2026-12-27T03:30:00Z', status: 'blocked', text: '계약서 검토해 줘', division: 'legal', note: '[법무실] 대표 확인이 필요합니다' },
]
const messages = [
  { id: 'm1', at: '2026-12-27T06:00:00Z', role: 'user', kind: 'question', text: '권한 대행 모드를 켜면 어떻게 되는가?' },
  { id: 'm2', at: '2026-12-27T06:00:01Z', role: 'secretary', kind: 'reply', via: 'rule', text: '규칙 기반 요약입니다(Workers AI 미사용). 지시 대기 1건입니다.' },
]
const originalScrollIntoView = Element.prototype.scrollIntoView
const originalWidth = window.innerWidth
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  Element.prototype.scrollIntoView = originalScrollIntoView
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: originalWidth })
})

function chatServer(extra: (url: string, init?: RequestInit) => Response | undefined = () => undefined) {
  const handler = async (url: string, init?: RequestInit) => {
    const custom = extra(url, init)
    if (custom) return custom
    if (url === '/api/chat' && (!init?.method || init.method === 'GET')) return Response.json({ configured: true, messages })
    if (url === '/api/commands?action=instruct&limit=60') return Response.json({ configured: true, commands })
    if (url === '/api/commands?action=instruct&limit=5') return Response.json({ configured: true, commands: [...commands, ...commands].slice(0, 5) })
    return Response.json({ configured: true, commands: [] })
  }
  return mockServer(handler, undefined, handler) // 자동으로 부르는 /api/commands?action=instruct&limit=5 도 같은 응답을 준다.
}

describe('v2.22.0 4각 교대근무 인수인계 패킷', () => {
  const now = Date.parse('2026-12-27T14:00:00+09:00')

  it('서열은 1순위 피클 → 2순위 클로드 듀엣 → 3순위 뮤즈 → 4순위 GPT 닷츠다', () => {
    expect(RANKS.map((r) => [r.rank, r.name])).toEqual([[1, '피클'], [2, '클로드 듀엣'], [3, '뮤즈'], [4, 'GPT 닷츠']])
    expect(RANKED).toBe('1순위 피클 → 2순위 클로드 듀엣 → 3순위 뮤즈 → 4순위 GPT 닷츠')
    const packet = buildHandoverPacket({ commands: [], now })
    expect(packet.rank.map((r) => [r.rank, r.id, r.channel])).toEqual([[1, 'pickle', 'code'], [2, 'claude', 'code'], [3, 'muse', 'code'], [4, 'dots', 'mcp']])
    expect(packet.kind).toBe('handover-packet')
  })

  it('진행 중·최근 완료·최근 보류를 나누고, 절대 금지선 다섯 개를 담으며 개인 현황은 넣지 않는다', () => {
    const log = [
      ...commands,
      { id: 'd1', at, updatedAt: '2026-12-27T05:10:00Z', action: 'instruct', status: 'done', text: '완료 1', note: '[개발부] 끝' },
      { id: 'd2', at, updatedAt: '2026-12-27T05:20:00Z', action: 'instruct', status: 'done', text: '완료 2' },
      { id: 'ap', at, action: 'approve', projectId: 'x', name: 'X' },
      { id: 'big', at, action: 'instruct', status: 'blocked', text: '가'.repeat(500), note: '나'.repeat(900), personal: { secret: '개인 비밀' } },
    ]
    const packet = buildHandoverPacket({ commands: log, mode: 'duet', handoff: { ai: 'claude', at, text: '남은 일은 보고서' }, note: '교대 메모', now })
    expect(packet.mode).toBe('duet')
    expect(packet.inProgress.map((c) => c.id)).toEqual(['running', 'queued'])
    expect(packet.recentDone.map((c) => c.id)).toEqual(['d2', 'd1'])
    expect(packet.recentBlocked.map((c) => c.id).sort()).toEqual(['big', 'blocked'])
    expect(packet.recentDone.length).toBeLessThanOrEqual(RECENT_MAX)
    expect(packet.forbidden).toEqual([...FORBIDDEN])
    for (const word of ['0원', '전화', '외부 최종 발송', '소속기관 승인', '삭제']) expect(packet.forbidden.join(' ')).toContain(word)
    expect(packet.handoff?.text).toBe('남은 일은 보고서')
    expect(packet.note).toBe('교대 메모')
    expect(packet.firstStep).toContain('진행 중 명령')
    expect(JSON.stringify(packet)).not.toContain('개인 비밀')
    expect(packet.inProgress.every((c) => c.text.length <= 400)).toBe(true)
    expect(packet.recentBlocked.find((c) => c.id === 'big')!.note!.length).toBeLessThanOrEqual(500)
    expect(JSON.stringify(packet)).not.toMatch(/personal|학번|계좌번호/)
  })

  it('최근 완료·보류는 최대 5건만 담는다', () => {
    const many = Array.from({ length: 8 }, (_, i) => ({ id: `x${i}`, at, updatedAt: `2026-12-27T05:0${i}:00Z`, action: 'instruct', status: 'done', text: `일 ${i}` }))
    const packet = buildHandoverPacket({ commands: many, now })
    expect(packet.recentDone).toHaveLength(RECENT_MAX)
    expect(packet.recentDone.map((c) => c.id)).toEqual(['x7', 'x6', 'x5', 'x4', 'x3'])
  })
})

describe('v2.22.0 화면 명령·옛 이름(~본부) 받기', () => {
  it('상황판·채팅을 화면 명령으로 열고, 예전 ~본부 이름도 같은 부로 잇는다', () => {
    expect(screenCommand('상황판 보여 줘')).toEqual({ go: { tab: 'overview' } })
    expect(screenCommand('비서실 채팅 열어')).toEqual({ go: { tab: 'chat' } })
    expect(screenCommand('개발본부 열어')).toEqual({ go: divisionRoute('dev') })
    expect(classify('비용본부 토큰 한도 알려 줘')).toBe('cost')
    expect(classify('영상미디어본부 자막 만들어 줘')).toBe('media')
  })
})

describe('v2.22.0 GitHub 전체 저장소 현황', () => {
  const now = Date.parse('2026-12-27T00:00:00Z')
  const day = (n: number) => new Date(now - n * 86_400_000).toISOString()
  it('최근 push로 활성·휴면·보관을 나누고 archived는 보관이다', () => {
    expect([repoState(false, day(3), now), repoState(false, day(60), now), repoState(false, day(200), now), repoState(true, day(1), now), repoState(false, null, now)]).toEqual(['활성', '휴면', '보관', '보관', '보관'])
  })

  it('저장소 목록과 열린 PR 검색을 합쳐 저장소마다 열린 PR 수를 세고 위험한 주소는 버린다', () => {
    const raw = [
      { name: 'ai-company-hq', html_url: 'https://github.com/138707805/ai-company-hq', description: '비서실', language: 'TypeScript', archived: false, fork: false, pushed_at: day(1), open_issues_count: 1, stargazers_count: 0 },
      { name: 'old', html_url: 'https://github.com/138707805/old', archived: true, pushed_at: day(400), open_issues_count: 0 },
      { name: 'evil', html_url: 'javascript:alert(1)', pushed_at: day(1) },
    ]
    const prs = { items: [{ number: 8, title: '열린 PR', html_url: 'https://github.com/138707805/ai-company-hq/pull/8', repository_url: 'https://api.github.com/repos/138707805/ai-company-hq' }] }
    const board = summarizeRepos(raw, prs, now)
    expect(board.totals).toEqual({ total: 3, active: 2, dormant: 0, archived: 1, openPrs: 1 })
    expect(board.repos[0]).toMatchObject({ name: 'ai-company-hq', state: '활성', openPrs: 1, language: 'TypeScript' })
    expect(board.openPrs).toEqual([{ repo: 'ai-company-hq', number: 8, title: '열린 PR', url: 'https://github.com/138707805/ai-company-hq/pull/8' }])
    expect(JSON.stringify(board)).not.toContain('javascript:')
    expect(board.repos.find((r) => r.name === 'evil')!.url).toBe('https://github.com/138707805/evil')
    expect(REPO_CACHE_MINUTES).toBe(60)
  })
})

describe('v2.22.0 첫 화면 비서실 채팅', () => {
  it('해시 없이 열면 첫 화면이 채팅이고, 탭바 첫 두 칸은 채팅·상황판이다', () => {
    mockServer()
    open('')
    expect(location.hash).toBe('#/chat')
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('비서실 채팅')
    const links = within(screen.getByRole('navigation')).getAllByRole('link')
    expect(links.slice(0, 2).map((a) => [a.getAttribute('href'), a.textContent])).toEqual([
      ['#/chat', '채팅비서실 채팅'],
      ['#/overview', '상황판'],
    ])
  })

  it('최상단 1줄 미니 바에 결재·D-7·가동을 적고 누르면 상황판으로 간다', async () => {
    chatServer()
    await openSigned()
    const urgent = urgentOf(DEFAULTS, Date.now())
    const mini = screen.getByRole('link', { name: /결재 \d+ · D-7 \d+ · 가동 \d+ — 상황판 열기/ })
    expect(mini).toHaveClass('chat-mini')
    expect(mini.textContent).toBe(`결재 ${urgent.approval}·D-7 ${urgent.due}·가동 3`)
    expect(mini).toHaveAttribute('href', '#/overview')
    fireEvent.click(mini)
    await waitFor(() => expect(document.querySelector('main h2')?.textContent).toBe('상황판'))
  })

  it('대표 말풍선은 모두 오른쪽 정렬 클래스(right)이고 CSS도 오른쪽 끝 고정이다', async () => {
    const { readFileSync } = (await import('node:' + 'fs')) as { readFileSync: (path: string, encoding: string) => string }
    const styles = readFileSync('src/styles.css', 'utf8')
    chatServer()
    await openSigned()
    await waitFor(() => expect(screen.getByRole('list', { name: '비서실 채팅 대화' })).toBeVisible())
    const all = rows()
    const right = all.filter((r) => r.dataset.side === 'right')
    expect(right.length).toBeGreaterThan(0)
    for (const row of right) {
      expect(row).toHaveClass('chat-row', 'right')
      expect(row.querySelector('article.bubble')).toHaveAttribute('aria-label', '대표 말풍선')
    }
    for (const row of all.filter((r) => r.dataset.side === 'left')) expect(row).toHaveClass('chat-row', 'left')
    expect(styles).toMatch(/\.chat-row\.right\s*\{[^}]*justify-content:\s*flex-end/)
    expect(styles).toMatch(/\.chat-row\.right \.bubble\s*\{[^}]*margin-left:\s*auto/)
  })

  it('열릴 때와 새 말풍선이 도착하면 말풍선 영역을 맨 아래로 내리고, 위로 올리면 ↓ 맨 아래로 버튼이 뜬다', async () => {
    let extra = false
    chatServer((url) => (url === '/api/chat' && extra ? Response.json({ configured: true, messages: [...messages, { id: 'm3', at: '2026-12-27T06:05:00Z', role: 'secretary', kind: 'reply', via: 'rule', text: '새 보고가 도착했습니다.' }] }) : undefined))
    // v2.25.2: 말풍선 영역(.chat-card)이 안에서 스크롤하므로 그 칸의 높이를 준다.
    const heightOf = (proto: object, key: 'scrollHeight' | 'clientHeight', value: number) =>
      Object.defineProperty(proto, key, { configurable: true, get(this: HTMLElement) { return this.classList?.contains('chat-card') ? value : 0 } })
    const prevScroll = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollHeight')
    const prevClient = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientHeight')
    heightOf(HTMLElement.prototype, 'scrollHeight', 1200)
    heightOf(HTMLElement.prototype, 'clientHeight', 500)
    try {
      await openSigned()
      await waitFor(() => expect(screen.getByRole('list', { name: '비서실 채팅 대화' })).toBeVisible())
      const box = screen.getByRole('region', { name: '비서실 채팅 말풍선' })
      expect(box).toHaveClass('chat-card')
      await waitFor(() => expect(box.scrollTop).toBeGreaterThan(0)) // 열릴 때 맨 아래로

      // 위로 올려 읽는 중이면 버튼이 뜬다.
      box.scrollTop = 0
      fireEvent.scroll(box)
      const down = screen.getByRole('button', { name: '맨 아래로' })
      expect(down).toHaveTextContent('↓ 맨 아래로')
      fireEvent.click(down)
      expect(box.scrollTop).toBeGreaterThan(0)
      fireEvent.scroll(box)
      await waitFor(() => expect(screen.queryByRole('button', { name: '맨 아래로' })).toBeNull())

      // 새 말풍선이 도착하면 다시 맨 아래로 내려간다(화면으로 돌아올 때 다시 읽는다).
      box.scrollTop = 0
      extra = true
      act(() => {
        document.dispatchEvent(new Event('visibilitychange'))
      })
      await waitFor(() => expect(screen.getByText('새 보고가 도착했습니다.')).toBeVisible())
      await waitFor(() => expect(box.scrollTop).toBeGreaterThan(0))
    } finally {
      if (prevScroll) Object.defineProperty(HTMLElement.prototype, 'scrollHeight', prevScroll)
      if (prevClient) Object.defineProperty(HTMLElement.prototype, 'clientHeight', prevClient)
    }
  })

  it('대화내용을 키워드로 찾아 하이라이트하고 이전·다음으로 결과 사이를 돈다', async () => {
    const scrolled: Element[] = []
    Element.prototype.scrollIntoView = vi.fn(function (this: Element) {
      scrolled.push(this)
    })
    chatServer()
    await openSigned()
    await waitFor(() => expect(screen.getByRole('list', { name: '비서실 채팅 대화' })).toBeVisible())
    // v2.25.2: 검색 바는 기본 접힘이고, 상단 검색 아이콘을 누르면 펼쳐진다.
    expect(screen.queryByRole('searchbox', { name: '대화 검색' })).toBeNull()
    const toggle = screen.getByRole('button', { name: '대화 검색' })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    const box = screen.getByRole('searchbox', { name: '대화 검색' })
    fireEvent.change(box, { target: { value: '지시' } })
    const marks = () => [...screen.getByRole('list', { name: '비서실 채팅 대화' }).querySelectorAll<HTMLElement>('mark.hit')]
    expect(marks().length).toBeGreaterThan(1)
    expect(marks()[0]).toHaveClass('active')
    expect(within(screen.getByRole('search')).getByRole('status').textContent).toBe(`1/${marks().length}`)
    expect(marks()[0].textContent).toBe('지시')

    fireEvent.click(screen.getByRole('button', { name: '다음 검색 결과' }))
    expect(within(screen.getByRole('search')).getByRole('status').textContent).toMatch(/^2\//)
    expect(marks().find((m) => m.classList.contains('active'))?.dataset.hit).toBe('1')
    expect(scrolled.some((el) => el.tagName === 'MARK' && (el as HTMLElement).dataset.hit === '1')).toBe(true)

    fireEvent.click(screen.getByRole('button', { name: '이전 검색 결과' }))
    expect(within(screen.getByRole('search')).getByRole('status').textContent).toMatch(/^1\//)

    fireEvent.change(box, { target: { value: '없는 단어' } })
    expect(within(screen.getByRole('search')).getByRole('status').textContent).toBe('0건')
    expect(marks()).toHaveLength(0)
    expect(screen.getByRole('button', { name: '다음 검색 결과' })).toBeDisabled()
    fireEvent.change(box, { target: { value: '' } })
    expect(within(screen.getByRole('search')).queryByRole('status')).toBeNull()
    expect(marks()).toHaveLength(0)

    // 다시 누르면 검색 바를 접고 검색어도 지운다.
    fireEvent.change(box, { target: { value: '지시' } })
    expect(marks().length).toBeGreaterThan(0)
    fireEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('search')).toBeNull()
    expect(marks()).toHaveLength(0)
  })
})

describe('v2.22.0 초슬림 상황판', () => {
  it('390px에서는 상세 현황을 접어 두고 숫자 칩 3개·최근 보고 3줄만 먼저 보여 준다', async () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 })
    chatServer()
    await openSigned('overview')
    const details = document.querySelector<HTMLDetailsElement>('details.board-more')!
    expect(details.open).toBe(false)
    expect(details.querySelector('summary')).toHaveTextContent('상세 현황 · 명령')
    expect(screen.getByRole('group', { name: '상황판 숫자 칩' }).querySelectorAll('a')).toHaveLength(3)

    await waitFor(() => expect(document.querySelectorAll('li.day-job')).toHaveLength(3))
    // 중복 배지·긴급 배너·중복 요약 카드는 없다.
    expect(document.querySelector('.mode-on')).toBeNull()
    expect(document.querySelector('[aria-label="긴급 결재"]')).toBeNull()
    expect(document.querySelector('[aria-label="핵심 지표"]')).toBeNull()
    expect(document.querySelector('[aria-label="오늘의 핵심"]')).toBeNull()
  })

  it('넓은 화면에서는 상세 현황이 펼쳐져 있고, 명령 버튼과 인수인계 패킷 미리보기가 있다', async () => {
    chatServer()
    await openSigned('overview')
    const details = document.querySelector<HTMLDetailsElement>('details.board-more')!
    expect(details.open).toBe(true)
    expect(within(screen.getByRole('main')).getByRole('button', { name: '명령창 열기' })).toBeVisible()
    const packet = screen.getByRole('region', { name: /인수인계 패킷/ })
    expect(packet).toHaveTextContent('1순위 피클')
    expect(packet).toHaveTextContent('4순위 GPT 닷츠')
    expect(within(packet).getByRole('list', { name: '절대 금지선' })).toBeVisible()
    expect(packet).toHaveTextContent('개인 현황·비밀값은 패킷에 담지 않습니다')
  })
})

describe('v2.22.0 법무실 허브·건강관리팀', () => {
  it('법무실에 0원 법률 허브(법제처 API 연동 준비 상태·로톡 링크)를 둔다', () => {
    mockServer()
    open('legal')
    const hub = screen.getByRole('region', { name: '0원 법률 허브' })
    expect(hub).toHaveTextContent('법제처 국가법령정보센터 무료 오픈 API')
    expect(hub).toHaveTextContent('연동 준비됨 (미연결)')
    const lawtalk = within(hub).getByRole('link', { name: '로톡 무료 공개 검색·상담 열기(새 탭)' })
    expect(lawtalk).toHaveAttribute('href', 'https://www.lawtalk.co.kr/')
    expect(hub).toHaveTextContent('슈퍼로이어 MCP는 유료 구독 전용이라 0원 모드에서 제외했습니다')
  })

  it('일정관리부 산하 건강관리팀이 조직도와 일정 화면에 있고, 삼성 헬스 미연결을 정직하게 적는다', () => {
    mockServer()
    const first = open('org')
    const tree = screen.getByRole('list', { name: '전사 조직도' })
    for (const team of ['캘린더 통합팀', '대외협력·예약팀', '건강관리팀']) expect(tree.textContent).toContain(team)
    expect(screen.getByRole('group', { name: '실무 8부 (총괄 비서실 직속)' })).toBeVisible()
    first.unmount()
    open('schedule')
    fireEvent.click(screen.getByRole('button', { name: '건강관리팀' }))
    expect(screen.getByText('삼성 헬스·웨어러블 API 미연결 · 캘린더·수동 체크 기반')).toBeVisible()
    expect(screen.getByRole('button', { name: '건강 일정 지시' })).toBeVisible()
  })
})

describe('v2.22.0 GitHub 저장소 카드와 카카오톡 백업 상태', () => {
  const board = {
    configured: true,
    ok: true,
    at: new Date().toISOString(),
    owner: '138707805',
    cached: false,
    totals: { total: 2, active: 1, dormant: 1, archived: 0, openPrs: 1 },
    openPrs: [{ repo: 'ai-company-hq', number: 8, title: '열린 PR', url: 'https://github.com/138707805/ai-company-hq/pull/8' }],
    repos: [
      { name: 'ai-company-hq', url: 'https://github.com/138707805/ai-company-hq', description: '', language: 'TypeScript', archived: false, fork: false, pushedAt: '2026-12-27T00:00:00Z', openIssues: 1, openPrs: 1, stars: 0, state: '활성' },
      { name: 'old', url: 'https://github.com/138707805/old', description: '', language: null, archived: false, fork: false, pushedAt: '2026-09-01T00:00:00Z', openIssues: 0, openPrs: 0, stars: 0, state: '휴면' },
    ],
  }
  it('유지보수팀 패널에서 전체 저장소 현황 카드를 불러와 활성·휴면·열린 PR을 적는다', async () => {
    mockServer(async (url) => (url === '/api/repos' ? Response.json(board) : Response.json({ configured: true, commands: [] })))
    jar.cookie = `hq_session=${(await signSession(TOKEN, Date.now())).value}`
    open('projects?division=dev')
    fireEvent.click(screen.getByRole('button', { name: '유지보수팀' }))
    const card = await screen.findByRole('region', { name: /GitHub 전체 저장소/ })
    await waitFor(() => expect(card).toHaveTextContent('전체 2 · 활성 1 · 휴면 1 · 보관 0 · 열린 PR 1'))
    expect(card).toHaveTextContent('ai-company-hq')
    expect(card).toHaveTextContent('열린 PR 1')
    expect(within(card).getByRole('link', { name: 'ai-company-hq GitHub 열기(새 탭)' })).toHaveAttribute('href', 'https://github.com/138707805/ai-company-hq')
  })

  it('저장소 조회가 실패하면 숨기지 않고 실패 사유를 적는다', async () => {
    mockServer(async (url) => (url === '/api/repos' ? Response.json({ configured: true, ok: false, error: 'rate_limited', message: 'GitHub 무료 API 한도를 넘었습니다. 잠시 뒤 다시 시도해 주세요.' }) : Response.json({ configured: true, commands: [] })))
    jar.cookie = `hq_session=${(await signSession(TOKEN, Date.now())).value}`
    open('projects?division=dev')
    fireEvent.click(screen.getByRole('button', { name: '유지보수팀' }))
    const card = await screen.findByRole('region', { name: /GitHub 전체 저장소/ })
    await waitFor(() => expect(within(card).getByRole('alert')).toHaveTextContent('GitHub 무료 API 한도를 넘었습니다'))
  })

  it('카카오톡 백업 카드는 키가 없으면 정직하게 연동 준비됨 (미연결)만 적는다', async () => {
    mockServer(async (url) => {
      if (url === '/api/kakao/callback') return Response.json({ configured: true, appId: '1712942', kakaoConfigured: false, status: '연동 준비됨 (미연결)', ok: true, linked: false })
      return Response.json({ configured: true, commands: [] })
    })
    jar.cookie = `hq_session=${(await signSession(TOKEN, Date.now())).value}`
    open('overview')
    const card = await screen.findByRole('region', { name: "카카오톡 ‘나에게 보내기’ 백업" })
    await waitFor(() => expect(card).toHaveTextContent('연동 준비됨 (미연결)'))
    expect(card).toHaveTextContent('1712942')
    expect(card).not.toHaveTextContent(/KAKAO_REST_API_KEY=[^\s]/)
    expect(within(card).queryByRole('link', { name: '카카오 로그인으로 연결 확인' })).toBeNull()
  })
})
