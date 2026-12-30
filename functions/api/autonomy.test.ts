// @vitest-environment node
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeD1 } from '../../src/test-d1'
import { WORK_RULES } from '../../src/agents'
import { toBase64Url } from '../../src/webpush'
import { COMMANDS, onRequest as hq } from './hq'
import { onRequest as mcp } from '../mcp'
import { onRequest as triage } from './autonomy/triage'
import { onRequest as logs } from './autonomy/logs'
import { AUTONOMY_LOGS, autoTriageArrival, readAutonomyLogs } from './autonomy/engine'
import { run, settle, type LiveEnv } from './live'

const TOKEN = 'test-only-value'
const AGENT_KEY = 'agent-key-only-for-test'
const NOW = Date.parse('2026-12-28T10:00:00+09:00')
let store: Map<string, string>
let sqlite: ReturnType<typeof fakeD1>['sqlite']
let env: LiveEnv
let fetchMock: ReturnType<typeof vi.fn>
let aiRun: ReturnType<typeof vi.fn<(model: string, input: object) => Promise<unknown>>>
let ip = 0
let vapidEnv: Partial<LiveEnv> = {}
let sub: { endpoint: string; keys: { p256dh: string; auth: string } }

// BY 알림 경로를 실제로 타게 할 유효한 VAPID 키와 구독(테스트용으로 그 자리에서 만든다).
beforeAll(async () => {
  const sig = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])) as CryptoKeyPair
  const pub = new Uint8Array(await crypto.subtle.exportKey('raw', sig.publicKey))
  const priv = await crypto.subtle.exportKey('jwk', sig.privateKey)
  const ecdh = (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair
  const p256dh = new Uint8Array(await crypto.subtle.exportKey('raw', ecdh.publicKey))
  vapidEnv = { VAPID_PUBLIC_KEY: toBase64Url(pub), VAPID_PRIVATE_KEY: String(priv.d), VAPID_SUBJECT: 'https://hq.example' }
  sub = { endpoint: 'https://fcm.googleapis.com/fcm/send/autonomy-test', keys: { p256dh: toBase64Url(p256dh), auth: toBase64Url(crypto.getRandomValues(new Uint8Array(16))) } }
})
/** 이 테스트만 BY 알림을 보낼 수 있게 VAPID 키와 구독 1대를 둔다. */
function enablePush() {
  store.set('hq:push:subs', JSON.stringify([{ ...sub, addedAt: '2026-12-28T00:00:00.000Z', updatedAt: '2026-12-28T00:00:00.000Z' }]))
  env = { ...env, ...vapidEnv }
}

const sha256hex = async (text: string) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))].map((b) => b.toString(16).padStart(2, '0')).join('')
const order = (id: string, text: string, more: object = {}) => ({ id, at: '2026-12-28T00:00:00.000Z', action: 'instruct', status: 'queued', projectId: '', name: '', division: 'dev', tool: '', text, ...more })
const queue = (...list: object[]) => store.set(COMMANDS, JSON.stringify(list))
const saved = (): Record<string, unknown>[] => JSON.parse(store.get(COMMANDS) ?? '[]')
const logsSaved = (): Record<string, unknown>[] => JSON.parse(store.get(AUTONOMY_LOGS) ?? '[]')
const seen = (id: string, msAgo: number | null) => sqlite.exec(`INSERT OR REPLACE INTO agents (id, hash, seen) VALUES ('${id}', 'h', ${msAgo === null ? 'NULL' : `'${new Date(NOW - msAgo).toISOString()}'`})`)
const pin = (ai: string | null) => sqlite.exec(ai ? `INSERT OR REPLACE INTO acting_override (id, ai, at) VALUES ('now', '${ai}', '2026-12-28T00:00:00.000Z')` : 'DELETE FROM acting_override')
const setToggle = (on: boolean) => sqlite.exec(`INSERT OR REPLACE INTO items (key, value, rev) VALUES ('acting:now', '${JSON.stringify({ on })}', 1)`)

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: NOW })
  store = new Map()
  const d1 = fakeD1()
  sqlite = d1.sqlite
  await run(d1.db) // 표만 만든다(?1 없는 스키마).
  aiRun = vi.fn<(model: string, input: object) => Promise<unknown>>(async () => ({ response: 'AI 규칙 초안입니다.' }))
  fetchMock = vi.fn(async () => new Response(null, { status: 201 }))
  vi.stubGlobal('fetch', fetchMock)
  env = { CEO_TOKEN: TOKEN, HQ_DB: d1.db, HQ_KV: { get: async (k) => store.get(k) ?? null, put: async (k, v) => void store.set(k, v) } }
  ip++
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

