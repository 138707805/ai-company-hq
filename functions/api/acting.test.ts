// @vitest-environment node
import { PERSONAL } from '../../src/test-personal'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AIS, type AiId } from '../../src/agents'
import { LEGAL_CHECKS } from '../../src/legal'
import type { Change, LiveReply } from '../../src/live'
import { fakeD1 } from '../../src/test-d1'
import { onRequest as agent } from './agent/[[route]]'
import { onRequest as live, type LiveEnv } from './live'

const TOKEN = 'test-only-value'
const START = Date.parse('2026-12-25T07:00:00+09:00')
let env: LiveEnv
let sqlite: ReturnType<typeof fakeD1>['sqlite']
let ip = 0

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: START })
  const d1 = fakeD1()
  sqlite = d1.sqlite
  env = { CEO_TOKEN: TOKEN, HQ_DB: d1.db, HQ_KV: { get: async () => null, put: async () => {} } }
  vi.stubGlobal('fetch', async () => new Response())
  ip++
})
afterEach(() => vi.useRealTimers())

const call = async (serve: typeof agent, path: string, token: string | undefined, body?: object, method = body ? 'POST' : 'GET') => {
  const response = await serve({ request: new Request(`https://hq.example/api/${path}`, { method, headers: { 'CF-Connecting-IP': `203.0.113.${ip}`, ...(token && { Authorization: `Bearer ${token}` }) }, body: body && JSON.stringify(body) }), env })
  return { status: response.status, data: await response.json() }
}
const sync = async (since = 0, changes: Change[] = []): Promise<LiveReply> => (await call(live, 'live', TOKEN, { since, changes })).data
const connect = async (ai: AiId): Promise<string> => (await call(agent, 'agent/key', TOKEN, { ai, on: true })).data.code
const beat = (code: string) => call(agent, 'agent/heartbeat', code, {})
const pin = (ai: unknown, token = TOKEN) => call(agent, 'agent/acting', token, { ai })
const work = async (code: string) => (await call(agent, 'agent/work', code)).data
const order = (id: string, more: object = {}): Change => [`command:${id}`, JSON.stringify({ id, at: '2026-12-25T00:00:00.000Z', text: `${id} 해 줘`, division: 'dev', done: false, ...more })]
/** 시작한 때부터 min분 뒤로 옮긴다. */
const at = (min: number) => void vi.setSystemTime(START + min * 60_000)
const moves = ({ transitions }: Pick<LiveReply, 'transitions'>) => transitions.map((t) => `${t.from}>${t.to} ${t.reason}`)

