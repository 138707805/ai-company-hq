// @vitest-environment node
// 24시간 무인 폴백 엔진 — 피클 부재 게이트 · 인수인계 경보 · 미읽음 쪽지 요약 · 대기 지시 초안 · 마감 경보 · 상태 API · /run-now.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeD1 } from '../../src/test-d1'
import { FAILOVER_AFTER_MS, FAILOVER_KEY, FAILOVER_RADAR_EVERY_MS, failoverLabel, failoverStatusOf } from '../../src/failover'
import { RELAY_KEY, RELAY_SYSTEM_ID, cleanRelayList } from '../../src/relayBridge'
import { Waker, nextWake } from '../../worker/index'
import { readFailoverState, runFailover } from './failover'
import { COMMANDS, STATE, onRequest as hq, type KV } from './hq'
import { run, type LiveEnv } from './live'

const TOKEN = 'test-only-value'
const NOW = Date.parse('2026-12-30T04:10:00+09:00')
const MIN = 60_000
let store: Map<string, string>
let sqlite: ReturnType<typeof fakeD1>['sqlite']
let env: LiveEnv
let aiRun: ReturnType<typeof vi.fn<(model: string, input: object) => Promise<unknown>>>
let ip = 0

type Row = Record<string, unknown>
const iso = (ms: number) => new Date(ms).toISOString()
const stateOf = () => JSON.parse(store.get(FAILOVER_KEY) ?? 'null') as Row & { episode: Row | null; last: Row | null; runs: Row[]; handledRelay: string[]; handledCommands: string[]; checkedAt: string }
const relaySaved = () => cleanRelayList(JSON.parse(store.get(RELAY_KEY) ?? '[]'))
const commands = (): Row[] => JSON.parse(store.get(COMMANDS) ?? '[]')
const touch = (id: string, msAgo: number | null) => sqlite.exec(`INSERT OR REPLACE INTO agents (id, hash, seen) VALUES ('${id}', 'h', ${msAgo === null ? 'NULL' : `'${iso(NOW - msAgo)}'`})`)
const toggle = (on: boolean) => sqlite.exec(`INSERT OR REPLACE INTO items (key, value, rev) VALUES ('acting:now', '${JSON.stringify({ on })}', 1)`)
const pin = (ai: string) => sqlite.exec(`INSERT OR REPLACE INTO acting_override (id, ai, at) VALUES ('now', '${ai}', '${iso(NOW)}')`)
const queue = (...list: object[]) => store.set(COMMANDS, JSON.stringify(list))
const seedRelay = (list: object[]) => store.set(RELAY_KEY, JSON.stringify(list))
const order = (id: string, text: string) => ({ id, at: iso(NOW - MIN), action: 'instruct', status: 'queued', text })
const msg = (id: string, from: string, to: string, more: object = {}) => ({ id, from, to, topic: `주제 ${id}`, body: `본문 ${id}`, needsReply: false, status: 'unread', createdAt: iso(NOW - 10 * MIN), ...more })
const seedState = () =>
  store.set(
    STATE,
    JSON.stringify({
      updatedAt: iso(NOW - 3_600_000),
      mode: 'lead',
      active: [{ id: 'ironfront', name: 'IRONFRONT', division: 'dev', status: 'active', progress: 45 }],
      done: [],
      deadlines: [{ id: 'cell', name: 'Cell-Scientist 사전제안서', deadline: '2027-01-07T18:00' }],
      tokens: '',
    }),
  )
const hhmm = (at: string) => new Date(Date.parse(at) + 9 * 3_600_000).toISOString().slice(11, 16)

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: NOW })
  store = new Map()
  const d1 = fakeD1()
  sqlite = d1.sqlite
  await run(d1.db) // 표만 만든다.
  aiRun = vi.fn<(model: string, input: object) => Promise<unknown>>(async () => ({ response: '[참고] 요약 결과입니다.' }))
  vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 201 })))
  const kv: NonNullable<KV> = {
    get: async (k) => store.get(k) ?? null,
    put: async (k, v) => void store.set(k, v),
  }
  env = { CEO_TOKEN: TOKEN, HQ_DB: d1.db, HQ_KV: kv, AI: { run: aiRun as never } }
  ip++
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const handover = async () => {
  const res = await hq({
    request: new Request('https://hq.example/api/handover', { headers: { Authorization: `Bearer ${TOKEN}`, 'CF-Connecting-IP': `203.0.113.${ip++}` } }),
    env,
  })
  return { status: res.status, data: (await res.json()) as Row }
}

