import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { HEARTBEAT_TTL_MS } from './acting'
import App from './App'
import { NO_EVENT, WEBHOOK_URL, setupOf, signalOf, storeLabel, ttlLabel } from './diagnose'
import type { LiveEvent } from './live'
import { SYNC, loadState } from './storage'
import { TOKEN, jar, mockServer } from './test-session'

const now = Date.parse('2026-12-25T06:00:00Z')
const ago = (ms: number) => new Date(now - ms).toISOString()
const event: LiveEvent = { id: '1', at: '2026-12-25T05:30:00.000Z', repo: 'demo', kind: 'pr', title: 'PR', state: 'open', url: 'https://github.com/o/demo/pull/1' }

describe('진단 문구', () => {
  it.each([
    [null, '신호 없음'],
    [HEARTBEAT_TTL_MS, '15분 0초 남음'],
    [12 * 60_000 + 34_567, '12분 34초 남음'],
    [999, '0분 0초 남음'],
    [0, '0분 0초 남음'],
    [-1, '신호 끊김'],
  ])('남은 시간 %s은 “%s”', (left, label) => expect(ttlLabel(left)).toBe(label))

  it('AI마다 코드가 없는지, 신호가 없는지, 얼마나 남았는지 가른다', () => {
    const agents = [{ id: 'pickle' as const, seen: ago(146_000) }, { id: 'claude' as const, seen: null }]
    expect(signalOf('pickle', agents, now)).toEqual({ label: '12분 34초 남음', seen: ago(146_000), alive: true })
    expect(signalOf('claude', agents, now)).toEqual({ label: '신호 없음', seen: null, alive: false })
    expect(signalOf('muse', agents, now)).toEqual({ label: '코드 미발급', seen: null, alive: false })
    expect(signalOf('pickle', [{ id: 'pickle', seen: ago(HEARTBEAT_TTL_MS + 1000) }], now)).toMatchObject({ label: '신호 끊김', alive: false })
  })

  it('저장소는 연결 전, 확인 전이나 실패, 정상을 가른다', () => {
    expect([storeLabel(false, { ok: true, ms: 1 }), storeLabel(true), storeLabel(true, { ok: false, ms: 1, error: '실패' }), storeLabel(true, { ok: true, ms: 1 })]).toEqual(['연결 필요', '확인 필요', '확인 필요', '정상'])
  })

  it('소식과 연결 코드가 모두 있으면 남은 설정이 없다', () => {
    const agents = [{ id: 'muse' as const, seen: null }]
    expect([setupOf([], []), setupOf([event], []), setupOf([], agents), setupOf([event], agents)]).toEqual([{ webhook: false, agent: false }, { webhook: true, agent: false }, { webhook: false, agent: true }, null])
    expect(WEBHOOK_URL).toBe('https://ai-company-hq-3y8.pages.dev/api/github')
  })
})

