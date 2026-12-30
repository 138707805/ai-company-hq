import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { onRequest as agent } from '../functions/api/agent/[[route]]'
import { onRequest } from '../functions/api/live'
import type { LiveEnv } from '../functions/api/live'
import { onRequest as research } from '../functions/api/research'
import { onRequest as review } from '../functions/api/review'
import App from './App'
import type { Contest } from './data'
import { flatten, merge, pending, portion, type Change } from './live'
import { DEFAULTS, PREFIX, SYNC, exportJson, loadState, saveKey, type State } from './storage'
import { fakeD1 } from './test-d1'
import { TOKEN, jar, mockServer } from './test-session'

const order = (id: string, text = id) => ({ id, at: `2026-12-25T00:00:0${id.length}.000Z`, text, division: null, done: false })
const contest: Contest = { id: 'mine', name: '내 공모전', deadline: '2027-02-01T18:00', tags: [], memo: '비밀 메모', idea: '비밀 전략', host: '주최' }
const full: State = {
  ...DEFAULTS,
  commands: [order('a'), order('bb')],
  projects: { ironfront: { status: 'review', progress: 80 } },
  schedule: ['plan-1'],
  qa: { requests: [{ id: 'q', name: '큐', division: 'dev', note: '3D' }], marks: { q: { gates: ['rule'] } } },
  contests: { items: [contest], done: ['mine'], removed: ['old'] },
  reports: [
    { command: 'a', ai: 'gemini', state: 'failed', at: '2026-12-25T01:00:00.000Z', text: '까닭' },
    { command: 'a', ai: 'gpt', state: 'done', at: '2026-12-25T01:00:00.000Z', text: '의견' },
    { command: 'a', ai: 'muse', state: 'done', at: '2026-12-25T01:00:00.000Z', text: '결과' },
  ],
  acting: true,
  mode: 'duet',
  ownApps: [{ id: 'own', name: '숨긴 앱', admin: 'https://hidden.example/admin', locked: '2026-12-25' }],
  legal: ['duty-contest'],
  relay: { a: { stage: 3, at: '2026-12-25T01:00:00.000Z' } },
  handoff: { ai: 'claude', at: '2026-12-25T01:00:00.000Z', text: '남은 일' },
}

describe('항목 단위로 맞추기', () => {
  it('펼쳤다가 다시 넣어도 안쪽 칸까지 그대로다', () => {
    const { commands, reports, projects, schedule, qa, contests, acting, mode, ownApps, legal, relay, handoff } = full
    const all = Object.entries(flatten(full))
    expect(merge(full, all)).toEqual({ commands, reports, projects, schedule, qa, contests, acting, mode, ownApps, legal, relay, handoff })
    expect(merge(DEFAULTS, all)).toEqual({ commands, reports, projects, schedule, qa, acting, mode, ownApps, legal, relay, handoff, contests: { ...contests, items: [{ ...contest, memo: '', idea: undefined }] } })
  })

  it('메모와 전략, 계정 점검표, 화면 설정은 서버로 가지 않는다', () => {
    const state = { ...full, theme: 'dark', accounts: { google: '비밀 계정' } } as unknown as State
    const text = JSON.stringify(flatten(state))
    expect(text).toContain('내 공모전')
    expect(text).not.toMatch(/비밀|dark/)
  })

  it('안쪽에 묶음이 있는 칸도 빠뜨리지 않는다', () => {
    const nested = { ...DEFAULTS, commands: [{ ...order('a'), more: { deep: { x: 1 } } }] } as unknown as State
    expect(merge(DEFAULTS, Object.entries(flatten(nested))).commands).toEqual(nested.commands)
  })

  it('칸의 순서만 다르면 바뀐 것으로 보지 않고, 없어진 항목은 지운 것으로 보낸다', () => {
    const swapped = { ...full, projects: { ironfront: { progress: 80, status: 'review' as const } } }
    expect(pending(flatten(full), flatten(swapped))).toEqual([])
    expect(pending(flatten(full), flatten({ ...full, schedule: [] }))).toEqual([['plan:plan-1', null]])
  })

  it('형식이 틀린 항목은 넣지 않고, 한 번에 보내는 양은 서버 한도를 넘지 않는다', () => {
    for (const bad of [['project:x', '{"status":"nope"}'], ['relay:a', '{"stage":9}'], ['handoff:now', '{"ai":"gpt"}']] as Change[]) expect(() => merge(DEFAULTS, [bad])).toThrow()
    const many = Object.entries(flatten({ ...DEFAULTS, commands: Array.from({ length: 200 }, (_, i) => order(`c${i}`, '가'.repeat(500))) }))
    const part = portion(many)
    expect(part.length).toBeGreaterThan(5)
    expect(part).toEqual(many.slice(0, part.length))
    expect(new TextEncoder().encode(JSON.stringify({ since: 1e9, changes: part })).length).toBeLessThan(32 * 1024)
  })
})

