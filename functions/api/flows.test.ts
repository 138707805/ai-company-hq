// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CONTEST_FLOW, FLOW_MAX, needsApproval, type Flow, type FlowStep } from '../../src/flows'
import { fakeD1 } from '../../src/test-d1'
import { onRequest as mcp } from '../mcp'
import { onRequest, wakeFlows } from './flows'
import { COMMANDS } from './hq'
import { run, type LiveEnv } from './live'

const TOKEN = 'test-only-value'
const DAY = 86_400_000
const at = (time: string) => Date.parse(`2026-12-30T${time}:00+09:00`)
let store: Map<string, string>
let env: LiveEnv
let sqlite: ReturnType<typeof fakeD1>['sqlite']
let aiRun: ReturnType<typeof vi.fn>
let ip = 0

type Row = Record<string, unknown>
const saved = (): Row[] => JSON.parse(store.get(COMMANDS) ?? '[]')
const board = () => sqlite.prepare("SELECT key, value FROM items WHERE key LIKE 'command:%'").all()
const call = async (body?: object, token = TOKEN) => {
  const response = await onRequest({
    request: new Request('https://hq.example/api/flows', { method: body ? 'POST' : 'GET', headers: { Authorization: `Bearer ${token}`, 'CF-Connecting-IP': `203.0.113.${ip}` }, body: body && JSON.stringify(body) }),
    env,
  })
  return { status: response.status, data: (await response.json()) as { on: boolean; flows: Flow[]; refused?: string } }
}
/** 듀엣이 MCP로 보고하는 것과 같은 길 */
const report = async (args: object) => {
  const response = await mcp({
    request: new Request('https://hq.example/mcp', { method: 'POST', headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', 'CF-Connecting-IP': `203.0.113.${ip}` }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'hq_submit_report', arguments: args } }) }),
    env,
  })
  return JSON.parse((await response.json()).result.content[0].text)
}
const step = (who: FlowStep['who'], text: string): FlowStep => ({ who, division: null, text })
const add = async (steps: FlowStep[], hour: number | null = null) => (await call({ save: { name: '시험 흐름', hour, steps } })).data.flows[0]
const now = async () => (await call()).data.flows[0].run!

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: at('03:00') })
  store = new Map()
  ip++
  const d1 = fakeD1()
  sqlite = d1.sqlite
  await run(d1.db)
  let answers = 0
  aiRun = vi.fn(async () => ({ response: `앱 안 AI의 답 ${++answers}` }))
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({})))
  env = { CEO_TOKEN: TOKEN, HQ_DB: d1.db, HQ_KV: { get: async (k) => store.get(k) ?? null, put: async (k, v) => void store.set(k, v) }, AI: { run: aiRun as never } }
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('업무 흐름', () => {
  it('공모전 흐름은 승인 없이 끝까지 가고, 단계마다 앞 결과를 이어받는다', async () => {
    expect(CONTEST_FLOW.steps.map(needsApproval)).toEqual([false, false, false, false, false])
    expect((await call({ save: CONTEST_FLOW })).data.refused).toBeUndefined()
    await wakeFlows(env, at('04:55'))
    expect(saved()).toEqual([])

    await wakeFlows(env, at('05:05'))
    await wakeFlows(env, at('05:10')) // 기다리는 동안 다시 보내지 않는다.
    expect(saved()).toHaveLength(1)
    expect(board()).toHaveLength(1)
    expect(saved()[0]).toMatchObject({ status: 'queued', ai: ['claude'], division: 'contest', text: CONTEST_FLOW.steps[0].text })

    expect((await report({ id: saved()[0].id, status: 'done', note: '찾은 공모전: 가나다' })).ok).toBe(true)
    await wakeFlows(env, at('05:25'))
    expect(saved()).toHaveLength(2)
    expect(saved()[1]).toMatchObject({ status: 'queued', text: CONTEST_FLOW.steps[1].text })
    expect(saved()[1].note).toContain('찾은 공모전: 가나다')
    expect(aiRun).not.toHaveBeenCalled()

    await report({ id: saved()[1].id, status: 'done', note: '초안 본문' })
    await wakeFlows(env, at('06:30'))
    expect(aiRun).toHaveBeenCalledTimes(3)
    const asked = aiRun.mock.calls.map((c) => c[1].messages[1].content)
    expect(asked[0]).toContain('초안 본문')
    expect(asked[1]).toContain('앱 안 AI의 답 1')
    const done = await now()
    expect(done.state).toBe('done')
    expect(done.results.map((r) => r.text)).toEqual(['찾은 공모전: 가나다', '초안 본문', '앱 안 AI의 답 1', '앱 안 AI의 답 2', '앱 안 AI의 답 3'])
    expect(saved()[2]).toMatchObject({ status: 'done', text: `업무 흐름 ‘${CONTEST_FLOW.name}’` }) // 최근 보고에 결과가 남는다.
    expect(saved()[2].note).toContain('앱 안 AI의 답 3')

    await wakeFlows(env, at('23:55'))
    expect(saved()).toHaveLength(3) // 하루 한 번
    await wakeFlows(env, at('05:05') + DAY)
    expect(saved()).toHaveLength(4)
  })

  it('코드를 고치지 않고 등록만 해도 다른 일의 흐름이 나란히 돈다', async () => {
    const others = {
      봉사: [step('claude', '주말에 갈 수 있는 봉사활동을 찾아 날짜와 장소를 정리하세요'), step('app', '나에게 맞는 순서로 세 개를 추천하세요')],
      자격증: [step('claude', '올해 자격증 시험 일정을 공식 페이지에서 확인해 정리하세요'), step('app', '마감이 가까운 순서로 한 장에 요약하세요')],
    }
    for (const [name, steps] of Object.entries(others)) {
      expect(steps.map(needsApproval)).toEqual([false, false])
      expect((await call({ save: { name, hour: 5, steps } })).data.refused).toBeUndefined()
    }
    await wakeFlows(env, at('05:05'))
    expect(saved().map((c) => c.text)).toEqual(Object.values(others).map((steps) => steps[0].text))
    await report({ id: saved()[1].id, status: 'done', note: '시험 일정' }) // 뒤에 넣은 흐름이 먼저 끝나도 서로 섞이지 않는다.
    await wakeFlows(env, at('05:25'))
    expect(aiRun.mock.calls[0][1].messages[1].content).toContain('시험 일정')
    expect((await call()).data.flows.map((f) => [f.name, f.run!.state]).sort()).toEqual([['봉사', 'running'], ['자격증', 'done']])
  })

  it('빨강 단계와 빈 단계, 상한을 넘는 흐름은 등록하지 않는다', async () => {
    expect((await call({ save: { name: '시험', hour: null, steps: [step('app', '요금 결제하기')] } })).data.refused).toContain('돈·결제')
    for (const steps of [[], [step('app', ' ')], [{ who: 'gemini', division: null, text: '정리하기' }], [{ who: 'app', division: 'none', text: '정리하기' }]]) expect((await call({ save: { name: '시험', hour: null, steps } })).data.refused).toBeTruthy()
    for (const hour of [24, -1, 1.5, '5']) expect((await call({ save: { name: '시험', hour, steps: [step('app', '정리하기')] } })).data.refused).toContain('시각')
    for (let i = 0; i < FLOW_MAX; i++) await add([step('app', '정리하기')])
    expect((await call({ save: CONTEST_FLOW })).data.refused).toContain(`${FLOW_MAX}개`)
    expect((await call(undefined, 'wrong')).status).toBe(401)
    expect((await call({ id: 'none', act: 'run' })).status).toBe(404)
  })

  it('무언가를 바꾸는 단계는 승인할 때까지 시작하지 않는다', async () => {
    const flow = await add([step('app', '글 초안 쓰기'), step('claude', '설정 파일 수정하기')])
    expect(flow.steps.map(needsApproval)).toEqual([false, true])
    await call({ id: flow.id, act: 'run' })
    for (const time of ['03:05', '03:10']) await wakeFlows(env, at(time))
    expect(await now()).toMatchObject({ state: 'waiting', step: 1 })
    expect(saved()).toEqual([])
    await call({ id: flow.id, act: 'approve' })
    await wakeFlows(env, at('03:15'))
    expect(saved()).toHaveLength(1)
    await report({ id: saved()[0].id, status: 'done', note: '고쳤습니다' })
    await wakeFlows(env, at('03:20'))
    expect(await now()).toMatchObject({ state: 'done', approved: false })
    expect(saved()).toHaveLength(1) // 마지막이 듀엣이면 보고를 겹쳐 남기지 않는다.
  })

  it('앞 모델이 실패하면 다음 모델에 묻고, 세 번 실패하면 멈춘 뒤 그 자리부터 다시 한다', async () => {
    const flow = await add([step('app', '글 정리하기')])
    aiRun.mockImplementation(async (model: string) => {
      if (model.includes('gpt')) throw new Error('limit')
      return { response: '둘째 모델' }
    })
    await call({ id: flow.id, act: 'run' })
    await wakeFlows(env, at('03:05'))
    expect((await now()).results).toMatchObject([{ by: 'Gemma', text: '둘째 모델' }])

    aiRun.mockImplementation(async () => ({ response: '' }))
    await call({ id: flow.id, act: 'run' })
    for (const time of ['03:10', '03:15']) await wakeFlows(env, at(time))
    expect((await now()).state).toBe('running')
    await wakeFlows(env, at('03:20'))
    expect(await now()).toMatchObject({ state: 'stopped', step: 0 })
    expect((await now()).note).toContain('답하지 않았습니다')
    aiRun.mockImplementation(async () => ({ response: '됐습니다' }))
    await call({ id: flow.id, act: 'retry' })
    await wakeFlows(env, at('03:25'))
    expect((await now()).state).toBe('done')
  })

  it('듀엣이 보류하면 까닭을 남기고 멈춘다', async () => {
    const flow = await add([step('claude', '소식 찾아 정리하기')])
    await call({ id: flow.id, act: 'run' })
    await wakeFlows(env, at('03:05'))
    await report({ id: saved()[0].id, status: 'blocked', note: '새로 나갈 공모전 없음' })
    await wakeFlows(env, at('03:10'))
    expect(await now()).toMatchObject({ state: 'stopped', note: '새로 나갈 공모전 없음' })
  })

  it('기록에서 사라진 지시는 다시 보낸다', async () => {
    const flow = await add([step('claude', '소식 찾아 정리하기')])
    await call({ id: flow.id, act: 'run' })
    await wakeFlows(env, at('03:05'))
    store.set(COMMANDS, '[]')
    for (const time of ['03:10', '03:15']) await wakeFlows(env, at(time))
    expect(saved()).toHaveLength(1)
  })

  it('멈추면 듀엣의 지시를 취소하고, 기다리던 답은 버린다', async () => {
    const flow = await add([step('claude', '소식 찾아 정리하기')])
    await call({ id: flow.id, act: 'run' })
    await wakeFlows(env, at('03:05'))
    await call({ id: flow.id, act: 'stop' })
    expect(saved()[0].status).toBe('cancelled')
    await wakeFlows(env, at('03:10'))
    expect(saved()).toHaveLength(1)
    await call({ id: flow.id, act: 'remove' })
    expect((await call()).data.flows).toEqual([])

    const other = await add([step('app', '글 정리하기')])
    await call({ id: other.id, act: 'run' })
    aiRun.mockImplementation(async () => {
      await call({ id: other.id, act: 'stop' })
      return { response: '늦은 답' }
    })
    await wakeFlows(env, at('03:15'))
    expect(await now()).toMatchObject({ state: 'stopped', results: [] })
  })

  it('두 번이 한꺼번에 깨어나도 지시는 하나이고, 모두 끄면 시작하지 않는다', async () => {
    await add([step('claude', '소식 찾아 정리하기')], 5)
    await Promise.all([wakeFlows(env, at('05:05')), wakeFlows(env, at('05:05'))])
    expect(saved()).toHaveLength(1)
    store.set(COMMANDS, '[]')
    sqlite.exec("INSERT OR REPLACE INTO wake (id, value) VALUES ('on', 'false')")
    await wakeFlows(env, at('05:05') + DAY)
    expect(saved()).toEqual([])
  })

  it('고치면 처음 상태로 돌아가고, 돌고 있으면 고치지 못한다. 이미 지난 시각은 내일부터 시작한다', async () => {
    const flow = await add([step('claude', '소식 찾아 정리하기')], 1)
    await wakeFlows(env, at('03:05'))
    expect(saved()).toEqual([])
    await call({ id: flow.id, act: 'run' })
    expect((await call({ save: { ...flow, name: '새 이름' } })).data.refused).toContain('멈춘 뒤')
    await call({ id: flow.id, act: 'stop' })
    expect((await call({ save: { ...flow, name: '새 이름' } })).data.flows[0]).toMatchObject({ id: flow.id, name: '새 이름', run: null })
    await wakeFlows(env, at('01:05') + DAY)
    expect(saved()).toHaveLength(1)
  })
})