describe('연결 진단 카드', () => {
  let server: ReturnType<typeof mockServer>
  let live: () => Response | Promise<Response>
  let state: () => Response
  const reply = (more: object = {}) => Response.json({ rev: 3, at: ago(0), items: [], events: [], agents: [], checks: [], acting: 'pickle', auto: true, transitions: [], ...more })
  const card = () => within(screen.getByRole('article', { name: '연결 진단' }))
  const row = (name: string) => card().getByText(name).parentElement!
  const again = () => card().getByRole('button', { name: '진단 다시 돌리기' })
  const calls = (path: string) => server.mock.calls.filter(([url]) => url === path)
  async function connect() {
    render(<App />)
    fireEvent.change(screen.getByLabelText('CEO 토큰'), { target: { value: TOKEN } })
    fireEvent.click(screen.getByRole('button', { name: '연결' }))
    await screen.findByText('연결됨')
  }

  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true, now })
    location.hash = '#/overview' // 연결 진단은 상황판의 실시간 현황 안에 있다.
    live = () => reply()
    state = () => Response.json({ configured: true, state: null, updatedAt: '2026-12-25T05:00:00.000Z' })
    server = mockServer(async (url) => (url !== '/api/state' ? live() : jar.cookie ? state() : Response.json({ error: 'unauthorized' }, { status: 401 })))
  })

  it('연결하기 전에는 항목마다 연결이 필요하다고 적고, 서버를 부르지 않는다', () => {
    render(<App />)
    expect(card().getAllByText('연결 필요')).toHaveLength(8) // 응답·D1·KV·웹훅 + 4각 교대근무 AI 4종
    expect(again()).toBeDisabled()
    expect(again()).toHaveAccessibleDescription('실시간 연결을 켠 뒤에 돌릴 수 있습니다.')
    expect(card().queryByText('아직 설정이 남았어요')).toBeNull()
    expect(server).not.toHaveBeenCalled()
  })

  it('연결하면 응답과 신호를 적고, KV는 진단을 돌릴 때만 부르며, 아무것도 쓰지 않는다', async () => {
    live = () => reply({ agents: [{ id: 'pickle', seen: ago(146_000) }] })
    await connect()
    expect(row('실시간 응답')).toHaveTextContent(/정상 약 \d+ms마지막 받은 시각 2026-12-25 15:00 KST/)
    expect(row('D1 저장소')).toHaveTextContent('정상')
    expect(row('KV 저장소')).toHaveTextContent('확인 필요진단을 돌리면 확인합니다')
    expect(row('GitHub 웹훅')).toHaveTextContent(NO_EVENT)
    expect(row('피클 신호')).toHaveTextContent('12분 34초 남음마지막 하트비트 2026-12-25 14:57 KST')
    expect(row('뮤즈 신호')).toHaveTextContent('코드 미발급')
    expect(row('닷츠 신호')).toHaveTextContent('연결 전')
    expect(calls('/api/state')).toHaveLength(0)

    const [saved, sync] = [JSON.stringify(loadState().state), localStorage.getItem(SYNC)]
    // 그사이 다른 기기가 바꾼 항목이 와도 진단은 넣지 않는다. 읽기만 하는 소식은 새로 고친다.
    live = () => reply({ rev: 9, items: [['plan:other', 'true']], events: [event], agents: [{ id: 'pickle', seen: ago(0) }] })
    fireEvent.click(again())
    expect(await screen.findByText(/^진단을 마쳤습니다. 서버 응답과/)).toBeVisible()
    expect(JSON.parse(String(calls('/api/live').at(-1)![1]!.body))).toEqual({ since: 3, changes: [] })
    expect(calls('/api/state')).toHaveLength(1)
    expect(calls('/api/state')[0][1]?.method).toBeUndefined()
    expect(row('KV 저장소')).toHaveTextContent('정상마지막 동기화 2026-12-25 14:00 KST')
    expect(row('GitHub 웹훅')).toHaveTextContent('최근 수신 2026-12-25 14:30 KST')
    expect([JSON.stringify(loadState().state), localStorage.getItem(SYNC)]).toEqual([saved, sync])
  })

  it('실패하면 까닭을 적고, 다음 폴링이 되면 정상으로 돌아온다', async () => {
    await connect()
    live = () => Response.json({ error: 'db_missing' }, { status: 501 })
    state = () => Response.json({ configured: false })
    fireEvent.click(again())
    expect(await screen.findByRole('alert')).toHaveTextContent(/진단을 마쳤습니다. 실시간 응답: 서버 DB가 아직 없습니다.* · KV: KV가 연결되지 않아/)
    expect(row('실시간 응답')).toHaveTextContent(/확인 필요.*서버 DB가 아직 없습니다/)
    expect(row('D1 저장소')).toHaveTextContent('확인 필요')
    expect(row('KV 저장소')).toHaveTextContent('확인 필요KV가 연결되지 않아')
    live = () => reply()
    await act(() => vi.advanceTimersByTimeAsync(30_000))
    await waitFor(() => expect(row('D1 저장소')).toHaveTextContent('정상'))
  })

  it('남은 설정을 세 줄로 보이고, 주소를 복사하며, 채운 것은 완료로, 모두 채우면 사라진다', async () => {
    const copied: string[] = []
    const clipboard = { writeText: async (text: string) => void copied.push(text) }
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: clipboard })
    await connect()
    const list = () => within(card().getByRole('list', { name: '남은 설정' })).getAllByRole('listitem')
    expect(list().map((li) => li.querySelector('p')!.textContent)).toEqual(['① 웹훅 등록 남음', '② AI 연결 코드 남음', '③ 확인'])
    expect(list()[0]).toHaveTextContent(/application\/json.*Pull requests·Check runs·Deployment statuses/)
    fireEvent.click(card().getByRole('button', { name: '웹훅 등록 주소 복사' }))
    expect(await screen.findByText('웹훅 등록 주소를 복사했습니다.')).toBeVisible()
    expect(copied).toEqual([WEBHOOK_URL])
    clipboard.writeText = () => Promise.reject(new Error('denied'))
    fireEvent.click(card().getByRole('button', { name: '웹훅 등록 주소 복사' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('복사하지 못했습니다')
    expect(document.body.innerHTML).not.toContain(TOKEN)

    live = () => reply({ events: [event] })
    fireEvent.click(again())
    await waitFor(() => expect(list()[0]).toHaveTextContent('① 웹훅 등록 완료'))
    live = () => reply({ events: [event], agents: [{ id: 'muse', seen: null }] })
    fireEvent.click(again())
    await waitFor(() => expect(card().queryByText('아직 설정이 남았어요')).toBeNull())
  })
})
