// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Report } from '../../src/agents'
import type { Change, LiveReply } from '../../src/live'
import { fakeD1 } from '../../src/test-d1'
import { onRequest as agent } from './agent/[[route]]'
import { onRequest as rest } from './hq'
import { onRequest as live, type LiveEnv } from './live'
import { onRequest as research } from './research'
import { onRequest as review } from './review'

const TOKEN = 'test-only-value'
const KEY = 'test-only-gemini'
let env: LiveEnv
let sqlite: ReturnType<typeof fakeD1>['sqlite']
let jobs: Promise<unknown>[]
let sent: { url: string; headers: Record<string, string>; body?: { input: string } }[]
let google: () => Response
let prompts: { messages: { content: string }[] }[]
let gpt: () => unknown
let ip = 0

beforeEach(() => {
  const d1 = fakeD1()
  sqlite = d1.sqlite
  jobs = []
  sent = []
  prompts = []
  google = () => Response.json({ id: 'run-1', status: 'in_progress' })
  gpt = () => ({ choices: [{ message: { content: '확인 필요\n- 출처를 열어 보지 못했습니다' } }] })
  env = { CEO_TOKEN: TOKEN, GEMINI_API_KEY: KEY, HQ_DB: d1.db, HQ_KV: { get: async () => null, put: async () => {} }, AI: { run: async (_, input) => (prompts.push(input as never), gpt()) } }
  vi.stubGlobal('fetch', async (url: string, init: { headers: Record<string, string>; body?: string }) => {
    if (!url.startsWith('https://generativelanguage.googleapis.com/')) return new Response() // 앱 접속 확인
    sent.push({ url, headers: init.headers, body: init.body && JSON.parse(init.body) })
    return google()
  })
  ip++
})

/** 응답 뒤에 이어지는 일까지 끝나기를 기다린다. */
async function call(serve: typeof live, path: string, body?: object, token = TOKEN) {
  const response = await serve({
    request: new Request(`https://hq.example/api/${path}`, { method: body ? 'POST' : 'GET', headers: { 'CF-Connecting-IP': `192.0.2.${ip}`, Authorization: `Bearer ${token}` }, body: body && JSON.stringify(body) }),
    env,
    waitUntil: (job) => void jobs.push(job),
  })
  await Promise.all(jobs)
  return { status: response.status, data: await response.json() }
}
const sync = async (changes: Change[] = []): Promise<LiveReply> => (await call(live, 'live', { since: 0, changes })).data
const order = (id: string, more: object = {}): Change => [`command:${id}`, JSON.stringify({ id, at: '2026-12-25T00:00:00.000Z', text: `${id} 조사`, division: 'intel', done: false, ai: ['gemini'], ...more })]
const reports = async (): Promise<Record<string, Report>> => Object.fromEntries((await sync()).items.flatMap(([key, value]) => (key.startsWith('report:') && value ? [[key.slice(7), JSON.parse(value)]] : [])))
const send = (id = 'a', text = `${id} 조사`) => call(research, 'research', { id, text })
const completed = (text: string) => () => Response.json({ status: 'completed', steps: [{ type: 'user_input', content: [{ type: 'text', text: '물음' }] }, { type: 'model_output', content: [{ type: 'text', text: '중간' }] }, { type: 'google_search_call', content: [] }, { type: 'model_output', content: [{ type: 'text', text }] }] })
const pending = () => sqlite.prepare('SELECT id, run FROM runs').all().map((r) => ({ ...r }))