describe('하트비트와 자동 복귀', () => {
  it('하트비트는 다녀간 시각을 남기고 지금 총괄을 알려 주며, 연결 코드 없이는 부를 수 없다', async () => {
    const claude = await connect('claude')
    at(3)
    expect(await beat(claude)).toEqual({ status: 200, data: { ok: true, ai: 'claude', head: 'claude', auto: true, ttlMinutes: 15 } })
    expect((await sync()).agents).toEqual([{ id: 'claude', seen: new Date(START + 3 * 60_000).toISOString() }])
    for (const bad of [undefined, 'wrong', TOKEN]) expect((await beat(bad as string)).status).toBe(401)
    expect((await call(agent, 'agent/heartbeat', claude)).status).toBe(405)
  })

  it('피클이 끊기면 듀엣, 듀엣도 끊기면 뮤즈가 맡고, 돌아온 순서대로 되찾는다(자동 복귀는 5분 쿨다운)', async () => {
    const [pickle, claude, muse] = [await connect('pickle'), await connect('claude'), await connect('muse')]
    for (const code of [pickle, claude, muse]) await beat(code)
    at(14)
    await beat(claude)
    expect(await sync()).toMatchObject({ acting: 'pickle', auto: true, transitions: [] }) // 14분은 아직 살아 있다.
    at(16)
    expect((await sync()).acting).toBe('claude') // 화면이 읽기만 해도 끊긴 것을 안다.
    at(28)
    await beat(muse)
    at(30)
    expect((await sync()).acting).toBe('muse')
    at(31)
    expect((await beat(claude)).data.head).toBe('muse') // 쿨다운(5분) 안의 자동 복귀는 참는다(핑퐁 방지).
    at(36)
    expect((await sync()).acting).toBe('claude') // 쿨다운이 지나면 한 번만 되찾는다.
    at(42)
    expect((await work(pickle)).head).toBe('pickle')
    const reply = await sync()
    expect(moves(reply)).toEqual(['claude>pickle failback', 'muse>claude failback', 'claude>muse timeout', 'pickle>claude timeout'])
    expect(reply.transitions[0].at).toBe('2026-12-24T22:42:00.000Z')
    expect(reply.transitions[0].detail).toContain('인계 업무')
    expect(reply.transitions.every((t) => t.source === 'real')).toBe(true)
    await Promise.all([sync(), sync(), sync()])
    expect(moves(await sync())).toHaveLength(4) // 같은 전환은 한 번만 남는다.
  })

  it('보고도 하트비트로 치고, 전환은 화면이 받는 번호를 올리지 않는다', async () => {
    const [claude, muse] = [await connect('claude'), await connect('muse')]
    const { rev } = await sync(0, [order('a', { ai: ['claude'] })])
    await beat(muse)
    expect((await call(agent, 'agent/report', claude, { id: 'a', state: 'doing' })).status).toBe(200)
    expect((await sync(rev)).acting).toBe('muse') // 쿨다운 안이라 자동 복귀를 참는다.
    at(6)
    const reply = await sync(rev)
    expect(reply.acting).toBe('claude')
    expect(moves(reply)).toEqual(['muse>claude failback', 'pickle>muse timeout'])
    expect(reply.items.map(([key]) => key)).toEqual(['report:a/claude'])
    expect(reply.rev).toBe(rev + 1)
  })

  it('전환 기록은 최근 열 건만 남긴다', async () => {
    const codes = [await connect('pickle'), await connect('claude')]
    for (let i = 0; i < 12; i++) {
      at(i * 20)
      await beat(codes[(i + 1) % 2])
    }
    const { transitions } = await sync()
    expect(transitions).toHaveLength(10)
    expect(transitions[0].at > transitions[9].at).toBe(true)
    expect(sqlite.prepare('SELECT COUNT(*) AS n FROM acting_transitions').all()[0].n).toBe(10)
  })
})

describe('CEO의 수동 고정', () => {
  it('고정하면 신호가 와도 바뀌지 않고, 풀면 바로 자동 복귀로 돌아온다', async () => {
    const pickle = await connect('pickle')
    await beat(pickle)
    expect((await pin('muse')).data).toMatchObject({ ok: true, acting: 'muse', auto: false, transitions: [{ from: 'pickle', to: 'muse', reason: 'manual_override' }] })
    expect((await beat(pickle)).data).toMatchObject({ head: 'muse', auto: false })
    at(60)
    expect(await sync()).toMatchObject({ acting: 'muse', auto: false })
    await beat(pickle)
    const { data } = await pin(null)
    expect(data).toMatchObject({ acting: 'pickle', auto: true })
    expect(moves(data)).toEqual(['muse>pickle failback', 'pickle>muse manual_override'])
  })

  it('AI의 연결 코드나 틀린 토큰으로는 고정할 수 없고, 모르는 AI는 거절한다', async () => {
    const muse = await connect('muse')
    for (const bad of [muse, 'wrong']) expect((await pin('muse', bad)).status).toBe(401)
    for (const ai of ['gpt', undefined, 1]) expect(await pin(ai)).toEqual({ status: 400, data: { error: 'invalid_agent' } })
    expect((await sync()).auto).toBe(true)
  })

  it('점검·스모크 전환은 source:test로 남아 화면에서 기본 숨기고, 왜 바뀌었는지 맥락을 붙인다', async () => {
    const pickle = await connect('pickle')
    await beat(pickle)
    expect((await call(agent, 'agent/acting', TOKEN, { ai: 'muse', source: 'nope' })).status).toBe(400)
    const { data } = await call(agent, 'agent/acting', TOKEN, { ai: 'muse', source: 'test' })
    expect(data.transitions[0]).toMatchObject({ from: 'pickle', to: 'muse', reason: 'manual_override', source: 'test' })
    expect(data.transitions[0].detail).toContain('CEO 수동 고정')
    expect(data.transitions[0].detail).toContain('인계 업무')
    // 테스트 고정도 즉시 반영되고, 해제(source:test)는 즉시 자동 복귀로 돌아온다.
    const back = await call(agent, 'agent/acting', TOKEN, { ai: null, source: 'test' })
    expect(back.data).toMatchObject({ acting: 'pickle', auto: true })
    expect(back.data.transitions[0]).toMatchObject({ from: 'muse', to: 'pickle', reason: 'failback', source: 'test' })
  })
})

