// @vitest-environment node
// v2.26.5 안정화 수리 — GET /api/handover AI 연결 코드 인증 · briefing/github 패킷 · KV 폴링 캐시 절감.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeD1 } from '../../src/test-d1'
import { PACKET_KEY } from '../../src/handoverPacket'
import { onRequest as hq, COMMANDS, STATE, type Env } from './hq'
import { onRequest as live, run, type LiveEnv } from './live'
import { AUTONOMY_LOGS } from './autonomy/engine'

const ORIGIN = 'https://hq.example'
const TOKEN = 'test-only-value'
const MUSE_CODE = 'muse-agent-code-only-for-test'
const NOW = Date.parse('2026-12-29T09:30:00+09:00')
let store: Map<string, string>
let gets: string[]
let env: LiveEnv
let sqlite: ReturnType<typeof fakeD1>['sqlite']
let ip = 0

const sha256hex = async (text: string) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))].map((b) => b.toString(16).padStart(2, '0')).join('')

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: NOW })
  vi.stubGlobal('fetch', async () => new Response(null, { status: 200 }))
  store = new Map()
  gets = []
  const d1 = fakeD1()
  sqlite = d1.sqlite
  await run(d1.db) // 표를 만든다.
  const kv: NonNullable<Env['HQ_KV']> = {
    get: async (key) => {
      gets.push(key)
      return store.get(key) ?? null
    },
    put: async (key, value) => void store.set(key, value),
  }
  env = { CEO_TOKEN: TOKEN, HQ_DB: d1.db, HQ_KV: kv }
  ip++
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const call = (path: string, headers: Record<string, string> = {}, method = 'GET', body?: object) =>
  hq({
    request: new Request(`${ORIGIN}/api/${path}`, { method, headers: { 'CF-Connecting-IP': `192.0.2.${ip}`, ...headers }, ...(body && { body: JSON.stringify(body) }) }),
    env,
  })
const touch = (id: string, seen: string | null, hash = 'h') => sqlite.exec(`INSERT OR REPLACE INTO agents (id, hash, seen) VALUES ('${id}', '${hash}', ${seen === null ? 'NULL' : `'${seen}'`})`)
const ago = (min: number) => new Date(NOW - min * 60_000).toISOString()

describe('v2.26.5 GET /api/handover는 AI 연결 코드(피클·듀엣·뮤즈)도 받는다', () => {
  it('뮤즈 연결 코드로 200과 최신 패킷을 받고, 다녀간 시각(seen)을 남기며, 비밀값은 담지 않는다', async () => {
    touch('muse', null, await sha256hex(MUSE_CODE))
    store.set(COMMANDS, JSON.stringify([{ id: 'ext:ai-company-hq-v2.26.5', at: '2026-12-29T00:25:00.000Z', action: 'instruct', status: 'running', text: '[범용 비서실 v2.26.5] 안정화 수리' }]))
    const res = await call('handover', { Authorization: `Bearer ${MUSE_CODE}` })
    expect(res.status).toBe(200)
    const text = await res.text()
    expect(text).not.toContain(MUSE_CODE)
    expect(text).not.toContain(TOKEN)
    const data = JSON.parse(text)
    expect(data.configured).toBe(true)
    expect(data.packet.kind).toBe('handover-packet')
    expect(data.packet.inProgress.map((c: { id: string }) => c.id)).toEqual(['ext:ai-company-hq-v2.26.5'])
    expect(data.packet.acting).toMatchObject({ ai: 'muse', name: '뮤즈' }) // 15분 안에 다녀간 신호가 있으니 지금 총괄 후보
    expect(sqlite.prepare("SELECT seen FROM agents WHERE id = 'muse'").all()[0]).toMatchObject({ seen: new Date(NOW).toISOString() }) // /api/agent/*처럼 하트비트로 센다
  })

  it('CEO 토큰·로그인 쿠키는 그대로 되고, 모르는 코드·토큰 없음은 401이다', async () => {
    touch('muse', null, await sha256hex(MUSE_CODE))
    expect((await call('handover')).status).toBe(401)
    expect((await call('handover', { Authorization: 'Bearer not-a-real-code' })).status).toBe(401)
    expect((await call('handover', { Authorization: `Bearer ${TOKEN}` })).status).toBe(200)
    // AI 코드가 아닌 서열 밖(어사이드) 코드는 받지 않는다. 표에 없으면 401.
    expect((await call('handover', { Authorization: 'Bearer aside-code' })).status).toBe(401)
    expect(sqlite.prepare("SELECT seen FROM agents WHERE id = 'muse'").all()[0]?.seen).toBeNull() // 틀린 코드는 시각을 바꾸지 않는다.
  })
})