describe('실시간 연결', () => {
  let env: LiveEnv
  let requests: { since: number; changes: unknown[] }[]
  let ip = 0
  let server: ReturnType<typeof mockServer>
  const save = (state: Partial<State>) => Object.entries(state).forEach(([key, value]) => value !== undefined && saveKey(key as keyof State, value as never))
  const panel = () => within(screen.getByRole('region', { name: '실시간 현황' }))
  /** 가짜 시계를 돌리고, 그동안 보낸 요청의 답까지 받는다. 쿠키 서명은 실제로 검증하므로 시계만 돌려서는 끝나지 않는다. */
  const wait = (ms: number) =>
    act(async () => {
      await vi.advanceTimersByTimeAsync(ms)
      await Promise.all(server.mock.results.map((r) => r.value))
      await vi.advanceTimersByTimeAsync(0)
    })
  const connected = () => waitFor(() => expect(panel().getByText('연결됨')).toBeVisible())
  async function connect(token = TOKEN) {
    render(<App />)
    // 로그인한 브라우저에서는 토큰을 다시 넣지 않는다.
    if (jar.cookie) {
      // 이 기기에서 이미 실시간 연결을 켜 뒀으면(wantsLive) 새로 열 때 스스로 켜기도 한다.
      const button = await panel().findByRole('button', { name: '실시간 연결 켜기' }).catch(() => null)
      if (button) fireEvent.click(button)
    } else logIn(token)
    if (token === TOKEN) await connected()
  }
  function logIn(token = TOKEN) {
    fireEvent.change(panel().getByLabelText('CEO 토큰'), { target: { value: token } })
    fireEvent.click(panel().getByRole('button', { name: '연결' }))
  }
  /** 저장소를 비우고 다른 기기에서 여는 것처럼 바꾼다. 앞 기기의 저장 내용을 돌려준다. */
  function leave(next: Record<string, string> = {}) {
    cleanup()
    const saved = { ...localStorage }
    localStorage.clear()
    jar.cookie = ''
    Object.entries(next).forEach(([key, value]) => localStorage.setItem(key, value))
    return saved
  }
  const synced = () => {
    const { commands, projects, schedule, qa, contests } = loadState().state
    return { commands, projects, schedule, qa, contests }
  }

  beforeEach(() => {
    location.hash = '#/overview' // 실시간 현황은 상황판(상세 현황)에 있다.
    vi.useFakeTimers({ shouldAdvanceTime: true, now: Date.parse('2026-12-25T06:00:00Z') })
    env = { CEO_TOKEN: TOKEN, HQ_DB: fakeD1().db, HQ_KV: { get: async () => null, put: async () => {} } }
    requests = []
    ip++
    server = mockServer(async (url, init) => {
      if (url.startsWith('https://generativelanguage.googleapis.com/')) return Response.json(init?.method === 'POST' ? { id: 'run-1' } : { status: 'in_progress' })
      if (!url.startsWith('/api/')) return new Response() // 앱 접속 확인
      if (url === '/api/live') requests.push(JSON.parse(String(init!.body)))
      return ({ '/api/live': onRequest, '/api/research': research, '/api/review': review }[url] ?? agent)({ waitUntil: () => {}, request: new Request(`https://hq.example${url}`, { ...init, signal: undefined, headers: { ...(init!.headers as object), Cookie: jar.cookie, 'CF-Connecting-IP': `203.0.113.${ip}` } }), env })
    })
  })

  it('연결하기 전에는 시간이 지나도 로그인 상태를 한 번 확인할 뿐 서버를 부르지 않는다', async () => {
    render(<App />)
    await wait(95_000)
    expect(server).not.toHaveBeenCalled()
    expect(vi.mocked(fetch).mock.calls.map(([url]) => url)).toEqual(['/api/auth/session'])
  })

  it('처음 연결하면 이 브라우저의 것을 모두 올리고, 다른 기기는 그대로 받는다', async () => {
    save(full)
    await connect()
    expect(synced()).toEqual({ commands: full.commands, projects: full.projects, schedule: full.schedule, qa: full.qa, contests: full.contests })
    leave()
    save({ commands: [order('ccc')] })
    await connect()
    expect(loadState().state.commands!.map((c) => c.id)).toEqual(['a', 'bb', 'ccc'])
    expect(synced()).toMatchObject({ projects: full.projects, schedule: full.schedule, qa: full.qa, contests: { done: ['mine'], removed: ['old'], items: [{ id: 'mine', memo: '' }] } })
  })

  it('고친 것은 1초 뒤에 올리고, 다른 기기의 변경은 30초 안에 받으며, 화면을 가리면 멈춘다', async () => {
    save(full)
    await connect()
    const first = leave()
    await connect()
    act(() => save({ schedule: ['plan-1', 'plan-2'] }))
    act(() => void dispatchEvent(new StorageEvent('storage')))
    await wait(1100)
    await waitFor(() => expect(requests.at(-1)!.changes).toEqual([['plan:plan-2', 'true']]))
    leave(first)
    await connect()
    expect(loadState().state.schedule).toEqual(['plan-1', 'plan-2'])

    const sent = requests.length
    await wait(30_000)
    expect(requests.slice(sent)).toEqual([{ since: 2, changes: [] }])
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
    await wait(120_000)
    expect(requests).toHaveLength(sent + 1)
    hidden.mockReturnValue(false)
    fireEvent(document, new Event('visibilitychange'))
    await waitFor(() => expect(requests).toHaveLength(sent + 2))
  })

  it.each([
    ['서버에 맞추기', 50],
    ['이 브라우저에 맞추기', 10],
  ])('두 기기에서 다르게 고치면 멈추고 묻는다: %s', async (name, progress) => {
    save({ projects: { ironfront: { progress: 50 } } })
    await connect()
    leave()
    save({ projects: { ironfront: { progress: 10 } }, schedule: ['only-here'] })
    const backup = (URL.createObjectURL = vi.fn(() => 'blob:x'))
    render(<App />)
    logIn()
    const button = await panel().findByRole('button', { name })
    expect(loadState().state.projects).toEqual({ ironfront: { progress: 10 } })
    fireEvent.click(button)
    await connected()
    expect(backup).toHaveBeenCalledTimes(name === '서버에 맞추기' ? 1 : 0)
    await wait(2000)
    leave()
    await connect()
    expect(loadState().state).toMatchObject({ projects: { ironfront: { progress } }, schedule: ['only-here'] })
  })

  it.each([
    ['초기화', () => {
      fireEvent.click(screen.getByText('저장 안내·설정'))
      fireEvent.click(screen.getByRole('button', { name: /초기화/ }))
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '확인' }))
    }],
    ['손상', () => {
      localStorage.setItem(`${PREFIX}schedule`, '{')
      act(() => void dispatchEvent(new StorageEvent('storage')))
    }],
  ])('이 브라우저의 %s 때문에 서버의 자료를 지우지는 않는다', async (_, damage) => {
    save(full)
    await connect()
    damage()
    await wait(31_000)
    cleanup()
    await connect() // 같은 브라우저에서 다시 연결해도 서버의 것을 돌려받는다.
    await wait(2000)
    expect(loadState().state).toMatchObject({ schedule: full.schedule, projects: full.projects })
  })

  it('다른 탭이 먼저 저장한 것을 이 탭의 늦은 상태로 되돌리지 않는다', async () => {
    save(full)
    await connect()
    const [{ since }] = requests.slice(-1)
    const { base } = JSON.parse(localStorage.getItem(SYNC)!)
    // 다른 탭이 서버에서 새 일정을 받아 저장했지만 이 탭은 storage 이벤트를 아직 받지 못했다.
    save({ schedule: ['plan-1', 'from-other'] })
    localStorage.setItem(SYNC, JSON.stringify({ rev: since + 1, base: { ...base, 'plan:from-other': 'true' } }))
    await wait(30_000)
    expect(requests.at(-1)!.changes).toEqual([])
    expect(loadState().state.schedule).toEqual(['plan-1', 'from-other'])
  })

  it('토큰이 틀리면 알리고 멈추며, 연결을 끊으면 더 부르지 않는다', async () => {
    await connect('wrong')
    expect(await panel().findByRole('alert')).toHaveTextContent('CEO 토큰이 맞지 않습니다')
    expect(panel().getByText('연결 전')).toBeVisible()
    await wait(60_000)
    expect(requests).toHaveLength(0) // 로그인하지 못하면 연결도 켜지 않는다.
    cleanup()
    await connect()
    fireEvent.click(panel().getByRole('button', { name: '연결 끊기' }))
    const sent = requests.length
    await wait(60_000)
    expect(requests).toHaveLength(sent)
  })

  it('서버가 잠시 끊기면 저장한 것은 두고 다음 차례에 다시 올린다', async () => {
    save(full)
    await connect()
    const db = env.HQ_DB
    env.HQ_DB = { prepare: db!.prepare, batch: async () => Promise.reject(new Error('limit')) }
    save({ schedule: [] })
    await wait(30_000)
    expect(await panel().findByText('다시 연결하는 중')).toBeVisible()
    env.HQ_DB = db
    await wait(30_000)
    await connected()
    leave()
    await connect()
    expect(loadState().state.schedule ?? []).toEqual([])
  })

  it('서버 DB를 새로 만들어도 이 브라우저의 것을 지우지 않고 다시 올린다', async () => {
    save(full)
    await connect()
    env.HQ_DB = fakeD1().db
    await wait(30_000)
    await waitFor(() => expect(requests.at(-1)!.changes.length).toBeGreaterThan(5), { timeout: 3000 })
    expect(synced().commands).toEqual(full.commands)
    leave()
    await connect()
    expect(loadState().state.commands).toEqual(full.commands)
  })

  it('맞춘 내용은 내보낸 파일에 들어가지 않는다', async () => {
    save(full)
    await connect()
    expect(localStorage.getItem(SYNC)).toContain('plan:plan-1')
    expect(exportJson(loadState().state, Date.now())).not.toContain('plan:plan-1')
  })

  it('받은 소식과 앱 접속을 받은 시각과 함께 보여 준다', async () => {
    const at = '2026-12-25T05:58:00.000Z'
    server.mockImplementation(async () =>
      Response.json({ rev: 1, at, items: [], events: [{ id: '1', at, repo: 'demo', kind: 'test', title: 'unit', state: 'failure', url: 'https://github.com/o/demo/runs/1' }], agents: [], checks: [{ id: 'vivi', status: 200, at }, { id: 'judo-pulse', status: 0, at }, { id: 'gone', status: 200, at }] }),
    )
    await connect()
    expect(panel().getByRole('list', { name: '받은 소식' })).toHaveTextContent(/unit 테스트 실패demo · 받은 시각 2026-12-25 14:58 KST/)
    const apps = within(panel().getByRole('list', { name: '앱 접속' })).getAllByRole('listitem')
    expect(apps.map((li) => li.textContent)).toEqual([expect.stringMatching(/비비의 찻잎 언덕 접속됨확인한 시각/), expect.stringMatching(/judo-pulse 응답 없음/)])
  })
  it('AI에 연결 코드를 만들어 주면, 그 AI의 시작과 결과가 업무 게시판에 나란히 들어온다', async () => {
    const copied: string[] = []
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (text: string) => void copied.push(text) } })
    save({ commands: [{ ...order('job', '시장 조사'), division: 'intel', ai: ['claude', 'muse'] }] })
    await connect()
    const results = () => panel().getByRole('list', { name: '‘시장 조사’ 결과' })
    expect(results()).toHaveTextContent(/^클로드 듀엣 대기뮤즈 대기$/)
    fireEvent.click(panel().getByRole('button', { name: '뮤즈 연결 코드 만들기' }))
    const code = (await panel().findByLabelText<HTMLInputElement>('뮤즈 연결 코드')).value
    expect(JSON.stringify({ ...localStorage })).not.toContain(code)
    fireEvent.click(panel().getByRole('button', { name: '안내문 복사' }))
    await waitFor(() => expect(copied).toHaveLength(1))
    expect(copied[0]).toContain('/api/agent/work')
    expect(copied[0]).not.toContain(code)

    const muse = (path: string, body?: object) =>
      agent({ request: new Request(`https://hq.example/api/agent/${path}`, { method: body ? 'POST' : 'GET', headers: { Authorization: `Bearer ${code}`, 'CF-Connecting-IP': '192.0.2.7' }, body: body && JSON.stringify(body) }), env })
    expect((await (await muse('work')).json()).work).toMatchObject([{ id: 'job', text: '시장 조사' }])
    await muse('report', { id: 'job', state: 'doing' })
    await wait(30_000)
    await waitFor(() => expect(results()).toHaveTextContent(/클로드 듀엣 대기뮤즈 진행 중시작한 시각 2026-12-25 15:0\d KST/))
    await muse('report', { id: 'job', state: 'done', text: '첫째 줄\n둘째 줄' })
    await wait(30_000)
    await waitFor(() => expect(results()).toHaveTextContent(/뮤즈 보고됨보고 받은 시각 .*첫째 줄/))
    expect(panel().getByRole('list', { name: '연결할 AI' })).toHaveTextContent(/뮤즈 다녀감마지막 접속 2026/)
    fireEvent.click(panel().getByRole('button', { name: '시장 조사 검수 요청' }))
    expect(loadState().state.qa!.requests).toMatchObject([{ id: 'command-job', division: 'intel', note: '뮤즈 보고' }])

    const row = () => panel().getByRole('list', { name: '연결할 AI' }).lastElementChild!
    expect(row()).toHaveTextContent(/^3순위 · 지금 총괄 뮤즈 다녀감.*신호 유효 1\d분 남음금융·결제·외부 최종 제출·소속기관 승인·삭제 권한 없음/)
    fireEvent.click(panel().getByRole('button', { name: '뮤즈 연결 끊기' }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '확인' }))
    await waitFor(() => expect(panel().queryByRole('button', { name: '뮤즈 연결 끊기' })).toBeNull())
    expect((await muse('work')).status).toBe(401)
  })

  it('Gemini에는 확인창에서 본 글만 보내고, 온 결과를 GPT 의견과 나란히 보여 주며, 검수 요청에는 GPT를 보고한 AI로 적지 않는다', async () => {
    env = { ...env, GEMINI_API_KEY: 'test-only-gemini', AI: { run: async () => ({ choices: [{ message: { content: '보완 필요' } }] }) } }
    save({ commands: [{ ...order('job', '우주 소식 조사'), division: 'intel', ai: ['gemini'] }] })
    await connect()
    const results = () => panel().getByRole('list', { name: '‘우주 소식 조사’ 결과' })
    const posts = (path: string) => server.mock.calls.filter(([url]) => url === path)
    expect(panel().queryByRole('button', { name: /GPT 검수 받기/ })).toBeNull()
    await wait(1100)
    fireEvent.click(panel().getByRole('button', { name: '우주 소식 조사 Gemini에 보내기' }))
    const dialog = within(screen.getByRole('dialog'))
    expect(dialog.getByText(/‘우주 소식 조사’.*사람이 읽을 수도/)).toBeVisible()
    fireEvent.click(dialog.getByRole('button', { name: '취소' }))
    expect(posts('/api/research')).toEqual([])
    fireEvent.click(panel().getByRole('button', { name: '우주 소식 조사 Gemini에 보내기' }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '확인' }))
    await waitFor(() => expect(results()).toHaveTextContent(/^Gemini 진행 중/))
    expect(posts('/api/research').map(([, init]) => JSON.parse(String(init!.body)))).toEqual([{ id: 'job', text: '우주 소식 조사' }])
    expect(panel().queryByRole('button', { name: '우주 소식 조사 Gemini에 보내기' })).toBeNull()

    await env.HQ_DB!.batch([env.HQ_DB!.prepare("UPDATE items SET value = ?1, rev = rev + 100 WHERE key = 'report:job/gemini'").bind(JSON.stringify({ command: 'job', ai: 'gemini', state: 'done', at: '2026-12-25T06:01:00.000Z', text: '조사 결과' }))])
    await wait(30_000)
    await waitFor(() => expect(results()).toHaveTextContent('조사 결과'))
    fireEvent.click(panel().getByRole('button', { name: '우주 소식 조사 GPT 검수 받기' }))
    await waitFor(() => expect(results()).toHaveTextContent(/조사 결과GPT 검수 참고 의견검수한 시각 .*보완 필요$/))
    fireEvent.click(panel().getByRole('button', { name: '우주 소식 조사 검수 요청' }))
    expect(loadState().state.qa!.requests).toMatchObject([{ note: 'Gemini 보고' }])
  })

  it('총괄과 전환을 보여 주고, 고정하면 신호가 와도 그대로이며, 풀면 바로 자동으로 돌아온다', async () => {
    const key = async (ai: string) => (await (await agent({ request: new Request('https://hq.example/api/agent/key', { method: 'POST', headers: { Authorization: `Bearer ${TOKEN}`, 'CF-Connecting-IP': '192.0.2.8' }, body: JSON.stringify({ ai, on: true }) }), env })).json()).code
    const beat = (code: string, path = 'heartbeat', body: object = {}) => agent({ request: new Request(`https://hq.example/api/agent/${path}`, { method: 'POST', headers: { Authorization: `Bearer ${code}`, 'CF-Connecting-IP': '192.0.2.8' }, body: JSON.stringify(body) }), env })
    const [pickle, claude] = [await key('pickle'), await key('claude')]
    await beat(claude, 'note', { text: '표 두 개가 남음' })
    await connect()
    const now = () => within(panel().getByRole('article', { name: '권한대행 현황' }))
    const log = () => within(now().getByRole('list', { name: '최근 전환' })).getAllByRole('listitem').map((li) => li.textContent)
    expect(now().getByText(/^지금 총괄:/)).toHaveTextContent('지금 총괄: 클로드 듀엣 (2순위) · 자동 복귀 ON')
    expect(now().getByText(/AI를 정하지 않은 지시의 담당은 피클입니다/)).toBeVisible()
    expect(now().getByRole('group', { name: '인수인계 메모' })).toHaveTextContent(/클로드 듀엣의 인수인계 메모.*표 두 개가 남음/)
    expect(log()).toEqual([expect.stringMatching(/^피클 → 듀엣 · 신호 끊김 · 15:0\d KST/)])
    expect(log()[0]).toContain('인계 업무')

    await beat(pickle)
    await wait(30_000)
    // v2.26.0: 자동 복귀는 5분 쿨다운으로 바로 되돌리지 않는다(핑퐁 방지).
    expect(now().getByText(/^지금 총괄:/)).toHaveTextContent('클로드 듀엣 (2순위) · 자동 복귀 ON')
    // 답을 받기 전에 온 차례는 화면이 건너뛰므로, 5분을 한 번에 돌리지 않고 30초마다 답을 받는다.
    for (let i = 0; i < 10; i++) await wait(30_000)
    await waitFor(() => expect(now().getByText(/^지금 총괄:/)).toHaveTextContent('피클 (1순위) · 자동 복귀 ON'))
    expect(log()[0]).toMatch(/^듀엣 → 피클 · 자동 복귀 · 15:0\d KST/)

    fireEvent.click(now().getByRole('button', { name: '뮤즈 수동 고정' }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '확인' }))
    await waitFor(() => expect(now().getByText(/^지금 총괄:/)).toHaveTextContent('뮤즈 (3순위) · 자동 복귀 OFF'))
    expect(document.querySelector('.mode-now')).toHaveTextContent('수동 · 뮤즈') // 고른 운영 모드가 아니라 실제 총괄
    expect(now().getByRole('button', { name: '뮤즈 수동 고정' })).toHaveAttribute('aria-pressed', 'true')
    expect(log()[0]).toMatch(/^피클 → 뮤즈 · 수동 고정/)
    expect(screen.getByText(/지금 총괄 비서실은 뮤즈입니다/)).toBeVisible()
    await beat(pickle)
    await wait(30_000)
    expect(now().getByText(/^지금 총괄:/)).toHaveTextContent('뮤즈 (3순위)')
    fireEvent.click(now().getByRole('button', { name: '고정 해제' }))
    await waitFor(() => expect(now().getByText(/^지금 총괄:/)).toHaveTextContent('피클 (1순위) · 자동 복귀 ON'))
    expect(now().getByRole('button', { name: '고정 해제' })).toBeDisabled()
  })

  it('운영 모드를 다른 기기와 맞추고, 지시를 지우면 그 보고도 서버에서 지운다', async () => {
    save(full)
    await connect()
    const first = leave()
    await connect()
    expect(document.querySelector('.board-more > summary small')).toHaveTextContent('듀엣 비상')
    expect(loadState().state).toMatchObject({ acting: true, reports: full.reports, ownApps: full.ownApps, legal: full.legal, relay: full.relay, handoff: full.handoff })
    fireEvent.click(screen.getByRole('radio', { name: /뮤즈 단독 비상 모드/ }))
    act(() => save({ commands: [order('bb')] }))
    act(() => void dispatchEvent(new StorageEvent('storage')))
    await wait(1100)
    await waitFor(() => expect(requests.at(-1)!.changes).toEqual(expect.arrayContaining([['command:a', null], ['relay:a', null], ['report:a/muse', null], ['report:a/gpt', null], ['mode:now', '{"id":"muse"}']])))
    leave(first)
    await connect()
    expect(document.querySelector('.board-more > summary small')).toHaveTextContent('뮤즈 비상')
    expect(loadState().state.reports).toEqual([])
  })
})