async function call(path: 'triage' | 'logs' | string, body: object | null = null, token: string | null = TOKEN, method?: string, query = '') {
  const m = method ?? (body ? 'POST' : 'GET')
  const response = await (path === 'triage' ? triage : logs)({
    request: new Request(`https://hq.example/api/autonomy/${path}${query}`, {
      method: m,
      headers: { 'CF-Connecting-IP': `203.0.113.${ip++ % 250}`, ...(token !== null && { Authorization: `Bearer ${token}` }) },
      ...(body && m === 'POST' ? { body: JSON.stringify(body) } : {}),
    }),
    env,
  })
  const text = await response.text()
  return { status: response.status, text, data: text.startsWith('{') ? JSON.parse(text) : null }
}

describe('POST /api/autonomy/triage의 문', () => {
  it('토큰이 없거나 틀리면 401, GET은 405, 잘못된 source·dryRun은 400이다', async () => {
    for (const token of [null, '', 'wrong']) expect((await call('triage', { text: '요약' }, token)).status).toBe(401)
    expect((await call('triage', null, TOKEN, 'GET')).status).toBe(405)
    expect((await call('triage', { text: '요약', source: 'nope' })).status).toBe(400)
    expect((await call('triage', { text: '요약', dryRun: 'yes' })).status).toBe(400)
    expect((await call('triage', { dryRun: true })).status).toBe(400)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('CEO Bearer뿐 아니라 AI 연결 키로도 부를 수 있고, 누가 했는지(actor)를 기록한다', async () => {
    sqlite.exec(`INSERT INTO agents (id, hash, seen) VALUES ('claude', '${await sha256hex(AGENT_KEY)}', '2026-12-28T00:00:00.000Z')`)
    const got = await call('triage', { text: '안양 오늘 날씨 요약해 줘', source: 'manual' }, AGENT_KEY)
    expect(got.status).toBe(200)
    expect(got.data).toMatchObject({ ok: true, tier: 'green' })
    expect(logsSaved()[0]).toMatchObject({ actor: 'claude', source: 'manual', commandPreview: '안양 오늘 날씨 요약해 줘' })
  })

  it('토큰이 맞아도 권한대행 OFF(auto=false 수동 고정)면 skipped·delegation_off로 아무것도 하지 않는다', async () => {
    pin('muse')
    queue(order('a', '카드 결제해 줘'))
    const before = store.get(COMMANDS)
    const got = await call('triage', { commandId: 'a' })
    expect(got.status).toBe(200)
    expect(got.data).toEqual({ configured: true, ok: true, skipped: true, reason: 'delegation_off', delegated: false, dryRun: false })
    expect(store.get(COMMANDS)).toBe(before)
    expect(store.get(AUTONOMY_LOGS)).toBeUndefined()
    expect(aiRun).not.toHaveBeenCalled()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('권한대행 스위치(acting:now.on)가 꺼져 있어도 자동 판단을 멈춘다', async () => {
    setToggle(false)
    queue(order('a', '요약해 줘'))
    expect((await call('triage', { commandId: 'a' })).data).toMatchObject({ skipped: true, reason: 'delegation_off' })
    setToggle(true)
    expect((await call('triage', { commandId: 'a' })).data).toMatchObject({ skipped: false, tier: 'green' })
  })

  it('없는 commandId는 404, 모르는 경로·메서드도 닫힌다', async () => {
    expect((await call('triage', { commandId: 'nope' })).status).toBe(404)
    const other = await triage({ request: new Request('https://hq.example/api/autonomy/other', { method: 'POST', headers: { Authorization: `Bearer ${TOKEN}` } }), env })
    expect(other.status).toBe(404)
  })
})

describe('dryRun 미리보기와 테스트 기록 분리', () => {
  it('dryRun은 권한대행 OFF여도 미리 볼 수 있고, 빨강·노랑·초록을 판정하며 아무것도 쓰지 않는다', async () => {
    pin('muse') // 권한대행 OFF
    queue(order('a', '카드 결제해 줘'), order('b', 'PR #10 머지해 줘'), order('c', '안양 오늘 날씨 요약해 줘'))
    const before = store.get(COMMANDS)
    env = { ...env, AI: { run: aiRun } }
    enablePush()
    const red = await call('triage', { text: '카드 결제해 줘', dryRun: true })
    const yellow = await call('triage', { text: 'PR #10 머지해 줘', dryRun: true })
    const green = await call('triage', { text: '안양 오늘 날씨 요약해 줘', dryRun: true })
    expect(red.data).toMatchObject({ dryRun: true, delegated: false, source: 'test', tier: 'red', label: '무조건 보류' })
    expect(yellow.data).toMatchObject({ tier: 'yellow', label: '준비 후 1탭 대기' })
    expect(green.data).toMatchObject({ tier: 'green', label: '자동 실행' })
    for (const d of [red.data, yellow.data, green.data]) {
      expect(d).toHaveProperty('reason')
      expect(d).toHaveProperty('allowedAction')
      expect(d).toHaveProperty('remainingRisk')
      expect(Array.isArray(d.matchedRules)).toBe(true)
    }
    expect(aiRun).toHaveBeenCalledTimes(2) // 빨강은 AI를 부르지 않는다(노랑·초록만 초안을 묻는다).
    expect(store.get(COMMANDS)).toBe(before)
    expect(store.get(AUTONOMY_LOGS)).toBeUndefined()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('source:test는 테스트 기록만 남기고 지시·보고·알림을 건드리지 않는다(기본 목록에서 숨김)', async () => {
    enablePush()
    queue(order('a', 'PR #10 머지해 줘'))
    const before = store.get(COMMANDS)
    const got = await call('triage', { commandId: 'a', source: 'test' })
    expect(got.data).toMatchObject({ skipped: false, tier: 'yellow', source: 'test' })
    expect(store.get(COMMANDS)).toBe(before)
    expect(fetchMock).not.toHaveBeenCalled()
    expect(logsSaved()).toHaveLength(1)
    expect(logsSaved()[0]).toMatchObject({ source: 'test', tier: 'yellow', commandId: 'a' })
    // 실제 목록은 비어 있고, includeTest=1이면 보인다.
    expect((await call('logs')).data.decisions).toEqual([])
    expect((await call('logs', null, TOKEN, 'GET', '?includeTest=1')).data.decisions).toHaveLength(1)
    // handover의 recentDecisions(실제만)·요약에도 테스트는 숨고 testCount에만 센다.
    const ho = await (await hq({ request: new Request('https://hq.example/api/handover', { headers: { 'CF-Connecting-IP': '203.0.113.250', Authorization: `Bearer ${TOKEN}` } }), env })).json()
    expect(ho.recentDecisions).toEqual([])
    expect(ho.unattendedSummary).toMatchObject({ total: 0, testCount: 1 })
  })
})

describe('실제 판단: 3색 모두 빠짐없이 기록·보고·알림한다', () => {
  it('초록·노랑·빨강 지시를 판단하면 완전한 감사 기록과 지시 메모·보고·푸시가 남고 원문은 그대로다', async () => {
    queue(order('g', '안양 오늘 날씨 요약해 줘'), order('y', 'PR #10 머지해 줘'), order('r', '카드 결제해 줘'))
    env = { ...env, AI: { run: aiRun } }
    enablePush()
    const g = await call('triage', { commandId: 'g' })
    const y = await call('triage', { commandId: 'y' })
    const r = await call('triage', { commandId: 'r' })
    expect(g.data).toMatchObject({ tier: 'green', applied: true, provider: 'workers-ai' })
    expect(y.data).toMatchObject({ tier: 'yellow', applied: true, provider: 'workers-ai' })
    expect(r.data).toMatchObject({ tier: 'red', applied: true, provider: 'rule', decision: '무조건 보류' })
    expect(aiRun).toHaveBeenCalledTimes(2) // 빨강은 AI를 부르지 않는다.

    const list = saved()
    const [gCmd, yCmd, rCmd] = ['g', 'y', 'r'].map((id) => list.find((c) => c.id === id)!)
    expect(gCmd.text).toBe('안양 오늘 날씨 요약해 줘')
    expect(yCmd.text).toBe('PR #10 머지해 줘')
    expect(rCmd.text).toBe('카드 결제해 줘')
    expect([gCmd.status, yCmd.status, rCmd.status]).toEqual(['queued', 'queued', 'blocked'])
    for (const cmd of [gCmd, yCmd, rCmd]) {
      expect(String(cmd.note)).toMatch(/^\[자율판단\] \[/)
      expect(cmd.autonomy).toMatchObject({ source: 'manual', remainingRisk: expect.any(String), actionTaken: expect.any(String), result: expect.any(String) })
      expect(JSON.stringify(cmd.autonomy)).not.toContain(TOKEN)
    }
    expect(String(rCmd.note)).toContain('무조건 보류')
    expect(String(rCmd.note)).toContain('남은 위험')
    expect(rCmd.autonomy).toMatchObject({ tier: 'red', why: expect.stringContaining('결제') })

    const all = logsSaved()
    expect(all).toHaveLength(3)
    for (const l of all) {
      for (const key of ['id', 'at', 'actor', 'commandId', 'commandPreview', 'tier', 'why', 'decision', 'actionTaken', 'result', 'recommendedNext', 'remainingRisk', 'provider', 'source']) expect(l[key], key).toBeTruthy()
      expect(l.actor).toBe('ceo')
    }
    expect(all.map((l) => l.tier)).toEqual(['green', 'yellow', 'red'])
    expect(fetchMock).toHaveBeenCalledTimes(3) // 실제 판단마다 BY 알림을 한 번씩 시도한다.
  })

  it('애매한 초록 요청은 의도를 유추해 inferredIntent와 메모에 남긴다(빨강에는 쓰지 않는다)', async () => {
    queue(order('a', '그거 좀 요약해 줘'), order('b', '그거 결제해 줘'))
    const a = await call('triage', { commandId: 'a' })
    const b = await call('triage', { commandId: 'b' })
    expect(a.data.tier).toBe('green')
    expect(a.data.inferredIntent).toContain('의도 유추:')
    expect(logsSaved()[0].inferredIntent).toContain('의도 유추:')
    expect(String(saved()[0].note)).toContain('의도 유추:')
    expect(b.data.tier).toBe('red')
    expect(b.data.inferredIntent).toBeUndefined()
    expect(logsSaved()[1].inferredIntent).toBeUndefined()
  })

  it('AI가 없거나 실패하면 규칙 초안(provider rule)으로 내려가고 판단은 그대로 된다', async () => {
    queue(order('a', 'PR #10 머지해 줘'))
    env = { ...env, AI: { run: vi.fn(async () => { throw new Error('한도 초과') }) } }
    const got = await call('triage', { commandId: 'a' })
    expect(got.data).toMatchObject({ tier: 'yellow', provider: 'rule', result: '준비 완료 (rule)' })
    expect(String(saved()[0].note)).toContain('결과 준비 완료 (rule)')
  })

  it('지정 없이 부르면 아직 판단하지 않은 대기 지시를 최대 5건 처리하고, 이미 판단한 건 다시 보지 않는다', async () => {
    queue(...Array.from({ length: 6 }, (_, i) => order(`q${i}`, '현황 요약')), order('done', '끝난 일', { status: 'done' }), order('already', '이미 함', { autonomy: { tier: 'green' } }))
    const first = await call('triage', {})
    expect(first.data).toMatchObject({ pending: 5, applied: 5, counts: { green: 5, yellow: 0, red: 0 } })
    expect(first.data.triaged).toHaveLength(5)
    const second = await call('triage', {})
    expect(second.data).toMatchObject({ pending: 1, applied: 1 })
    const third = await call('triage', {})
    expect(third.data).toMatchObject({ pending: 0, triaged: [] })
  })
})

describe('무인 진입(auto) 훅과 인수인계 노출', () => {
  it('권한대행 ON·피클 오프라인일 때만 새 지시를 한 건 분류하고, 피클이 살아 있거나 OFF면 건너뛴다', async () => {
    enablePush()
    const entry = order('a', '카드 결제해 줘')
    pin('muse')
    seen('pickle', 20 * 60_000)
    const off = await autoTriageArrival(env, env.HQ_KV!, entry, NOW)
    expect(off).toEqual({ skipped: true, reason: 'delegation_off' })
    pin(null)
    seen('pickle', 60_000) // 살아 있음
    const alive = await autoTriageArrival(env, env.HQ_KV!, entry, NOW)
    expect(alive).toEqual({ skipped: true, reason: 'pickle_alive' })
    seen('pickle', 20 * 60_000) // 15분 넘게 끊김
    queue(entry)
    const done = await autoTriageArrival(env, env.HQ_KV!, entry, NOW)
    expect(done.skipped).toBe(false)
    expect(done.log).toMatchObject({ actor: 'auto', source: 'auto', tier: 'red', commandId: 'a' })
    expect(saved()[0]).toMatchObject({ status: 'blocked' })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('POST /api/command는 피클이 끊긴 동안 새 지시를 응답 뒤로 무인 분류한다(waitUntil)', async () => {
    enablePush()
    seen('pickle', 20 * 60_000)
    const jobs: Promise<unknown>[] = []
    const response = await hq({
      request: new Request('https://hq.example/api/command', {
        method: 'POST',
        headers: { 'CF-Connecting-IP': '203.0.113.249', Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'instruct', text: 'PR #10 머지해 줘' }),
      }),
      env,
      waitUntil: (job) => jobs.push(job),
    })
    const data = await response.json()
    expect(data).toMatchObject({ configured: true, ok: true })
    expect(jobs).toHaveLength(1) // 응답을 막지 않고 waitUntil로 넘긴다.
    await Promise.all(jobs)
    expect(saved()[0]).toMatchObject({ status: 'queued', autonomy: { tier: 'yellow', source: 'auto' } })
    expect(String(saved()[0].note)).toContain('[자율판단]')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('GET /api/handover는 3색 정책·의도 원칙·최근 실제 판단·무인 요약을 싣고, 비밀값을 담지 않는다', async () => {
    queue(order('r', '카드 결제해 줘'), order('g', '이번 주 마감 확인해 줘'))
    await call('triage', { commandId: 'r' })
    await call('triage', { commandId: 'g' })
    await call('triage', { text: '테스트 문장 요약', source: 'test' })
    const response = await hq({ request: new Request('https://hq.example/api/handover', { headers: { 'CF-Connecting-IP': '203.0.113.248', Authorization: `Bearer ${TOKEN}` } }), env })
    const text = await response.text()
    expect(response.status).toBe(200)
    expect(text).not.toContain(TOKEN)
    const data = JSON.parse(text)
    expect(data.packet.kind).toBe('handover-packet')
    expect(data.autonomyPolicy.tiers.map((t: { id: string }) => t.id)).toEqual(['green', 'yellow', 'red'])
    expect(data.autonomyPolicy.gate).toContain('권한대행 ON')
    expect(data.intentPrinciples).toHaveLength(9)
    expect(data.recentDecisions).toHaveLength(2)
    expect(data.recentDecisions[0]).toMatchObject({ tier: 'green', actionTaken: expect.any(String), result: expect.any(String) })
    expect(data.recentDecisions.some((d: { source: string }) => d.source === 'test')).toBe(false)
    expect(data.unattendedSummary).toMatchObject({ total: 2, green: 1, yellow: 0, red: 1, testCount: 1 })
  })

  it('MCP hq_get_handover도 같은 자율 판단 정책·최근 판단·요약을 돌려준다', async () => {
    queue(order('r', '카드 결제해 줘'))
    await call('triage', { commandId: 'r' })
    const body = { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'hq_get_handover', arguments: {} } }
    const response = await mcp({
      request: new Request('https://hq.example/mcp', { method: 'POST', headers: { 'CF-Connecting-IP': '203.0.113.247', Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
      env,
    })
    const data = await response.json()
    const payload = data.result.structuredContent
    expect(payload).toMatchObject({ kind: 'handover-packet' })
    expect(payload.autonomyPolicy.tiers).toHaveLength(3)
    expect(payload.intentPrinciples).toEqual(expect.arrayContaining([...WORK_RULES]))
    expect(payload.recentDecisions).toHaveLength(1)
    expect(payload.recentDecisions[0]).toMatchObject({ tier: 'red', actionTaken: '보류로 표시 · 자동 실행 없음', result: '대표 승인 대기' })
    expect(payload.unattendedSummary).toMatchObject({ red: 1, total: 1 })
  })

  it('판단 기록은 50건 링버퍼를 넘지 않는다', async () => {
    queue(...Array.from({ length: 55 }, (_, i) => order(`t${i}`, '테스트 문장 요약')))
    for (let i = 0; i < 55; i++) await call('triage', { text: '테스트 문장 요약', source: 'test' })
    const list = await readAutonomyLogs(env.HQ_KV)
    expect(list).toHaveLength(50)
    expect(list.at(-1)?.commandPreview).toBe('테스트 문장 요약')
  })
})

describe('총괄 전환: 핑퐁 방지 쿨다운·맥락·테스트 분리(실제 D1)', () => {
  const iso = (ms: number) => new Date(ms).toISOString()
  it('자동 복귀는 5분 안에 참고, 5분이 지나면 한 번만 기록하며, source:test 전환은 맥락과 함께 분리된다', async () => {
    const d1 = fakeD1()
    await run(d1.db)
    const at = (id: string, when: number) => d1.sqlite.exec(`INSERT OR REPLACE INTO agents (id, hash, seen) VALUES ('${id}', 'h', '${iso(when)}')`)
    const t0 = NOW
    at('pickle', t0)
    at('claude', t0 + 15 * 60_000)
    const first = await settle(d1.db, t0)
    expect(first).toMatchObject({ acting: 'pickle', auto: true, transitions: [] })

    // 16분: 피클 신호 끊김 → 듀엣 승격(timeout), 맥락 한 줄
    const takeover = await settle(d1.db, t0 + 16 * 60_000)
    expect(takeover.acting).toBe('claude')
    expect(takeover.transitions).toHaveLength(1)
    expect(takeover.transitions[0]).toMatchObject({ from: 'pickle', to: 'claude', reason: 'timeout', source: 'real' })
    expect(takeover.transitions[0].detail).toContain('피클 신호 15분 경과')
    expect(takeover.transitions[0].detail).toContain('인계 업무')

    // 피클이 돌아와도 5분 쿨다운 안이면 되돌리지 않는다(핑퐁 방지)
    at('pickle', t0 + 16.5 * 60_000)
    const suppressed = await settle(d1.db, t0 + 17 * 60_000)
    expect(suppressed.acting).toBe('claude')
    expect(suppressed.transitions).toHaveLength(1)

    // 5분이 지나면 한 번만 되찾는다
    const back = await settle(d1.db, t0 + 21.5 * 60_000)
    expect(back.acting).toBe('pickle')
    expect(back.transitions).toHaveLength(2)
    expect(back.transitions[0]).toMatchObject({ from: 'claude', to: 'pickle', reason: 'failback', source: 'real' })
    expect(back.transitions[0].detail).toContain('피클 신호 복귀')

    // 테스트(source:test) 고정·해제 전환은 즉시 반영되고 테스트 표시가 붙는다
    d1.sqlite.exec(`INSERT OR REPLACE INTO acting_override (id, ai, at) VALUES ('now', 'muse', '${iso(t0 + 22 * 60_000)}')`)
    const pinned = await settle(d1.db, t0 + 22 * 60_000, { force: true, source: 'test' })
    expect(pinned.acting).toBe('muse')
    expect(pinned.transitions[0]).toMatchObject({ from: 'pickle', to: 'muse', reason: 'manual_override', source: 'test' })
    expect(pinned.transitions[0].detail).toContain('CEO 수동 고정')
    d1.sqlite.exec('DELETE FROM acting_override')
    const unpinned = await settle(d1.db, t0 + 22.5 * 60_000, { force: true, source: 'test' })
    expect(unpinned.acting).toBe('pickle') // CEO의 고정 해제는 쿨다운을 건너뛴다.
    expect(unpinned.transitions[0]).toMatchObject({ from: 'muse', to: 'pickle', reason: 'failback', source: 'test' })
    expect(unpinned.transitions.filter((t) => t.source === 'real')).toHaveLength(2)
  })
})