describe('v2.26.5 인수인계 패킷 — briefing·github·handoff·note를 한눈에', () => {
  function seed() {
    store.set(
      COMMANDS,
      JSON.stringify([
        { id: 'ext:ironfront-v0.12.0', at: '2026-12-28T16:40:00.000Z', action: 'instruct', status: 'done', division: 'dev', text: '[IRONFRONT v0.12.0] 자폭 드론', note: '[개발부] PR #15 머지 c0f5d8d', updatedAt: '2026-12-28T16:45:00.000Z' },
        { id: 'ext:ai-company-hq-v2.26.4', at: '2026-12-28T14:20:00.000Z', action: 'instruct', status: 'done', division: 'dev', text: '범용 비서실 v2.26.4', note: '[개발부] PR #53 396f822', updatedAt: '2026-12-28T14:15:00.000Z' },
        { id: 'ext:ai-company-hq-v2.26.5', at: '2026-12-29T00:25:00.000Z', action: 'instruct', status: 'running', division: 'dev', text: '[범용 비서실 v2.26.5] 안정화 수리' },
        { id: 'mic', at: '2026-12-27T08:42:00.000Z', action: 'instruct', status: 'blocked', text: '마이크 권한부터 켜라', note: '[개발부] 폰 설정에서 직접 허용' },
      ]),
    )
    store.set(STATE, JSON.stringify({ mode: 'lead' }))
    store.set(PACKET_KEY, JSON.stringify({ note: '총괄 비서실 공유 메모' }))
    sqlite.exec(`INSERT OR REPLACE INTO items (key, value, rev) VALUES ('handoff:now', '${JSON.stringify({ ai: 'pickle', at: ago(2), text: '하던 일: v2.26.5 수리\n남은 일: 배포 검증' })}', 1)`)
    sqlite.exec(`INSERT OR REPLACE INTO events (id, at, repo, kind, title, state, url) VALUES ('e1', '${ago(5)}', 'ai-company-hq', 'merge', '#53 범용 비서실 v2.26.4', 'merged', 'https://github.com/138707805/ai-company-hq/pull/53')`)
    sqlite.exec(`INSERT OR REPLACE INTO events (id, at, repo, kind, title, state, url) VALUES ('e2', '${ago(10)}', 'ironfront-fps', 'merge', '#15 IRONFRONT v0.12.0', 'merged', 'https://github.com/138707805/ironfront-fps/pull/15')`)
  }

  it('최근 완료·진행 중·보류·주의 사항·최근 GitHub 머지를 briefing 한 곳에 정리하고 개인 현황은 담지 않는다', async () => {
    seed()
    touch('pickle', ago(1))
    store.set(STATE, JSON.stringify({ mode: 'lead', personal: { secret: '개인 비밀' } }))
    const res = await call('handover', { Authorization: `Bearer ${TOKEN}` })
    expect(res.status).toBe(200)
    const text = await res.text()
    expect(text).not.toContain('개인 비밀')
    const { packet } = JSON.parse(text)
    expect(packet.handoff).toMatchObject({ ai: 'pickle', text: expect.stringContaining('v2.26.5') })
    expect(packet.note).toBe('총괄 비서실 공유 메모')
    expect(packet.github.map((e: { title: string }) => e.title)).toEqual(['#53 범용 비서실 v2.26.4', '#15 IRONFRONT v0.12.0'])
    expect(packet.briefing.acting).toBe('피클 (자동)')
    expect(packet.briefing.done[0]).toContain('[IRONFRONT v0.12.0]')
    expect(packet.briefing.done[0]).toContain('PR #15 머지')
    expect(packet.briefing.inProgress).toEqual([expect.stringContaining('v2.26.5')])
    expect(packet.briefing.blocked[0]).toContain('마이크')
    expect(packet.briefing.watch[0]).toContain('보류 1건')
    expect(packet.briefing.watch.join(' ')).toMatch(/0원 모드.*전화.*삭제/)
    expect(packet.briefing.github[0]).toContain('머지')
    expect(packet.briefing.text).toContain('지금 총괄 피클 (자동)')
    expect(packet.briefing.text).toContain('진행 중 1건')
  })

  it('acting은 settle()와 같은 규칙으로, 아무도 신호가 없으면 마지막 전환의 도착지(prev)가 그대로 맡는다', async () => {
    seed()
    // 셋 다 15분이 지났고, 마지막 전환의 도착지가 듀엣(claude)이면 예전처럼 피클로 돌아가지도, 뮤즈로 내려가지도 않는다.
    touch('pickle', ago(40))
    touch('claude', ago(16))
    touch('muse', ago(20))
    sqlite.exec(`INSERT INTO acting_transitions (prev, next, at, reason, source, detail) VALUES ('pickle', 'claude', '${ago(16)}', 'timeout', 'real', '피클 신호 15분 경과')`)
    const { packet } = await (await call('handover', { Authorization: `Bearer ${TOKEN}` })).json()
    expect(packet.acting).toMatchObject({ ai: 'claude', name: '클로드 듀엣', auto: true })
  })
})

