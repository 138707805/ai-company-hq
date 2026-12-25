// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Env } from './hq'
import { onRequest } from './run'

const ORIGIN = 'https://hq.example'
const SECRET = 'test-only-value'
const RUN_URL = 'https://claude.example/fire'
const RUN_TOKEN = 'test-only-run-value'
const SESSION = 'https://claude.ai/code/session_test'
let store: Map<string, string>
let env: Env
let ip = 0
const fire = vi.fn<typeof fetch>()

beforeEach(() => {
  store = new Map()
  env = {
    CEO_TOKEN: SECRET,
    CLAUDE_RUN_URL: RUN_URL,
    CLAUDE_RUN_TOKEN: RUN_TOKEN,
    HQ_KV: { get: async (key) => store.get(key) ?? null, put: async (key, value) => void store.set(key, value) },
  }
  fire.mockReset().mockImplementation(async () => Response.json({ type: 'routine_fire', claude_code_session_url: SESSION }))
  vi.stubGlobal('fetch', fire)
  ip++
})
afterEach(() => vi.unstubAllGlobals())

const instruction = { id: '1-0', text: '[IRONFRONT] 조준 버그 고쳐줘', projectId: 'ironfront' }
const run = async (body: unknown = instruction, { headers = {}, on = env, method = 'POST' }: { headers?: Record<string, string>; on?: Env; method?: string } = {}) => {
  const response = await onRequest({
    request: new Request(`${ORIGIN}/api/run`, { method, headers: { 'CF-Connecting-IP': `198.51.100.${ip}`, Authorization: `Bearer ${SECRET}`, ...headers }, ...(method === 'POST' && { body: JSON.stringify(body) }) }),
    env: on,
  })
  return [response.status, await response.json()] as const
}
const runs = () => JSON.parse(store.get('hq:runs') ?? '[]')

describe('POST /api/run', () => {
  it('지시와 저장소를 보내 작업을 시작하고 링크만 돌려준다', async () => {
    expect(await run()).toEqual([200, { configured: true, ok: true, url: SESSION }])
    expect(fire).toHaveBeenCalledTimes(1)
    const [url, init] = fire.mock.calls[0]
    expect(url).toBe(RUN_URL)
    expect(init).toMatchObject({ method: 'POST', headers: { Authorization: `Bearer ${RUN_TOKEN}`, 'anthropic-version': '2023-06-01' } })
    expect(JSON.parse(String(init!.body))).toEqual({ text: '지시: [IRONFRONT] 조준 버그 고쳐줘\n프로젝트: IRONFRONT\n저장소: https://github.com/138707805/ironfront-fps' })
    expect(runs()).toEqual([{ id: '1-0', day: expect.stringMatching(/^\d{4}-\d\d-\d\d$/) }])
    expect([...store.keys()]).toEqual(['hq:runs']) // 누구나 읽는 hq:state에는 아무것도 남기지 않는다.
  })

  it('대상 프로젝트가 없는 지시는 글만 보낸다', async () => {
    await run({ id: '2-0', text: '회의 자료 정리' })
    expect(JSON.parse(String(fire.mock.calls[0][1]!.body))).toEqual({ text: '지시: 회의 자료 정리' })
  })

  it.each<[string, unknown, Parameters<typeof run>[1], number, object]>([
    ['틀린 토큰', instruction, { headers: { Authorization: 'Bearer wrong' } }, 401, { error: 'unauthorized' }],
    ['다른 오리진', instruction, { headers: { Origin: 'https://evil.example' } }, 403, { error: 'forbidden_origin' }],
    ['GET', instruction, { method: 'GET' }, 405, { error: 'method_not_allowed' }],
    ['번호 없는 지시', { text: '무엇' }, {}, 400, { error: 'missing_field' }],
    ['빈 지시', { id: '1', text: ' \n ' }, {}, 400, { error: 'missing_field' }],
    ['CEO HQ', { ...instruction, projectId: 'ceo-hq' }, {}, 400, { error: 'excluded_project' }],
  ])('%s은 시작하지 않는다', async (_, body, options, status, error) => {
    expect(await run(body, options)).toEqual([status, error])
    expect(fire).not.toHaveBeenCalled()
    expect(store.size).toBe(0)
  })

  it('KV나 실행 주소, 토큰이 없으면 시작하지 않고 알린다', async () => {
    expect(await run(instruction, { on: { ...env, HQ_KV: undefined } })).toEqual([200, { configured: false }])
    expect(await run(instruction, { on: { ...env, CLAUDE_RUN_URL: undefined } })).toEqual([501, { error: 'run_not_configured' }])
    expect(await run(instruction, { on: { ...env, CLAUDE_RUN_TOKEN: '' } })).toEqual([501, { error: 'run_not_configured' }])
    expect(fire).not.toHaveBeenCalled()
  })

  it('같은 지시는 한 번만, 하루에 10건까지만 시작한다', async () => {
    store.set('hq:runs', JSON.stringify([{ id: '어제', day: '2026-01-01' }])) // 지난날의 기록은 오늘 한도에 세지 않는다.
    for (let i = 0; i < 10; i++) expect((await run({ ...instruction, id: `n-${i}` }))[0]).toBe(200)
    expect(await run({ ...instruction, id: 'n-0' })).toEqual([409, { error: 'already_run' }])
    expect(await run({ ...instruction, id: 'n-10' })).toEqual([409, { error: 'daily_limit' }])
    expect(fire).toHaveBeenCalledTimes(10)
  })

  it('Claude가 거절하면 이유 번호만 알리고, 1초 뒤 기록을 지워 다시 누를 수 있게 한다', async () => {
    fire.mockResolvedValueOnce(Response.json({ error: { message: `bad ${RUN_TOKEN}` } }, { status: 401 }))
    const puts: number[] = []
    const { put } = env.HQ_KV!
    env.HQ_KV!.put = (key, value) => (puts.push(Date.now()), put(key, value))
    expect(await run()).toEqual([502, { error: 'run_refused', status: 401 }])
    expect(puts[1] - puts[0]).toBeGreaterThanOrEqual(990)
    expect(runs()).toEqual([])
    expect((await run())[0]).toBe(200)
  })

  it.each<[string, () => Promise<Response>]>([
    ['5xx', async () => new Response('', { status: 503 })],
    ['연결 끊김이나 시간 초과', async () => Promise.reject(new Error(`fail ${RUN_TOKEN}`))],
  ])('%s면 시작됐을 수 있으므로 다시 시작하지 않는다', async (_, answer) => {
    fire.mockImplementationOnce(answer)
    expect(await run()).toEqual([502, { error: 'run_unknown' }])
    expect(await run()).toEqual([409, { error: 'already_run' }])
    expect(fire).toHaveBeenCalledTimes(1)
  })

  it('기록하지 못하면 시작하지도 않는다', async () => {
    env.HQ_KV!.put = async () => Promise.reject(new Error('quota'))
    expect(await run()).toEqual([503, { error: 'storage_failed' }])
    expect(fire).not.toHaveBeenCalled()
  })

  it.each([['다른 주소', { claude_code_session_url: 'https://evil.example' }], ['빈 답', null]])('시작했지만 링크가 %s면 작업 목록 주소를 준다', async (_, body) => {
    fire.mockResolvedValueOnce(Response.json(body))
    expect(await run()).toEqual([200, { configured: true, ok: true, url: 'https://claude.ai/code' }])
  })
})
