// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeD1 } from '../../src/test-d1'
import { DUTY_MAX, type DutyView } from '../../src/duties'
import { Waker, nextWake } from '../../worker/index'
import { onRequest as mcp } from '../mcp'
import { onRequest, wake } from './duties'
import { COMMANDS, handoverPacketOf } from './hq'
import { run, type LiveEnv } from './live'

const TOKEN = 'test-only-value'
const at = (time: string) => Date.parse(`2026-12-30T${time}:00+09:00`)
let store: Map<string, string>
let env: LiveEnv
let sqlite: ReturnType<typeof fakeD1>['sqlite']
let aiRun: ReturnType<typeof vi.fn>
let puts = 0
let ip = 0

type Row = Record<string, unknown>
const saved = (): Row[] => JSON.parse(store.get(COMMANDS) ?? '[]')
const board = () => sqlite.prepare("SELECT key, value FROM items WHERE key LIKE 'command:%'").all()
const call = async (body?: object, token = TOKEN) => {
  const response = await onRequest({
    request: new Request('https://hq.example/api/duties', { method: body ? 'POST' : 'GET', headers: { Authorization: `Bearer ${token}`, 'CF-Connecting-IP': `203.0.113.${ip}` }, body: body && JSON.stringify(body) }),
    env,
  })
  return { status: response.status, data: (await response.json()) as DutyView & { refused?: string; error?: string } }
}
const add = (text: string, hour = 9) => call({ add: { text, hour, division: 'intel' } })
const close = (index: number, status = 'done') => {
  const list = saved()
  list[index].status = status
  store.set(COMMANDS, JSON.stringify(list))
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: at('08:00') })
  store = new Map()
  puts = 0
  ip++
  const d1 = fakeD1()
  sqlite = d1.sqlite
  await run(d1.db)
  aiRun = vi.fn(async () => ({ response: '초안입니다.' }))
  vi.stubGlobal('fetch', vi.fn(async (url: string) => Response.json(String(url).includes('/users/') ? [{ name: 'champ-training', html_url: 'https://github.com/138707805/champ-training', pushed_at: '2026-12-29T23:30:00Z' }] : { items: [] })))
  env = { CEO_TOKEN: TOKEN, HQ_DB: d1.db, HQ_KV: { get: async (k) => store.get(k) ?? null, put: async (k, v) => void (puts++, store.set(k, v)) }, AI: { run: aiRun as never } }
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('되풀이할 일', () => {
  it('정한 시각 전에는 만들지 않고, 지나면 하루에 한 번만 대기 지시와 게시판 항목을 만든다', async () => {
    const { data } = await add('공개 소식 찾아 정리하기')
    await wake(env, at('08:05'))
    expect(saved()).toEqual([])
    await wake(env, at('09:05'))
    const id = `duty:${data.duties[0].id}:2026-12-30`
    expect(saved()).toHaveLength(1)
    expect(saved()[0]).toMatchObject({ id, action: 'instruct', status: 'queued', ai: ['claude'], division: 'intel', text: '공개 소식 찾아 정리하기' })
    expect(board()).toHaveLength(1)
    expect(aiRun).not.toHaveBeenCalled() // 등록할 때 거른 일이라 AI로 다시 판단하지 않는다.
    close(0)
    await wake(env, at('10:05'))
    expect(saved()).toHaveLength(1)
    await wake(env, at('09:05') + 86_400_000)
    expect(saved()).toHaveLength(2)
  })

  it('화면을 열지 않아도 한 시간에 한 번 저장소를 새로 보고, 기록 없는 작업을 교대 패킷에 싣는다', async () => {
    await add('공개 소식 찾아 정리하기', 23)
    for (const time of ['08:30', '08:35', '09:25']) await wake(env, at(time))
    expect(vi.mocked(fetch).mock.calls.filter(([url]) => String(url).includes('api.github.com/users/'))).toHaveLength(1)
    expect((await handoverPacketOf(env, at('09:25'))).attention).toEqual(['기록 없는 작업: champ-training 저장소가 2026-12-30 08:30 KST에 바뀌었는데 지시 기록이 없음'])
    await wake(env, at('09:30'))
    expect(vi.mocked(fetch).mock.calls.filter(([url]) => String(url).includes('api.github.com/users/'))).toHaveLength(2)
  })

  it('두 번이 한꺼번에 깨어나도 하나만 만든다', async () => {
    await add('공개 소식 찾아 정리하기')
    await Promise.all([wake(env, at('09:05')), wake(env, at('09:05'))])
    expect(saved()).toHaveLength(1)
    expect(board()).toHaveLength(1)
  })

  it('앞 지시가 끝나지 않았으면 다음 날에도 새로 만들지 않는다', async () => {
    await add('공개 소식 찾아 정리하기')
    await wake(env, at('09:05'))
    close(0, 'running')
    await wake(env, at('09:05') + 86_400_000)
    expect(saved()).toHaveLength(1)
  })

  it('놓친 시각은 다음에 깨어났을 때 만든다', async () => {
    await add('공개 소식 찾아 정리하기')
    await wake(env, at('13:05'))
    expect(saved()).toHaveLength(1)
  })

  it('저장에 실패하면 되돌려 다음 시각에 다시 만든다', async () => {
    await add('공개 소식 찾아 정리하기')
    const { put } = env.HQ_KV!
    env.HQ_KV!.put = async () => { throw new Error('limit') }
    await expect(wake(env, at('09:05'))).rejects.toThrow('limit')
    expect(board()).toEqual([])
    env.HQ_KV!.put = put
    await wake(env, at('10:05'))
    expect(saved()).toHaveLength(1)
  })

  it('끄면 아무것도 쓰지 않고, 켜면 다시 만든다', async () => {
    await add('공개 소식 찾아 정리하기')
    expect((await call({ on: false })).data.on).toBe(false)
    expect(await wake(env, at('09:05'))).toBeNull()
    expect(puts).toBe(0)
    expect((await call({ on: true })).data.on).toBe(true)
    await wake(env, at('10:05'))
    expect(saved()).toHaveLength(1)
  })

  it('빨강 일과 상한을 넘는 일은 등록하지 않고, 저장돼 있어도 시작하지 않는다', async () => {
    expect((await add('요금 결제하기')).data.refused).toContain('돈·결제')
    for (let i = 0; i < DUTY_MAX; i++) await add(`소식 ${i} 요약하기`)
    expect((await add('소식 더 요약하기')).data.refused).toContain(`${DUTY_MAX}개`)
    sqlite.exec(`UPDATE wake SET value = '[{"id":"x","text":"요금 결제하기","hour":9,"division":null}]' WHERE id = 'duties'`)
    await wake(env, at('09:05'))
    expect(saved()).toEqual([])
  })

  it('뺐다가 다시 넣어도 하루 상한을 넘지 않는다', async () => {
    for (let i = 0; i < DUTY_MAX; i++) await add(`소식 ${i} 요약하기`)
    await wake(env, at('09:05'))
    const { data } = await call()
    await call({ remove: data.duties[0].id })
    await add('새 소식 요약하기')
    await wake(env, at('10:05'))
    expect(saved()).toHaveLength(DUTY_MAX)
  })

  it('기다리던 지시는 권한대행이 켜져 있을 때만 판단하고 빨강은 보류한다', async () => {
    const order = (id: string, text: string) => ({ id, at: '2026-12-30T00:00:00.000Z', action: 'instruct', status: 'queued', text })
    store.set(COMMANDS, JSON.stringify([order('a', '카드 결제해 줘'), order('b', '일정 요약해 줘')]))
    sqlite.exec(`INSERT INTO items (key, value, rev) VALUES ('acting:now', '{"on":false}', 1)`)
    expect(await wake(env, at('09:05'))).toMatchObject({ judged: 0 })
    sqlite.exec(`UPDATE items SET value = '{"on":true}' WHERE key = 'acting:now'`)
    expect(await wake(env, at('10:05'))).toMatchObject({ judged: 2 })
    expect(saved().map((c) => c.status)).toEqual(['blocked', 'queued'])
    expect(aiRun).toHaveBeenCalledTimes(1) // 빨강은 AI를 부르지 않는다.
  })

  it('만든 지시를 MCP가 읽고, 보고하면 그 지시에 남아 화면 상태로 돌아온다', async () => {
    await add('공개 소식 찾아 정리하기')
    vi.setSystemTime(at('09:05'))
    await wake(env, at('09:05'))
    const rpc = async (name: string, args: object) => {
      const response = await mcp({
        request: new Request('https://hq.example/mcp', { method: 'POST', headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json', 'CF-Connecting-IP': `203.0.113.${ip}` }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) }),
        env,
      })
      return ((await response.json()) as { result: { structuredContent: { commands: Row[]; ok: boolean } } }).result.structuredContent
    }
    const [command] = (await rpc('hq_list_commands', { status: 'queued' })).commands
    expect(command).toMatchObject({ status: 'queued', ai: ['claude'] })
    expect((await rpc('hq_submit_report', { id: command.id, status: 'done', note: '새 소식 없음' })).ok).toBe(true)
    expect(saved()[0]).toMatchObject({ status: 'done', note: '[클로드 듀엣] 새 소식 없음' })
    expect((await call()).data.duties[0].status).toBe('done')
    expect(sqlite.prepare("SELECT key FROM items WHERE key LIKE 'report:%'").all()).toHaveLength(1)
  })

  it('로그인하지 않으면 읽지도 바꾸지도 못하고, 형식이 틀리면 400이다', async () => {
    expect((await call(undefined, 'wrong')).status).toBe(401)
    expect((await call({ on: false }, 'wrong')).status).toBe(401)
    for (const body of [{}, { add: { text: '', hour: 9, division: null } }, { add: { text: '요약', hour: 24, division: null } }, { add: { text: '요약', hour: 9, division: 'none' } }]) expect((await call(body)).status).toBe(400)
  })
})

describe('알람 Worker', () => {
  it('5분마다 다음 5분 경계를 고른다', () => {
    expect(nextWake(at('09:04'))).toBe(at('09:05'))
    expect(nextWake(at('09:05'))).toBe(at('09:10'))
    expect(nextWake(at('23:59'))).toBe(at('00:00') + 86_400_000)
  })

  it('처음 부를 때만 알람을 걸고, 일이 실패해도 다음 알람은 남는다', async () => {
    let alarm: number | null = null
    const setAlarm = vi.fn(async (time: number) => void (alarm = time))
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const waker = new Waker({ storage: { getAlarm: async () => alarm, setAlarm } }, {})
    await waker.fetch()
    await waker.fetch()
    expect(setAlarm).toHaveBeenCalledTimes(1)
    expect(alarm).toBe(at('08:05'))
    vi.setSystemTime(at('08:05'))
    await waker.alarm() // KV와 DB가 없어 실패한다.
    expect(alarm).toBe(at('08:10'))
    expect(error).toHaveBeenCalledTimes(1)
  })
})