describe('Gemini 조사', () => {
  it('확인한 글만 구글로 보내고, 결과를 저장한 뒤 GPT가 검수한다', async () => {
    await sync([order('a'), order('secret-order'), ['contest:c', '{"id":"c","name":"secret-contest","deadline":"2027-02-01T18:00","tags":[],"host":"주최"}'], ['app:own', '{"id":"own","name":"secret-app"}']])
    expect(await send()).toEqual({ status: 200, data: { ok: true } })
    expect(sent).toHaveLength(1)
    expect(sent[0].headers['x-goog-api-key']).toBe(KEY)
    expect(sent[0].url).not.toContain(KEY)
    expect(sent[0].body!.input).toMatch(/주제: a 조사$/)
    expect(JSON.stringify(sent[0].body)).not.toMatch(/secret|헌법/)
    expect((await reports())['a/gemini'].state).toBe('doing')
    expect(pending()).toEqual([{ id: 'a', run: 'run-1' }])

    google = completed('조사 결과')
    await sync() // 이번 차례에 받아 다음 차례에 보인다.
    expect(sent.at(-1)!.url).toMatch(/\/interactions\/run-1$/)
    expect(await reports()).toMatchObject({ 'a/gemini': { state: 'done', text: '조사 결과' }, 'a/gpt': { ai: 'gpt', text: '확인 필요\n- 출처를 열어 보지 못했습니다' } })
    expect(pending()).toEqual([])
    const asked = sent.length
    await sync()
    expect([sent.length, prompts.length]).toEqual([asked, 1]) // 끝난 뒤에는 더 묻지 않는다.
  })

  it('토큰이 없거나 키가 없거나 지시가 없으면 보내지 않고, 두 번 눌러도 한 번만 보낸다', async () => {
    await sync([order('a')])
    expect((await call(research, 'research', { id: 'a', text: 'a' }, 'wrong')).status).toBe(401)
    expect((await call(review, 'review', { id: 'a' }, 'wrong')).status).toBe(401)
    expect(await send('nope')).toEqual({ status: 404, data: { error: 'not_found' } })
    expect((await send('a', ' ')).status).toBe(400)
    expect((await send('a', `키는 ${TOKEN}`)).data).toEqual({ error: 'secret_in_body' })
    env.GEMINI_API_KEY = undefined
    expect(await send()).toEqual({ status: 501, data: { error: 'gemini_missing' } })
    env.GEMINI_API_KEY = KEY
    expect(sent).toEqual([])
    const twice = await Promise.all([send(), send()])
    expect(twice.map((r) => r.status).sort()).toEqual([200, 409])
    expect(sent).toHaveLength(1)
  })

  it.each([
    ['지역이 막히면', 400, { error: { message: 'User location is not supported for the API use.' } }, '지역'],
    ['키가 틀리면', 400, { error: { message: 'API key not valid.' } }, 'GEMINI_API_KEY'],
    ['무료 사용량을 넘으면', 429, {}, '무료 사용량'],
    ['그 밖에는', 500, {}, '500'],
  ])('%s 까닭을 적고, 검수하지 않으며, 다시 보낼 수 있다', async (_, status, body, reason) => {
    await sync([order('a')])
    google = () => Response.json(body, { status })
    await send()
    const { 'a/gemini': failed, 'a/gpt': opinion } = await reports()
    expect(failed).toMatchObject({ state: 'failed', text: expect.stringContaining(reason) })
    expect(opinion).toBeUndefined()
    expect(prompts).toEqual([])
    google = () => Response.json({ id: 'run-2' })
    expect((await send()).status).toBe(200)
    expect(pending()).toEqual([{ id: 'a', run: 'run-2' }])
  })

  it('끝내지 못한 조사는 실패로 적고, 잠깐의 오류는 기다리며, 너무 오래 걸리면 놓아준다', async () => {
    await sync([order('a'), order('b')])
    await send()
    google = () => new Response('', { status: 503 })
    await sync()
    expect((await reports())['a/gemini'].state).toBe('doing')
    google = () => Response.json({ status: 'incomplete', steps: [] })
    await sync()
    expect((await reports())['a/gemini'].state).toBe('failed')
    google = () => Response.json({ id: 'run-b', status: 'in_progress' })
    await send('b')
    sqlite.exec("UPDATE runs SET at = '2026-01-01T00:00:00.000Z'")
    await sync()
    expect((await reports())['b/gemini'].state).toBe('failed')
    expect(pending()).toEqual([])
  })

  it.each([['빈 답', ''], ['JSON이 아닌 답', '<html>'], ['모양이 다른 답', 'null']])('구글이 %s을 주면, 보낼 때는 실패로 적고 기다릴 때는 계속 기다린다', async (_, body) => {
    await sync([order('a')])
    google = () => new Response(body)
    expect((await send()).status).toBe(200)
    expect((await reports())['a/gemini']).toMatchObject({ state: 'failed', text: expect.stringContaining('답을 받지 못했습니다') })
    expect(pending()).toEqual([])
    google = () => Response.json({ id: 'run-2' })
    await send()
    google = () => new Response(body)
    await sync()
    expect((await reports())['a/gemini'].state).toBe('doing')
    expect(pending()).toEqual([{ id: 'a', run: 'run-2' }])
  })

  it('기다리는 동안 지운 지시의 결과는 되살리지 않고, 긴 결과는 잘랐다고 적는다', async () => {
    await sync([order('a'), order('b')])
    await send()
    await send('b')
    google = completed('가'.repeat(3000))
    await call(live, 'live', { since: 1e6, changes: [['command:a', null], ['report:a/gemini', null]] })
    const saved = await reports()
    expect(Object.keys(saved).sort()).toEqual(['b/gemini', 'b/gpt'])
    expect(saved['b/gemini'].text).toMatch(/^가+\n\(길어서 여기서 잘랐습니다\)$/)
    expect(saved['b/gemini'].text).toHaveLength(2000)
  })
})