describe('무인 폴백 게이트 — 피클이 살아 있으면 가만히 있는다', () => {
  it('신호가 25분 안이면 아무것도 하지 않고 AI도 부르지 않는다(확인 시각만 남긴다)', async () => {
    touch('pickle', 1 * MIN)
    touch('claude', 30 * MIN)
    seedRelay([msg('m1', 'pickle', 'claude')])
    queue(order('c1', '일정 요약해 줘'))
    seedState()
    const out = await runFailover(env, NOW)
    expect(out).toEqual({ ran: false, reason: 'pickle_alive', judged: 0 })
    expect(aiRun).not.toHaveBeenCalled()
    expect(relaySaved().map((m) => m.id)).toEqual(['m1'])
    expect(commands()[0].autonomy).toBeUndefined()
    const saved = stateOf()
    expect(saved.episode).toBeNull()
    expect(saved.last).toBeNull()
    expect(saved.checkedAt).toBe(iso(NOW))
    // 30분 안의 다음 점검은 확인 시각을 다시 쓰지 않는다.
    vi.setSystemTime(NOW + 5 * MIN)
    expect(await runFailover(env, NOW + 5 * MIN)).toEqual({ ran: false, reason: 'pickle_alive', judged: 0 })
    expect((JSON.parse(store.get(FAILOVER_KEY)!) as Row).checkedAt).toBe(iso(NOW))
  })

  it('권한대행이 꺼져 있으면(스위치 OFF 또는 수동 고정) 무인 폴백도 멈춘다', async () => {
    touch('pickle', 30 * MIN)
    toggle(false)
    expect(await runFailover(env, NOW)).toEqual({ ran: false, reason: 'delegation_off', judged: 0 })
    expect(await runFailover(env, NOW, { force: true })).toEqual({ ran: false, reason: 'delegation_off', judged: 0 })
    expect(store.has(FAILOVER_KEY)).toBe(false)
    expect(aiRun).not.toHaveBeenCalled()
    // 스위치는 켜져 있지만 대표가 총괄을 수동 고정했으면 자동 교대가 아니므로 멈춘다.
    sqlite.exec("DELETE FROM items WHERE key = 'acting:now'")
    pin('claude')
    expect(await runFailover(env, NOW)).toEqual({ ran: false, reason: 'delegation_off', judged: 0 })
    expect(aiRun).not.toHaveBeenCalled()
  })
})

