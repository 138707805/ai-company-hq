// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AiId, Report } from '../../src/agents'
import type { Change, LiveReply } from '../../src/live'
import { fakeD1 } from '../../src/test-d1'
import { onRequest as agent } from './agent/[[route]]'
import { onRequest as github } from './github'
import { onRequest as rest } from './hq'
import { onRequest as live, type LiveEnv } from './live'

const ORIGIN = 'https://hq.example'
const TOKEN = 'test-only-value'
let env: LiveEnv
let sqlite: ReturnType<typeof fakeD1>['sqlite']
let ip = 0

beforeEach(() => {
  const d1 = fakeD1()
  sqlite = d1.sqlite
  env = { CEO_TOKEN: TOKEN, HQ_DB: d1.db, HQ_KV: { get: async () => null, put: async () => {} } }
  vi.stubGlobal('fetch', async () => new Response())
  ip++
})

const call = async (serve: typeof agent, path: string, token: string | undefined, body?: object, method = body ? 'POST' : 'GET') => {
  const response = await serve({ request: new Request(`${ORIGIN}/api/${path}`, { method, headers: { 'CF-Connecting-IP': `198.51.100.${ip}`, ...(token && { Authorization: `Bearer ${token}` }) }, body: body && JSON.stringify(body) }), env })
  return { status: response.status, data: await response.json() }
}
const sync = async (since = 0, changes: Change[] = []): Promise<LiveReply> => (await call(live, 'live', TOKEN, { since, changes })).data
const connect = async (ai: AiId): Promise<string> => (await call(agent, 'agent/key', TOKEN, { ai, on: true })).data.code
const work = (code: string) => call(agent, 'agent/work', code)
const report = (code: string, body: object) => call(agent, 'agent/report', code, body)
const ids = async (code: string) => (await work(code)).data.work.map((w: { id: string }) => w.id)
const order = (id: string, more: object = {}): Change => [`command:${id}`, JSON.stringify({ id, at: '2026-12-25T00:00:00.000Z', text: `${id} 해 줘`, division: 'dev', done: false, ...more })]
const reports = async (): Promise<Report[]> => (await sync()).items.flatMap(([key, value]) => (key.startsWith('report:') && value ? [JSON.parse(value)] : []))