describe('v2.26.5 KV 폴링 캐시 — 매 폴링마다 새로 읽지 않는다', () => {
  const liveCall = (): Promise<Response> =>
    live({ request: new Request(`${ORIGIN}/api/live`, { method: 'POST', headers: { 'CF-Connecting-IP': `198.51.100.${++ip}`, Authorization: `Bearer ${TOKEN}` }, body: JSON.stringify({ since: 0, changes: [] }) }), env })

  it('POST /api/live 30초 폴링: 첫 호출만 STATE·자율 판단 기록을 읽고, 60초 안의 다음 호출은 캐시를 쓴다', async () => {
    gets = []
    expect((await liveCall()).status).toBe(200)
    expect(gets.sort()).toEqual(['hq:autonomy:logs', 'hq:state'])
    gets = []
    vi.setSystemTime(NOW + 30_000)
    expect((await liveCall()).status).toBe(200)
    expect(gets).toEqual([]) // 30초 뒤 폴링: KV 읽기 0 (예전에는 매번 2번)
    gets = []
    vi.setSystemTime(NOW + 61_000)
    expect((await liveCall()).status).toBe(200)
    expect(gets.sort()).toEqual(['hq:autonomy:logs', 'hq:state']) // 60초가 지나면 한 번만 새로 읽는다.
  })

  it('GET /api/handover: 명령 목록과 미읽음 쪽지(hq:relay)만 새로 읽고 STATE·저장소 현황·공유 메모·판단 기록·무인 폴백 상태는 60초 캐시를 쓴다', async () => {
    store.set(STATE, JSON.stringify({ mode: 'lead' }))
    store.set(PACKET_KEY, JSON.stringify({ note: '메모' }))
    store.set(AUTONOMY_LOGS, JSON.stringify([]))
    gets = []
    expect((await call('handover', { Authorization: `Bearer ${TOKEN}` })).status).toBe(200)
    expect(gets.sort()).toEqual(['hq:autonomy:logs', 'hq:commands', 'hq:failover', 'hq:handover', 'hq:relay', 'hq:repos:cache', 'hq:state'])
    gets = []
    vi.setSystemTime(NOW + 20_000)
    expect((await call('handover', { Authorization: `Bearer ${TOKEN}` })).status).toBe(200)
    expect(gets.sort()).toEqual(['hq:commands', 'hq:relay']) // 두 번째 호출은 명령 목록과 미읽음 쪽지만 (예전에는 4번)
  })
})