describe('피클 부재 — 실제로 0원 AI로 일하고 KV · /api/relay에 남긴다', () => {
  it('인수인계 경보 → 미읽음 쪽지 요약·분류 → 대기 지시 초안 → 마감 경보를 한 바퀴에 처리한다', async () => {
    touch('pickle', 30 * MIN) // 30분째 신호 없음 (기준 25분)
    touch('claude', 2 * MIN) // 듀엣이 2분 전 다녀감 → 지금 총괄
    seedRelay([
      msg('m1', 'pickle', 'claude'),
      msg('m2', 'pickle', 'claude'),
      msg('m3', 'claude', 'claude'),
      msg('m4', 'pickle', 'claude'),
      msg('x1', 'pickle', 'pickle'), // 다른 AI 앞 쪽지 → 다루지 않는다
      msg('f1', RELAY_SYSTEM_ID, 'claude'), // 무인 폴백이 이미 남긴 쪽지 → 다시 요약하지 않는다
      msg('r1', 'pickle', 'claude', { status: 'read' }), // 이미 읽은 쪽지
    ])
    queue(order('c1', '공개 소식 정리 초안 써 줘'))
    seedState()

    const out = await runFailover(env, NOW)
    expect(out.ran).toBe(true)
    expect(out.judged).toBe(1)
    expect(out.run).toMatchObject({ trigger: 'auto', ok: true, by: 'workers-ai', acting: 'claude', processed: { relay: 3, commands: 1, radar: 1, alert: 1 } })
    expect(out.run?.error).toBeUndefined()
    expect(aiRun).toHaveBeenCalledTimes(5) // 쪽지 3 + 지시 1 + 마감 1

    // ① /api/relay: 경보 쪽지 + 처리 결과 쪽지가 무인 폴백 이름으로 남았다.
    const list = relaySaved()
    expect(list).toHaveLength(9) // 원래 7 + 경보 1 + 결과 1
    const alert = list[7]
    expect(alert).toMatchObject({ from: RELAY_SYSTEM_ID, to: 'claude', status: 'unread' })
    expect(alert.topic).toContain('피클 신호 끊김')
    expect(alert.body).toContain('30분째 없음')
    expect(alert.body).toContain('지금 총괄 클로드 듀엣')
    expect(alert.body).toContain('먼저 할 일:')
    expect(alert.body).toContain('인수인계')
    expect(alert.body).not.toContain(TOKEN)
    const summary = list[8]
    expect(summary).toMatchObject({ from: RELAY_SYSTEM_ID, to: 'claude', status: 'unread' })
    expect(summary.topic).toContain('쪽지 3건')
    expect(summary.topic).toContain('지시 1건')
    expect(summary.topic).toContain('마감 경보')
    expect(summary.body).toContain('요약 결과입니다.')
    expect(summary.body).toContain('(m1)')
    expect(summary.body).toContain('마감·대기 경보')

    // ② 대기 지시: 자율 판단 초안이 지시 메모에 남았다(외부 부작용 없음).
    const [c1] = commands() as (Row & { autonomy?: Row; note?: string })[]
    expect(c1.autonomy).toMatchObject({ source: 'auto', provider: 'workers-ai' })
    expect(c1.status).toBe('queued')
    expect(c1.note).toContain('[자율판단]')

    // ③ KV 상태: 처리한 쪽지·지시 id와 마지막 실행.
    const saved = stateOf()
    expect(saved.episode).toMatchObject({ startedAt: iso(NOW), alertedAt: iso(NOW), radarAt: iso(NOW) })
    expect(saved.episode?.forced).toBeUndefined()
    expect(saved.last).toMatchObject({ ok: true, processed: { relay: 3, commands: 1, radar: 1, alert: 1 } })
    expect(saved.handledRelay).toEqual(['m1', 'm2', 'm3'])
    expect(saved.handledCommands).toEqual(['c1'])
  })

  it('다음 바퀴: 남은 쪽지 1건만 요약하고, 끝난 일은 다시 하지 않으며, 할 일이 없으면 idle로 끝난다', async () => {
    touch('pickle', 30 * MIN)
    touch('claude', 2 * MIN)
    seedRelay([msg('m1', 'pickle', 'claude'), msg('m2', 'pickle', 'claude'), msg('m3', 'pickle', 'claude'), msg('m4', 'pickle', 'claude')])
    queue(order('c1', '공개 소식 정리 초안 써 줘'))
    seedState()
    await runFailover(env, NOW)
    expect(stateOf().handledRelay).toEqual(['m1', 'm2', 'm3'])

    vi.setSystemTime(NOW + 5 * MIN)
    aiRun.mockClear()
    const out2 = await runFailover(env, NOW + 5 * MIN)
    expect(out2.run).toMatchObject({ trigger: 'auto', ok: true, processed: { relay: 1, commands: 0, radar: 0, alert: 0 } })
    expect(aiRun).toHaveBeenCalledTimes(1) // 남은 m4 한 건만
    const saved2 = stateOf()
    expect(saved2.handledRelay).toEqual(['m1', 'm2', 'm3', 'm4'])
    expect(saved2.episode?.alertedAt).toBe(iso(NOW)) // 경보는 부재 구간마다 한 번뿐
    expect(relaySaved().filter((m) => m.from === RELAY_SYSTEM_ID)).toHaveLength(3) // 경보 1 + 결과 2

    vi.setSystemTime(NOW + 10 * MIN)
    aiRun.mockClear()
    const out3 = await runFailover(env, NOW + 10 * MIN)
    expect(out3.ran).toBe(false)
    expect(out3.reason).toBe('idle')
    expect(aiRun).not.toHaveBeenCalled()
    expect(relaySaved().filter((m) => m.from === RELAY_SYSTEM_ID)).toHaveLength(3)
    expect(stateOf().checkedAt).toBe(iso(NOW + 5 * MIN)) // 바뀐 것도 없고 30분이 안 지나 KV를 다시 쓰지 않는다
  })

  it('0원 AI가 모두 실패하면 처리 완료로 찍지 않는다: 쪽지를 처리함으로 옮기지 않고 ok:false · ai_failed로 남긴다', async () => {
    touch('pickle', 30 * MIN)
    touch('claude', 2 * MIN)
    seedRelay([msg('m1', 'pickle', 'claude')])
    const bare: LiveEnv = { ...env, AI: undefined }
    const out = await runFailover(bare, NOW)
    expect(out.run).toMatchObject({ ok: false, error: 'ai_failed', processed: { relay: 0, commands: 0, radar: 0, alert: 1 } })
    expect(stateOf().handledRelay).toEqual([])
    expect(stateOf().last).toMatchObject({ ok: false, error: 'ai_failed' })
    // 결과 쪽지(요약)는 쓰지 않았고, 인수인계 경보만 남았다.
    const mine = relaySaved().filter((m) => m.from === RELAY_SYSTEM_ID)
    expect(mine).toHaveLength(1)
    expect(mine[0].topic).toContain('인수인계')

    // AI가 돌아오면 다음 바퀴에 그 쪽지를 실제로 처리하고 성공으로 남긴다.
    vi.setSystemTime(NOW + 5 * MIN)
    const out2 = await runFailover(env, NOW + 5 * MIN)
    expect(out2.run).toMatchObject({ ok: true, processed: { relay: 1, commands: 0, radar: 0, alert: 0 } })
    expect(stateOf().handledRelay).toEqual(['m1'])
    expect(relaySaved().filter((m) => m.from === RELAY_SYSTEM_ID)).toHaveLength(2)
  })

  it('마감 경보는 부재 구간에 한 번, 이어지면 6시간마다 다시 요약한다', async () => {
    touch('pickle', 30 * MIN)
    touch('claude', 2 * MIN)
    seedState()
    const out1 = await runFailover(env, NOW)
    expect(out1.run).toMatchObject({ processed: { relay: 0, commands: 0, radar: 1, alert: 1 } })
    expect(aiRun).toHaveBeenCalledTimes(1)

    vi.setSystemTime(NOW + 60 * MIN)
    aiRun.mockClear()
    const out2 = await runFailover(env, NOW + 60 * MIN)
    expect(out2.ran).toBe(false)
    expect(out2.reason).toBe('idle')
    expect(aiRun).not.toHaveBeenCalled()

    vi.setSystemTime(NOW + FAILOVER_RADAR_EVERY_MS)
    aiRun.mockClear()
    const out3 = await runFailover(env, NOW + FAILOVER_RADAR_EVERY_MS)
    expect(out3.run).toMatchObject({ ok: true, processed: { relay: 0, commands: 0, radar: 1, alert: 0 } })
    expect(aiRun).toHaveBeenCalledTimes(1)
    expect(stateOf().episode?.radarAt).toBe(iso(NOW + FAILOVER_RADAR_EVERY_MS))
  })

  it('피클 침묵이 25분 전이라도 총괄이 이미 듀엣으로 넘어갔으면(15분 기준) 그때부터 깨어난다', async () => {
    touch('pickle', 20 * MIN) // 15분 기준으로는 끊김, 25분 기준으로는 아직
    touch('claude', 2 * MIN) // 듀엣이 살아 있어 지금 총괄이 듀엣으로 넘어간 상태
    seedRelay([msg('m1', 'pickle', 'claude')])
    const out = await runFailover(env, NOW)
    expect(out.ran).toBe(true)
    expect(out.run).toMatchObject({ trigger: 'auto', acting: 'claude', ok: true, processed: { relay: 1, commands: 0, radar: 0, alert: 1 } })
    const alert = relaySaved().find((m) => m.from === RELAY_SYSTEM_ID)
    expect(alert?.topic).toContain('피클 신호 끊김')
    expect(alert?.body).toContain('20분째')
  })

  it('현황(hq:state)이 없으면 마감 경보를 지어내지 않는다', async () => {
    touch('pickle', 30 * MIN)
    touch('claude', 2 * MIN)
    const out = await runFailover(env, NOW)
    expect(out.run).toMatchObject({ processed: { radar: 0, alert: 1 } })
    expect(aiRun).not.toHaveBeenCalled()
    expect(stateOf().episode?.radarAt).toBeNull()
  })
})