describe('GPT 검수', () => {
  const connect = async (ai: string): Promise<string> => (await call(agent, 'agent/key', { ai, on: true })).data.code
  const done = (code: string, text = '끝냈습니다') => call(agent, 'agent/report', { id: 'a', state: 'done', text }, code)

  it('AI가 보고하면 지시와 보고만 보고 검수하며, 그 의견은 AI의 일감이나 로그인 없는 주소에 나오지 않는다', async () => {
    const muse = await connect('muse')
    await sync([order('a', { ai: ['muse', 'claude'] }), order('secret-order')])
    expect((await call(agent, 'agent/report', { id: 'a', state: 'doing' }, muse)).status).toBe(200)
    expect(prompts).toEqual([])
    await done(muse)
    expect(prompts).toHaveLength(1)
    expect(JSON.parse(prompts[0].messages[1].content)).toEqual({ 지시: 'a 조사', 담당: 'intel', 보고: [{ ai: 'muse', text: '끝냈습니다' }] })
    expect((await reports())['a/gpt'].text).toContain('확인 필요')
    const claude = await connect('claude')
    expect((await call(agent, 'agent/work', undefined, claude)).data.work).toMatchObject([{ id: 'a', state: 'waiting' }]) // 검수 의견이 다른 AI의 일을 막지 않는다.
    for (const [serve, path, token] of [[agent, 'agent/work', claude], [rest, 'state', ''], [rest, 'osint', '']] as const) expect(JSON.stringify((await call(serve, path, undefined, token)).data)).not.toContain('확인 필요')
  })

  it('GPT가 실패해도 보고는 남고, 버튼으로 다시 받는다', async () => {
    const muse = await connect('muse')
    await sync([order('a', { ai: ['muse'] })])
    expect((await call(review, 'review', { id: 'a' })).status).toBe(502) // 보고가 아직 없다.
    gpt = () => { throw new Error('limit') }
    expect((await done(muse)).status).toBe(200)
    expect(Object.keys(await reports())).toEqual(['a/muse'])
    expect(await call(review, 'review', { id: 'a' })).toEqual({ status: 502, data: { error: 'review_failed' } })
    gpt = () => ({ choices: [{ message: { content: '통과 가능' } }] })
    expect((await call(review, 'review', { id: 'a' })).status).toBe(200)
    expect((await reports())['a/gpt'].text).toBe('통과 가능')
  })

  it('검수하는 동안 새 보고가 오거나 지시를 지우면 늦은 의견을 버린다', async () => {
    const [muse, claude] = [await connect('muse'), await connect('claude')]
    await sync([order('a', { ai: ['muse', 'claude'] })])
    let release = (_: unknown) => {}
    gpt = () => new Promise((resolve) => (release = resolve))
    const first = done(muse)
    await vi.waitFor(() => expect(prompts).toHaveLength(1))
    const slow = release
    gpt = () => ({ choices: [{ message: { content: '두 보고를 본 의견' } }] })
    const second = done(claude)
    await vi.waitFor(() => expect(prompts).toHaveLength(2))
    slow({ choices: [{ message: { content: '첫 보고만 본 의견' } }] })
    await Promise.all([first, second])
    expect((await reports())['a/gpt'].text).toBe('두 보고를 본 의견')

    gpt = async () => (await call(live, 'live', { since: 1e6, changes: ['command:a', 'report:a/muse', 'report:a/claude', 'report:a/gpt'].map((key) => [key, null]) }), { choices: [{ message: { content: '늦은 의견' } }] })
    jobs = []
    expect((await call(review, 'review', { id: 'a' })).status).toBe(502)
    expect(await reports()).toEqual({})
  })
})