describe('지시 큐를 넘겨받기', () => {
  it('피클의 신호가 끊기면 다음 순위가 정하지 않은 지시와 끝내지 못한 지시를 받고, 피클이 돌아오면 돌려준다', async () => {
    const [pickle, claude, muse] = [await connect('pickle'), await connect('claude'), await connect('muse')]
    await sync(0, [order('open'), order('half')])
    await call(agent, 'agent/report', pickle, { id: 'half', state: 'doing' })
    const ids = async (code: string) => (await work(code)).work.map((w: { id: string }) => w.id)
    expect(await ids(claude)).toEqual([])
    at(16)
    expect(await work(claude)).toMatchObject({ acting: true, head: 'claude', work: [{ id: 'half' }, { id: 'open' }] })
    expect(await ids(muse)).toEqual([])
    expect((await call(agent, 'agent/report', claude, { id: 'half', state: 'doing' })).status).toBe(200)
    expect(await ids(pickle)).toEqual(expect.arrayContaining(['half', 'open']))
    expect((await work(claude)).acting).toBe(false)
    expect(await ids(claude)).toEqual(['half']) // 이미 시작한 일은 끝까지 한다.
  })

  it('CEO가 고정한 AI가 정하지 않은 지시를 받는다', async () => {
    const [pickle, muse] = [await connect('pickle'), await connect('muse')]
    await sync(0, [order('open')])
    await beat(pickle)
    await pin('muse')
    expect((await work(muse)).work).toMatchObject([{ id: 'open' }])
    expect((await work(pickle)).work).toEqual([])
  })
})