describe('강제 시험(force)과 피클 복귀', () => {
  it('피클이 살아 있어도 force:true면 실제 엔진을 한 번 돌리고 trigger:force-test로 정직하게 표시한다', async () => {
    touch('pickle', 1 * MIN)
    touch('claude', 2 * MIN)
    seedRelay([msg('m1', 'pickle', 'claude')])
    seedState()
    const out = await runFailover(env, NOW, { force: true })
    expect(out.run).toMatchObject({ trigger: 'force-test', ok: true, acting: 'pickle', processed: { relay: 1, radar: 1, alert: 1 } })
    const alert = relaySaved().find((m) => m.topic.includes('시험 실행'))
    expect(alert).toBeDefined()
    expect(alert?.body).toContain('강제 트리거')
    expect(alert?.body).toContain('실제 피클 신호 1분 전')
    expect(stateOf().episode?.forced).toBe(true)

    const view = failoverStatusOf(await readFailoverState(env.HQ_KV!))
    expect(view).toMatchObject({ engine: 'unattended-failover', thresholdMinutes: FAILOVER_AFTER_MS / 60_000, checkEveryMinutes: 5, active: false })
    expect(view.last).toMatchObject({ trigger: 'force-test', ok: true })
    expect(failoverLabel(view, hhmm)).toBe('무인엔진 시험 OK · 04:10')

    // 다음 자동 점검에서 피클이 살아 있으니 시험 구간을 닫는다.
    vi.setSystemTime(NOW + 5 * MIN)
    expect(await runFailover(env, NOW + 5 * MIN)).toEqual({ ran: false, reason: 'pickle_alive', judged: 0 })
    expect(stateOf().episode).toBeNull()
  })

  it('부재 구간 뒤 피클이 돌아오면 에피소드를 닫고, 상태는 대기가 아니라 마지막 OK를 그대로 보여 준다', async () => {
    touch('pickle', 30 * MIN)
    touch('claude', 2 * MIN)
    queue(order('c1', '일정 요약해 줘'))
    await runFailover(env, NOW)
    expect(failoverStatusOf(await readFailoverState(env.HQ_KV!)).active).toBe(true)

    vi.setSystemTime(NOW + 10 * MIN)
    touch('pickle', 0) // 피클 복귀
    expect(await runFailover(env, NOW + 10 * MIN)).toEqual({ ran: false, reason: 'pickle_alive', judged: 0 })
    const view = failoverStatusOf(await readFailoverState(env.HQ_KV!))
    expect(view.active).toBe(false)
    expect(view.episodeStartedAt).toBeNull()
    expect(view.last).toMatchObject({ ok: true, trigger: 'auto' })
    expect(failoverLabel(view, hhmm)).toBe('무인엔진 OK · 04:10')
  })
})