describe('/api/agent', () => {
  it('연결 코드가 없거나 틀리면 막고, CEO 토큰과 연결 코드는 서로의 주소에서 통하지 않는다', async () => {
    await sync(0, [order('secret-order')])
    const code = await connect('muse')
    expect(code).toMatch(/^[0-9a-f]{64}$/)
    for (const bad of [undefined, 'wrong', TOKEN]) {
      expect(await work(bad as string)).toEqual({ status: 401, data: { error: 'unauthorized' } })
      expect((await report(bad as string, { id: 'secret-order', state: 'doing' })).status).toBe(401)
    }
    for (const [serve, path, body] of [[live, 'live', { since: 0, changes: [] }], [rest, 'command', { action: 'mode', mode: 'duet' }], [agent, 'agent/key', { ai: 'pickle', on: true }]] as const) {
      expect((await call(serve, path, code, body)).status).toBe(401)
    }
    expect((await call(github, 'github', code, {})).status).toBeGreaterThanOrEqual(400)
    expect((await call(agent, 'agent/work', code, undefined, 'DELETE')).status).toBe(405)
  })

  it('연결 코드는 해시로만 남고, 끊거나 새로 만들면 예전 코드가 바로 막힌다', async () => {
    const [muse, claude] = [await connect('muse'), await connect('claude')]
    expect(JSON.stringify(sqlite.prepare('SELECT * FROM agents').all())).not.toContain(muse)
    expect((await sync()).agents).toEqual([{ id: 'claude', seen: null }, { id: 'muse', seen: null }])
    await work(muse)
    expect((await sync()).agents[1].seen).toMatch(/^\d{4}-/)
    const next = await connect('muse')
    expect((await work(muse)).status).toBe(401)
    expect((await work(next)).status).toBe(200)
    await call(agent, 'agent/key', TOKEN, { ai: 'muse', on: false })
    expect((await work(next)).status).toBe(401)
    expect((await work(claude)).status).toBe(200)
    for (const body of [{ ai: 'gemini', on: true }, { ai: 'muse' }]) expect((await call(agent, 'agent/key', TOKEN, body)).status).toBe(400)
  })

  it('자기에게 온 지시만 읽고, 정하지 않은 지시는 그때의 총괄 비서실만 읽는다', async () => {
    const [muse, claude] = [await connect('muse'), await connect('claude')]
    await sync(0, [order('both', { ai: ['claude', 'muse'] }), order('claude-only', { ai: ['claude'] }), order('open'), order('finished', { ai: ['muse'], done: true })])
    expect(await ids(muse)).toEqual(['both'])
    const { data } = await work(muse)
    expect(data).toMatchObject({ ai: 'muse', acting: false, work: [{ id: 'both', text: 'both 해 줘', division: 'dev', state: 'waiting' }] })
    expect(data.brief).toMatch(/^# \[업무 지시\]/)
    expect(data.brief).toContain('## 5대 절대 헌법')
    expect(data.brief).toContain('막히면 넘기기: 맡길 창을 못 쓰면 직접 하지 말고 다음 순위 AI에게 넘긴다')
    expect(JSON.stringify(data)).not.toMatch(/claude-only|open 해|finished/)
    const { rev } = await sync(0, [['mode:now', '{"id":"muse"}']])
    expect(await ids(muse)).toEqual(['both', 'open'])
    expect((await work(muse)).data).toMatchObject({ acting: true, brief: expect.stringMatching(/^# \[피클 권한대행 인수인계\][^]*받는 AI: 뮤즈/) })
    await sync(rev, [['mode:now', '{"id":"claude"}']])
    expect(await ids(claude)).toEqual(['both', 'claude-only', 'open'])
  })

  it('GitHub 소식, 다른 AI의 연결, 비공개 앱과 관리자 주소는 AI에게 나가지 않는다', async () => {
    const muse = await connect('muse')
    await connect('claude')
    sqlite.exec("INSERT INTO events VALUES ('1', '2026-12-25', 'secret-repo', 'pr', 'secret-title', 'open', 'https://github.com/o/secret-repo')")
    await sync(0, [order('a', { ai: ['muse'] }), ['contest:c', '{"id":"c","name":"내 공모전","deadline":"2027-02-01T18:00","tags":[],"host":"주최"}'], ['app:own', '{"id":"own","name":"secret-app","admin":"https://secret.example/admin"}']])
    const { data } = await work(muse)
    expect(Object.keys(data)).toEqual(['ai', 'acting', 'at', 'brief', 'work', 'head', 'auto', 'handoff', 'shared'])
    expect(JSON.stringify(data)).not.toMatch(/secret|hash/)
  })

  it('시작과 결과가 화면으로 가고, 보고한 지시는 다시 주지 않으며, 여러 AI의 결과가 따로 남는다', async () => {
    const [muse, claude] = [await connect('muse'), await connect('claude')]
    const { rev } = await sync(0, [order('a', { ai: ['claude', 'muse'] })])
    expect(await report(muse, { id: 'a', state: 'doing' })).toEqual({ status: 200, data: { ok: true } })
    expect(await report(muse, { id: 'a', state: 'doing' })).toEqual({ status: 409, data: { error: 'already_taken' } })
    expect((await work(muse)).data.work[0]).toMatchObject({ state: 'doing', startedAt: expect.stringMatching(/^\d{4}-/) })
    expect((await sync(rev)).items.map(([key]) => key)).toEqual(['report:a/muse']) // 화면은 새로 바뀐 것만 받는다.
    expect(await report(muse, { id: 'a', state: 'done', text: '가'.repeat(2001) })).toEqual({ status: 400, data: { error: 'text_too_long' } }) // 말없이 자르지 않는다.
    await report(muse, { id: 'a', state: 'done', text: '1줄\n2줄\u202e끝' })
    await report(claude, { id: 'a', state: 'done', text: '클로드 결과' })
    expect(await ids(muse)).toEqual([])
    const saved = (await reports()).sort((a, b) => a.ai.localeCompare(b.ai))
    expect(saved.map((r) => [r.command, r.ai, r.state])).toEqual([['a', 'claude', 'done'], ['a', 'muse', 'done']])
    expect(saved[1].text).toBe('1줄\n2줄 끝')
  })

  it('정하지 않은 지시를 두 AI가 함께 가져가지 못하고, 남의 지시나 없는 지시에는 쓰지 못한다', async () => {
    const [pickle, muse] = [await connect('pickle'), await connect('muse')]
    const { rev } = await sync(0, [order('open'), order('other', { ai: ['claude'] })])
    expect((await report(muse, { id: 'open', state: 'doing' })).status).toBe(404)
    const twice = await Promise.all([1, 2].map(() => report(pickle, { id: 'open', state: 'doing' })))
    expect(twice.map((r) => r.status).sort()).toEqual([200, 409])
    for (const id of ['other', 'nope']) expect((await report(muse, { id, state: 'done', text: '끝' })).status).toBe(404)
    for (const body of [{ id: 'open', state: 'done' }, { id: 'open', state: 'done', text: ' ' }, { id: 'open', state: 'deleted' }, { state: 'doing' }]) expect((await report(pickle, body)).status).toBe(400)
    expect(await reports()).toHaveLength(1)
    // 비상이 아니면 이미 시작한 AI의 일이다.
    await sync(rev, [['mode:now', '{"id":"claude"}']])
    expect(await ids(await connect('claude'))).toEqual(['other'])
  })

  it('비상 모드에서는 앞의 AI가 끝내지 못한 지시를 이어받고, 끝낸 것은 다시 하지 않는다', async () => {
    const [pickle, claude, muse] = [await connect('pickle'), await connect('claude'), await connect('muse')]
    await sync(0, [order('half'), order('finished')])
    await report(pickle, { id: 'half', state: 'doing' })
    await report(pickle, { id: 'finished', state: 'done', text: '끝냄' })
    await sync(0, [['mode:now', '{"id":"muse"}']])
    expect(await ids(muse)).toEqual(['half'])
    expect(await ids(claude)).toEqual([])
    expect((await report(muse, { id: 'half', state: 'doing' })).status).toBe(200)
    expect((await report(pickle, { id: 'half', state: 'done', text: '늦은 보고' })).status).toBe(200) // 하던 일의 결과는 버리지 않는다.
    expect((await report(muse, { id: 'half', state: 'done', text: '뮤즈 결과' })).status).toBe(200)
    expect((await reports()).map((r) => [r.command, r.ai])).toEqual(expect.arrayContaining([['finished', 'pickle'], ['half', 'muse'], ['half', 'pickle']]))
  })

  it('AI의 연결 코드가 보고에 섞여 있으면 저장하지 않고, DB가 없으면 그렇다고 알린다', async () => {
    const muse = await connect('muse')
    await sync(0, [order('a', { ai: ['muse'] })])
    expect((await report(muse, { id: 'a', state: 'done', text: `코드는 ${muse}` })).status).toBe(400)
    expect(await reports()).toEqual([])
    env = { ...env, HQ_DB: undefined }
    expect(await work(muse)).toEqual({ status: 501, data: { error: 'db_missing' } })
  })
})
