// @vitest-environment node
// 피클이 끊기면 클로드 듀엣의 예약을 한 번만 실행시키는지 — 열쇠 없음 · 한 번만 · 거절 뒤 재시도 상한 · 답 없음 · 시험 제외 · 비밀값 미노출.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeD1 } from '../../src/test-d1'
import { FAILOVER_KEY } from '../../src/failover'
import { RELAY_KEY } from '../../src/relayBridge'
import { nextWake } from '../../worker/index'
import { DUET_WAKE_TRIES } from './duetWake'
import { runFailover } from './failover'
import type { KV } from './hq'
import { run, type LiveEnv } from './live'

const NOW = Date.parse('2026-12-30T04:10:00+09:00')
const MIN = 60_000
const URL_ = 'https://api.anthropic.com/v1/claude_code/routines/trig_testonly/fire'
const KEY = 'test-only-wake-token'
let store: Map<string, string>
let sqlite: ReturnType<typeof fakeD1>['sqlite']
let env: LiveEnv
let answer: () => Promise<Response>
let fetched: ReturnType<typeof vi.fn<(url: string, init: RequestInit) => Promise<Response>>>

const iso = (ms: number) => new Date(ms).toISOString()
const touch = (id: string, at: number) => sqlite.exec(`INSERT OR REPLACE INTO agents (id, hash, seen) VALUES ('${id}', 'h', '${iso(at)}')`)
const at = (min: number) => {
  vi.setSystemTime(NOW + min * MIN)
  return runFailover(env, NOW + min * MIN)
}
const fired = () => fetched.mock.calls.length

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: NOW })
  store = new Map()
  const d1 = fakeD1()
  sqlite = d1.sqlite
  await run(d1.db)
  answer = async () => new Response('{}', { status: 200 })
  fetched = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(() => answer())
  vi.stubGlobal('fetch', fetched)
  const kv: NonNullable<KV> = { get: async (k) => store.get(k) ?? null, put: async (k, v) => void store.set(k, v) }
  env = { HQ_DB: d1.db, HQ_KV: kv, DUET_WAKE_URL: ` ${URL_}\n`, DUET_WAKE_TOKEN: `${KEY}\n` }
  touch('pickle', NOW)
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('듀엣 바로 깨우기', () => {
  it('5분 알람으로 피클의 마지막 신호부터 늦어도 25분 안에 부르고, 같은 부재에는 다시 부르지 않는다', async () => {
    // 신호가 알람 경계의 어디에 있든(1분 단위) 처음 부른 시각을 잰다.
    for (let offset = 0; offset < 5; offset++) {
      const last = NOW + offset * (24 * 60 + 1) * MIN
      touch('pickle', last)
      fetched.mockClear()
      let first = 0
      for (let t = nextWake(last); t < last + 3 * 60 * MIN; t = nextWake(t)) {
        await at((t - NOW) / MIN)
        if (!first && fired()) first = t
      }
      expect(first - last).toBeGreaterThanOrEqual(20 * MIN)
      expect(first - last).toBeLessThanOrEqual(25 * MIN)
      expect(fired()).toBe(1)
    }
    const [url, init] = fetched.mock.calls[0]
    expect(url).toBe(URL_)
    expect(init).toMatchObject({ method: 'POST', headers: { Authorization: `Bearer ${KEY}`, 'anthropic-version': '2023-06-01' } })
  })

  it('열쇠가 하나라도 없으면 부르지 않고 전처럼 경보만 남긴다', async () => {
    for (const missing of [{ DUET_WAKE_TOKEN: undefined }, { DUET_WAKE_URL: undefined }, { DUET_WAKE_URL: '  ' }]) {
      store.clear()
      env = { ...env, DUET_WAKE_URL: URL_, DUET_WAKE_TOKEN: KEY, ...missing }
      expect((await at(30)).run).toMatchObject({ ok: true, processed: { alert: 1, wake: 0 } })
    }
    expect(fired()).toBe(0)
  })

  it('피클이 돌아왔다가 다시 끊기면 새로 한 번 부른다', async () => {
    await at(30)
    touch('pickle', NOW + 32 * MIN)
    await at(35)
    expect(fired()).toBe(1)
    await at(55)
    await at(60)
    expect(fired()).toBe(2)
  })

  it('듀엣의 신호가 먼저 꺼져 부재 구간이 닫혔다 다시 열려도 한 번만 부른다', async () => {
    touch('claude', NOW + 2 * MIN) // 17분까지 살아 있다
    expect((await at(16)).run).toMatchObject({ acting: 'claude', processed: { alert: 1, wake: 1 } })
    expect(await at(19)).toMatchObject({ reason: 'pickle_alive' }) // 20분이 안 됐고 총괄 계산이 피클로 돌아간 틈
    expect((await at(21)).run).toMatchObject({ processed: { alert: 1, wake: 0 } })
    expect(fired()).toBe(1)
  })

  it('거절되면 성공으로 적지 않고 다음 알람에 다시 부르며, 모두 세 번에서 멈춘다', async () => {
    answer = async () => new Response('{}', { status: 401 })
    expect((await at(20)).run).toMatchObject({ ok: false, error: 'duet_wake_401', processed: { alert: 1, wake: 0 } })
    for (let m = 25; m <= 60; m += 5) await at(m)
    expect(fired()).toBe(DUET_WAKE_TRIES)
  })

  it('거절 뒤 다음 알람에 성공하면 성공으로 남기고 더 부르지 않는다', async () => {
    answer = async () => new Response('{}', { status: 503 })
    await at(20)
    answer = async () => new Response('{}', { status: 200 })
    expect((await at(25)).run).toMatchObject({ ok: true, processed: { alert: 0, wake: 1 } })
    await at(30)
    expect(fired()).toBe(2)
  })

  it('답을 못 받으면 이미 실행됐을 수 있어 다시 부르지 않고, 그렇게 적는다', async () => {
    answer = async () => Promise.reject(new Error('timeout'))
    expect((await at(20)).run).toMatchObject({ ok: false, error: 'duet_wake_no_answer', processed: { wake: 0 } })
    await at(25)
    expect(fired()).toBe(1)
  })

  it('두 알람이 겹쳐도 한 번만 부른다', async () => {
    vi.setSystemTime(NOW + 20 * MIN)
    await Promise.all([runFailover(env, NOW + 20 * MIN), runFailover(env, NOW + 20 * MIN)])
    expect(fired()).toBe(1)
  })

  it('주소가 정해진 모양이 아니면 토큰을 보내지 않는다', async () => {
    env = { ...env, DUET_WAKE_URL: 'https://example.com/v1/claude_code/routines/trig_testonly/fire' }
    expect((await at(20)).run).toMatchObject({ ok: false, error: 'duet_wake_bad_url' })
    expect(fired()).toBe(0)
  })

  it('강제 시험, 수동 고정, 뮤즈가 이어받은 때에는 부르지 않는다', async () => {
    vi.setSystemTime(NOW + MIN)
    expect((await runFailover(env, NOW + MIN, { force: true })).run).toMatchObject({ trigger: 'force-test' })
    touch('muse', NOW + 28 * MIN)
    expect((await at(30)).run).toMatchObject({ acting: 'muse', processed: { alert: 1, wake: 0 } })
    sqlite.exec(`INSERT INTO acting_override (id, ai, at) VALUES ('now', 'claude', '${iso(NOW)}')`)
    expect(await at(60)).toMatchObject({ reason: 'delegation_off' })
    expect(fired()).toBe(0)
  })

  it('토큰과 예약 주소는 상태, 쪽지, 표 어디에도 남지 않는다', async () => {
    answer = async () => new Response('{}', { status: 500 })
    await at(20)
    const saved = [store.get(FAILOVER_KEY), store.get(RELAY_KEY), JSON.stringify(sqlite.prepare('SELECT * FROM wake').all())].join()
    expect(saved).toContain('duet_wake_500')
    expect(saved).not.toContain(KEY)
    expect(saved).not.toContain('trig_testonly')
  })
})