describe('상태 API · 알람 Worker /run-now', () => {
  it('GET /api/handover에 failover 상태(기준 25분 · 5분 점검 · 마지막 실행 · 처리 건수)가 실리고 비밀값은 없다', async () => {
    touch('pickle', 1 * MIN)
    const before = await handover()
    expect(before.status).toBe(200)
    expect(before.data.failover).toMatchObject({ engine: 'unattended-failover', thresholdMinutes: 25, checkEveryMinutes: 5, active: false, last: null, checkedAt: null })
    expect(JSON.stringify(before.data)).not.toContain(TOKEN)

    touch('pickle', 30 * MIN)
    touch('claude', 2 * MIN)
    queue(order('c1', '일정 요약해 줘'))
    await runFailover(env, NOW)
    vi.setSystemTime(NOW + 61_000) // 60초 캐시가 지난 뒤
    const after = await handover()
    expect(after.data.failover).toMatchObject({
      active: true,
      episodeStartedAt: iso(NOW),
      handoffAlertAt: iso(NOW),
      last: { ok: true, trigger: 'auto', by: 'workers-ai', acting: 'claude', processed: { relay: 0, commands: 1, radar: 0, alert: 1 } },
    })
    expect(JSON.stringify(after.data)).not.toContain(TOKEN)
  })

  it('/run-now는 대표 토큰만 받고, 맞으면 무인 폴백을 강제로 돌려 결과를 돌려주며 다음 알람을 다시 건다', async () => {
    let alarm: number | null = null
    const setAlarm = vi.fn(async (time: number) => void (alarm = time))
    const waker = new Waker({ storage: { getAlarm: async () => alarm, setAlarm } }, env)
    const post = (headers: Record<string, string> = {}) => waker.fetch(new Request('https://waker.example/run-now', { method: 'POST', headers }))

    expect((await post()).status).toBe(401)
    expect((await post({ Authorization: 'Bearer wrong-token' })).status).toBe(401)
    expect(aiRun).not.toHaveBeenCalled()
    expect(alarm).toBeNull()

    touch('pickle', 1 * MIN)
    touch('claude', 2 * MIN)
    seedRelay([msg('m1', 'pickle', 'claude')])
    const res = await post({ Authorization: `Bearer ${TOKEN}` })
    expect(res.status).toBe(200)
    const body = (await res.json()) as { ok: boolean; at: string; outcome: { ran: boolean; run?: { trigger: string; ok: boolean } } }
    expect(body.ok).toBe(true)
    expect(body.outcome.run).toMatchObject({ trigger: 'force-test', ok: true })
    expect(alarm).toBe(nextWake(NOW))
  })
})