describe('공통 브릿지', () => {
  it('인수인계 메모는 한 건만 남고, 다음 AI와 화면이 함께 본다', async () => {
    const [claude, muse] = [await connect('claude'), await connect('muse')]
    expect((await work(muse)).handoff).toBeNull()
    expect(await call(agent, 'agent/note', claude, { text: '첫 메모' })).toEqual({ status: 200, data: { ok: true } })
    at(1)
    await call(agent, 'agent/note', claude, { text: '하던 일: 제안서\n남은 일: 표 확인' })
    const memo = { ai: 'claude', at: new Date(START + 60_000).toISOString(), text: '하던 일: 제안서\n남은 일: 표 확인' }
    expect((await work(muse)).handoff).toEqual(memo)
    const { items } = await sync()
    expect(items.map(([key, value]) => [key, JSON.parse(value!)])).toEqual([['handoff:now', memo]])
  })

  it('빈 메모, 너무 긴 메모, 연결 코드가 든 메모와 다른 AI의 이름은 받지 않는다', async () => {
    const muse = await connect('muse')
    for (const body of [{}, { text: ' ' }, { text: 1 }]) expect(await call(agent, 'agent/note', muse, body)).toEqual({ status: 400, data: { error: 'invalid_note' } })
    expect((await call(agent, 'agent/note', muse, { text: '가'.repeat(2001) })).data.error).toBe('text_too_long')
    expect((await call(agent, 'agent/note', muse, { text: `코드 ${muse}` })).data.error).toBe('secret_in_body')
    expect((await sync()).items).toEqual([])
    await call(agent, 'agent/note', muse, { ai: 'pickle', text: '메모' })
    expect((await work(muse)).handoff.ai).toBe('muse')
  })

  it('일정·검수·법무의 요약을 셋 모두에게 같게 주고, 저장된 변경을 따른다', async () => {
    const codes: string[] = []
    for (const { id } of AIS) codes.push(await connect(id))
    await sync(0, [['personal:now', JSON.stringify(PERSONAL)]]) // 개인 일정은 로그인한 실시간 연결로만 들어온다.
    const [first] = await Promise.all(codes.slice(0, 1).map(work))
    expect(first.shared.deadlines[0]).toEqual({ name: '견본 방문', at: '2026-12-26T15:00', left: 'D-1' })
    expect(first.shared.qa).toHaveLength(6)
    expect(first.shared.legal.map((l: { part: string; done: number; total: number }) => [l.part, l.done, l.total])).toEqual([['복무·겸직', 0, 4], ['AI 약관·저작권·초상권', 0, 6], ['개인정보·라이선스', 0, 4], ['분쟁·고소·고발 초안', 0, 5]])
    await sync(0, [['plan:sample-visit', 'true'], [`legal:${LEGAL_CHECKS[0].id}`, 'true'], ['mark:cell-scientist-v3', '{"gates":["rule","facts"],"verdict":"reject","at":"2026-12-25T00:00:00.000Z","reason":"출처 누락"}']])
    const all = await Promise.all(codes.map(work))
    for (const { shared } of all) {
      expect(shared).toEqual(all[0].shared)
      expect(shared.deadlines[0].name).not.toBe('견본 방문')
      expect(shared.legal[0].done).toBe(1)
      expect(shared.qa).toContainEqual(expect.objectContaining({ gates: '2/5', state: 'reject' }))
    }
  })

  it('법무 체크와 릴레이 단계를 기기 사이에 맞춘다', async () => {
    const changes: Change[] = [order('a'), ['legal:duty-contest', 'true'], ['relay:a', '{"at":"2026-12-25T00:00:00.000Z","stage":3}']]
    await sync(0, changes)
    expect((await sync()).items).toEqual(expect.arrayContaining(changes))
  })
})

describe('v2.26.5 자동 승격 역행 수리 — 아무도 신호가 없으면 다음 순위로 내려간다', () => {
  const seenAt = (min: number) => new Date(START + min * 60_000).toISOString()

  it('듀엣이 끊기면 신호 없는 피클로 되돌아가지 않고 뮤즈·닷츠로 한 칸씩 내려간다', async () => {
    const [pickle, claude, muse] = [await connect('pickle'), await connect('claude'), await connect('muse')]
    for (const code of [pickle, claude, muse]) await beat(code)
    // GPT 닷츠는 MCP OAuth로 다녀간 기록이 남는다(같은 agents 표).
    sqlite.exec(`INSERT OR REPLACE INTO agents (id, hash, seen) VALUES ('dots', 'oauth:test', '${seenAt(0)}')`)
    at(14)
    await beat(claude) // 피클(0분)은 15분이 지나 끊기고, 듀엣(14분)은 살아 있다.
    at(16)
    let reply = await sync()
    expect(reply.acting).toBe('claude')
    expect(moves(reply)).toEqual(['pickle>claude timeout'])
    at(30) // 듀엣(14+15=29분)도 끊기고 아무도 살아 있지 않다 → 3순위 뮤즈 (예전에는 1순위 피클로 되돌아갔다)
    reply = await sync()
    expect(reply.acting).toBe('muse')
    expect(moves(reply)[0]).toBe('claude>muse timeout')
    expect(moves(reply)).not.toContain('claude>pickle timeout')
    at(31) // 뮤즈의 신호도 없다 → 다음 순위 GPT 닷츠
    reply = await sync()
    expect(reply.acting).toBe('dots')
    expect(moves(reply)[0]).toBe('muse>dots timeout')
    at(32) // 마지막 순위 닷츠는 그대로 머문다(되돌아가지 않는다).
    reply = await sync()
    expect(reply.acting).toBe('dots')
    expect(moves(reply)).toEqual(['muse>dots timeout', 'claude>muse timeout', 'pickle>claude timeout'])
    expect(reply.auto).toBe(true)
  })

  it('핑퐁 없이 내려간 뒤 피클 신호가 돌아오면 쿨다운(5분) 뒤에 한 번만 자동 복귀한다', async () => {
    const [pickle, claude, muse] = [await connect('pickle'), await connect('claude'), await connect('muse')]
    for (const code of [pickle, claude, muse]) await beat(code)
    at(14)
    await beat(claude)
    await beat(muse)
    at(16)
    let reply = await sync()
    expect(reply.acting).toBe('claude')
    expect(moves(reply)).toEqual(['pickle>claude timeout'])
    at(30) // 듀엣이 끊기고, 뮤즈는 29→30분에 다시 다녀가 살아 있다 → 뮤즈가 맡는다.
    await beat(muse)
    reply = await sync()
    expect(reply.acting).toBe('muse')
    expect(moves(reply)[0]).toBe('claude>muse timeout')
    at(31) // 피클이 돌아왔지만 방금 바뀐 지 1분뿐이라 쿨다운에 막혀 아직 뮤즈가 맡는다.
    expect(moves(await sync())).toEqual(['claude>muse timeout', 'pickle>claude timeout'])
    expect((await beat(pickle)).data).toMatchObject({ head: 'muse', auto: true })
    at(36) // 쿨다운이 지나면 피클로 한 번만 복귀한다.
    reply = await sync()
    expect(reply.acting).toBe('pickle')
    expect(moves(reply)).toEqual(['muse>pickle failback', 'claude>muse timeout', 'pickle>claude timeout'])
  })

  it('수동 고정을 풀 때도 모두 끊겼으면 고정했던 AI의 다음 순위로 내려간다', async () => {
    const [pickle, claude, muse] = [await connect('pickle'), await connect('claude'), await connect('muse')]
    for (const code of [pickle, claude, muse]) await beat(code)
    await pin('claude')
    at(40) // 셋 다 끊긴 상태에서 고정을 푼다.
    const { data } = await pin(null)
    expect(data).toMatchObject({ acting: 'muse', auto: true })
    expect(moves(data)[0]).toBe('claude>muse timeout')
  })
})

describe('v2.26.5 POST /api/agent/acting의 auto:true 명시 처리', () => {
  it('auto:true를 보내면 ai가 함께 와도 고정을 풀어 자동 교대로 돌아간다', async () => {
    const pickle = await connect('pickle')
    await beat(pickle)
    expect((await call(agent, 'agent/acting', TOKEN, { ai: 'muse' })).data).toMatchObject({ ok: true, acting: 'muse', auto: false })
    const released = await call(agent, 'agent/acting', TOKEN, { ai: 'pickle', auto: true })
    expect(released.status).toBe(200)
    expect(released.data).toMatchObject({ ok: true, acting: 'pickle', auto: true })
    expect(moves(released.data)[0]).toBe('muse>pickle failback')
    // 기존 호출도 그대로다: {ai:null} → 자동, {ai, auto:false} → 수동 고정.
    expect((await call(agent, 'agent/acting', TOKEN, { ai: 'muse', auto: false })).data).toMatchObject({ acting: 'muse', auto: false })
    expect((await call(agent, 'agent/acting', TOKEN, { ai: null })).data).toMatchObject({ acting: 'pickle', auto: true })
  })

  it('잘못된 auto와 모순된 요청은 거절한다', async () => {
    const pickle = await connect('pickle')
    await beat(pickle)
    expect(await call(agent, 'agent/acting', TOKEN, { ai: 'muse', auto: 'yes' })).toEqual({ status: 400, data: { error: 'invalid_auto' } })
    expect(await call(agent, 'agent/acting', TOKEN, { ai: null, auto: false })).toEqual({ status: 400, data: { error: 'invalid_agent' } })
    expect(await call(agent, 'agent/acting', TOKEN, { ai: 'gpt', auto: true })).toEqual({ status: 400, data: { error: 'invalid_agent' } })
    expect((await sync()).auto).toBe(true)
  })
})
