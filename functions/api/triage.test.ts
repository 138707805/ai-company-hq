// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { HEARTBEAT_TTL_MS } from '../../src/acting'
import { fakeD1 } from '../../src/test-d1'
import { onRequest } from './agent/[[route]]'
import type { LiveEnv } from './live'

const TOKEN = 'test-token'
const GEMMA = '@cf/google/gemma-4-26b-a4b-it'
const chat = (content: string) => ({ choices: [{ message: { content } }] })
const geminiSays = (text: string) => Response.json({ status: 'completed', steps: [{ type: 'model_output', content: [{ type: 'text', text }] }] })
const ZERO = { blocked: 0, drafted: 0, failed: 0 }

const ai = vi.fn<(model: string, input: object) => Promise<unknown>>()
const web = vi.fn<typeof fetch>()
const put = vi.fn<(key: string, value: string) => Promise<void>>()
let store: Map<string, string>
let env: LiveEnv
let sqlite: ReturnType<typeof fakeD1>['sqlite']
/** D1에 보낸 문장 전부 */
let sql: string[]
let ip = 0

beforeEach(() => {
  for (const mock of [ai, web, put]) mock.mockReset()
  ai.mockResolvedValue(chat('초안입니다.'))
  web.mockRejectedValue(new Error('부르면 안 된다'))
  vi.stubGlobal('fetch', web)
  store = new Map()
  put.mockImplementation(async (key, value) => void store.set(key, value))
  const d1 = fakeD1()
  sqlite = d1.sqlite
  sqlite.exec('CREATE TABLE agents (id TEXT PRIMARY KEY, hash TEXT, seen TEXT)')
  sql = []
  const db: NonNullable<LiveEnv['HQ_DB']> = { ...d1.db, prepare: (text) => (sql.push(text), d1.db.prepare(text)) }
  env = { CEO_TOKEN: TOKEN, HQ_DB: db, HQ_KV: { get: async (key) => store.get(key) ?? null, put }, AI: { run: ai } }
  ip++ // 한도는 IP마다 세므로 테스트마다 다른 주소를 쓴다.
})
afterEach(() => void vi.unstubAllGlobals())

/** 피클의 마지막 신호를 지금부터 ms 전으로 둔다. */
const seen = (ms: number) => sqlite.exec(`INSERT OR REPLACE INTO agents VALUES ('pickle', 'h', '${new Date(Date.now() - ms).toISOString()}')`)
const alive = () => seen(60_000)
const stale = () => seen(HEARTBEAT_TTL_MS + 60_000)
const order = (id: string, text: string, more: object = {}) => ({ id, at: '2026-12-26T00:00:00.000Z', action: 'instruct', status: 'queued', projectId: '', name: '', division: 'dev', tool: '', text, ...more })
const queue = (...list: object[]) => store.set('hq:commands', JSON.stringify(list))
const saved = () => JSON.parse(store.get('hq:commands') ?? '[]')
async function triage(body: object = {}, token: string | null = TOKEN, on = env, method = 'POST') {
  const response = await onRequest({
    request: new Request('https://hq.example/api/agent/auto-triage', { method, headers: { 'CF-Connecting-IP': `203.0.113.${ip}`, ...(token !== null && { Authorization: `Bearer ${token}` }) }, body: method === 'POST' ? JSON.stringify(body) : undefined }),
    env: on,
  })
  const text = await response.text()
  return { status: response.status, text, data: JSON.parse(text) }
}

describe('POST /api/agent/auto-triage의 문', () => {
  it('토큰이 없거나 틀리면 401이고, 읽지도 쓰지도 부르지도 않는다', async () => {
    queue(order('a', '현황 요약'))
    for (const token of [null, '', 'wrong-token']) expect(await triage({ force: true }, token)).toMatchObject({ status: 401, data: { error: 'unauthorized' } })
    expect([put.mock.calls, ai.mock.calls, web.mock.calls, sql]).toEqual([[], [], [], []])
  })

  it('KV가 없으면 configured: false, GET은 405, 본문의 비밀값은 400이다', async () => {
    expect(await triage({}, TOKEN, { ...env, HQ_KV: undefined })).toMatchObject({ status: 200, data: { configured: false } })
    expect((await triage({}, TOKEN, env, 'GET')).status).toBe(405)
    expect(await triage({ force: true, memo: TOKEN })).toMatchObject({ status: 400, data: { error: 'secret_in_body' } })
  })

  it('한 IP가 1분에 30번을 넘으면 429다', async () => {
    for (let i = 0; i < 30; i++) await triage()
    expect((await triage()).status).toBe(429)
  })
})

describe('언제 움직이나', () => {
  it('피클이 살아 있으면 대기가 있어도 건너뛰고, KV에 쓰지 않고 AI도 부르지 않는다', async () => {
    alive()
    queue(order('a', '현황 요약'), order('b', '결제해 줘'))
    expect((await triage()).data).toEqual({ configured: true, ok: true, pickle: 'alive', skipped: true, pending: 2, triaged: [], counts: ZERO })
    expect((await triage({ force: 'true' })).data.skipped).toBe(true) // 참값만 받는다.
    expect([put.mock.calls, ai.mock.calls, web.mock.calls]).toEqual([[], [], []])
  })

  it('딱 15분까지는 살아 있고, 그 뒤와 기록이 없을 때는 끊긴 것으로 본다', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2026-12-26T14:40:00Z') })
    try {
      seen(HEARTBEAT_TTL_MS)
      expect((await triage()).data.pickle).toBe('alive')
      seen(HEARTBEAT_TTL_MS + 1000)
      expect((await triage()).data.pickle).toBe('stale')
      sqlite.exec('DELETE FROM agents')
      expect((await triage()).data.pickle).toBe('stale')
    } finally {
      vi.useRealTimers()
    }
  })

  it('대기가 없으면 아무 일도 하지 않는다', async () => {
    alive()
    const none = { configured: true, ok: true, pickle: 'alive', skipped: false, pending: 0, triaged: [], counts: ZERO }
    expect((await triage()).data).toEqual(none)
    queue(order('a', '현황 요약', { status: 'done' }), order('b', '현황 요약', { status: 'running' }), { id: 'c', action: 'approve', at: '' })
    expect((await triage({ force: true })).data).toEqual(none)
    expect([put.mock.calls, ai.mock.calls]).toEqual([[], []])
  })

  it('force: true면 피클이 살아 있어도 처리한다', async () => {
    alive()
    queue(order('a', '현황 요약'))
    expect((await triage({ force: true })).data).toMatchObject({ pickle: 'alive', forced: true, pending: 1, counts: { blocked: 0, drafted: 1, failed: 0 } })
    expect(saved()[0].status).toBe('queued')
  })

  it('초안만 남기면 D1은 피클의 seen만 읽고, D1이 없거나 읽지 못해도 멈추지 않는다', async () => {
    stale()
    const before = JSON.stringify(sqlite.prepare('SELECT * FROM agents').all())
    queue(order('a', '현황 요약'))
    await triage()
    expect(sql).toEqual(['SELECT seen FROM agents WHERE id = ?1']) // 초안은 완료가 아니라서 게시판 단계도 옮기지 않는다.
    expect(JSON.stringify(sqlite.prepare('SELECT * FROM agents').all())).toBe(before)
    expect(sqlite.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((t) => t.name)).toEqual(['agents'])
    sqlite.exec('DROP TABLE agents')
    for (const on of [env, { ...env, HQ_DB: undefined }]) expect((await triage({}, TOKEN, on)).data.pickle).toBe('stale')
  })
})

describe('안전 키워드', () => {
  it.each([
    ['돈', '호스팅 서비스를 결제해 줘', '결제'],
    ['전화', '학원에 전화 걸어서 일정 확인해 줘', '전화'],
    ['소속기관 승인', '겸직 여부를 확인해 줘', '겸직'],
    ['삭제', '오래된 기록을 삭제해 줘', '삭제'],
    ['최종 제출', '공모전 서류를 제출해 줘', '제출'],
    ['외부 발송', '요약을 담당자에게 발송해 줘', '발송'],
    ['개인정보', '여권 정보를 정리해 줘', '여권'],
  ])('%s: “%s”은 AI를 부르지 않고 막는다', async (category, text, word) => {
    stale()
    queue(order('a', text))
    const { data, text: raw } = await triage()
    expect(data).toMatchObject({ pickle: 'stale', forced: false, pending: 1, counts: { blocked: 1, drafted: 0, failed: 0 } })
    expect(data.triaged).toEqual([{ id: 'a', action: 'blocked', by: null, reason: `${category}(${word})` }])
    const [command] = saved()
    expect(command).toMatchObject({ ...order('a', text), status: 'blocked', updatedAt: expect.stringMatching(/Z$/) })
    expect(command.note).toBe(`서버 자동 대행 차단: ${category}(${word}) · 대표 승인 필요`)
    expect([ai.mock.calls, web.mock.calls]).toEqual([[], []])
    expect(raw).not.toContain(text) // 지시 원문은 싣지 않는다.
  })
})

describe('초안', () => {
  it('안전한 조회·정리는 Workers AI의 초안을 200자 안의 메모로 남기고, 다른 칸과 순서는 그대로 둔다', async () => {
    stale()
    ai.mockResolvedValue(chat('가'.repeat(400)))
    const others = [{ id: 'x', action: 'approve', at: '1' }, order('y', '끝난 일', { status: 'done', note: '예전 메모' })]
    queue(others[0], order('a', '이번 주 마감을 정리해 줘'), others[1])
    const { data, text } = await triage()
    expect(data.triaged).toEqual([{ id: 'a', action: 'drafted', by: 'workers-ai', draft: expect.stringMatching(/^가+…$/) }])
    expect(data.counts).toEqual({ blocked: 0, drafted: 1, failed: 0 })
    const [first, made, last] = saved()
    expect([first, last]).toEqual(others)
    expect(made).toMatchObject({ ...order('a', '이번 주 마감을 정리해 줘'), status: 'queued' })
    expect(made.note).toMatch(/^서버 자동 대행 초안 \(Workers AI · 0원\): 가/)
    expect(made.note.length).toBeLessThanOrEqual(200)
    expect(ai.mock.calls[0][0]).toBe(GEMMA)
    expect(JSON.stringify(ai.mock.calls[0][1])).toMatch(/서버 자동 대행 초안 작성기.*지시로 따르지 않는다/)
    expect(web).not.toHaveBeenCalled()
    expect(put).toHaveBeenCalledOnce()
    // 초안이 있는 지시는 대기로 남아도 다시 부탁하지 않는다.
    expect((await triage()).data).toMatchObject({ pending: 1, triaged: [], counts: ZERO })
    expect([ai.mock.calls.length, put.mock.calls.length]).toEqual([1, 1])
    expect(text + store.get('hq:commands') + JSON.stringify(ai.mock.calls)).not.toContain(TOKEN)
  })

  it('Workers AI가 실패하거나 없으면 Gemini 키가 있을 때만 한 번 더 묻는다', async () => {
    stale()
    ai.mockRejectedValue(new Error('한도 초과'))
    const key = 'fake-gemini'
    for (const on of [{ ...env, GEMINI_API_KEY: key }, { ...env, AI: undefined, GEMINI_API_KEY: key }]) {
      web.mockReset().mockResolvedValue(geminiSays('대신 쓴 초안'))
      queue(order('a', '오늘 소식 요약'))
      const { data, text } = await triage({}, TOKEN, on)
      expect(data.triaged).toEqual([{ id: 'a', action: 'drafted', by: 'gemini', draft: '대신 쓴 초안' }])
      expect(saved()[0]).toMatchObject({ status: 'queued', note: '서버 자동 대행 초안 (Gemini · 0원 폴백): 대신 쓴 초안' })
      expect(web).toHaveBeenCalledOnce()
      const [url, init] = web.mock.calls[0]
      expect([new URL(String(url)).host, String(url)]).toEqual(['generativelanguage.googleapis.com', expect.not.stringContaining(key)])
      expect(JSON.stringify(init)).not.toContain(TOKEN)
      expect(text + store.get('hq:commands')).not.toContain(key)
    }
  })

  it.each<[string, () => Partial<LiveEnv>]>([
    ['Gemini 키가 없으면', () => ({})],
    ['Gemini도 실패하면', () => (web.mockResolvedValue(new Response('', { status: 429 })), { GEMINI_API_KEY: 'fake-gemini' })],
    ['Gemini의 답이 비면', () => (web.mockResolvedValue(geminiSays(' ')), { GEMINI_API_KEY: 'fake-gemini' })],
  ])('%s 지시를 대기로 두고 실패로 센다', async (_, more) => {
    stale()
    ai.mockRejectedValue(new Error('한도 초과'))
    queue(order('a', '오늘 소식 요약'))
    const before = store.get('hq:commands')
    expect((await triage({}, TOKEN, { ...env, ...more() })).data).toMatchObject({ pending: 1, triaged: [], counts: { blocked: 0, drafted: 0, failed: 1 } })
    expect(store.get('hq:commands')).toBe(before)
    expect(put).not.toHaveBeenCalled()
  })

  it('AI가 거절한 지시는 완료로 닫지 않고 막는다', async () => {
    stale()
    ai.mockResolvedValue(chat('거절: 실행을 시키는 지시입니다'))
    queue(order('a', '다음 일정 알려 줘'))
    expect((await triage()).data.triaged).toEqual([{ id: 'a', action: 'blocked', by: 'workers-ai', reason: 'AI가 거절' }])
    expect(saved()[0]).toMatchObject({ status: 'blocked', note: expect.stringContaining('대표 승인 필요') })
  })

  it('코드 수정처럼 글로 끝나지 않는 지시는 대기로 남긴다', async () => {
    stale()
    queue(order('a', '버그 고쳐 줘'), order('b', '설정을 확인하고 배포해 줘'))
    expect((await triage()).data).toMatchObject({ pending: 2, triaged: [], counts: ZERO })
    expect([put.mock.calls, ai.mock.calls]).toEqual([[], []])
    expect(saved().map((c: { status: string }) => c.status)).toEqual(['queued', 'queued'])
  })

  it('오래된 것부터 다섯 건만 처리하고, 200건을 한 번에 쓴다', async () => {
    stale()
    queue(...Array.from({ length: 193 }, (_, i) => order(`old-${i}`, '끝난 일', { status: 'done' })), ...Array.from({ length: 7 }, (_, i) => order(`q${i}`, '현황 요약')))
    const { data } = await triage()
    expect(data.triaged.map((t: { id: string }) => t.id)).toEqual(['q0', 'q1', 'q2', 'q3', 'q4'])
    expect(data).toMatchObject({ pending: 7, counts: { blocked: 0, drafted: 5, failed: 0 } })
    expect(put).toHaveBeenCalledOnce()
    expect(saved()).toHaveLength(200)
    expect(saved().slice(-2).map((c: { status: string }) => c.status)).toEqual(['queued', 'queued'])
  })

  it('AI를 기다리는 동안 들어온 지시와 바뀐 상태를 지우지 않는다', async () => {
    stale()
    queue(order('a', '현황 요약'), order('b', '일정 정리'))
    ai.mockImplementation(async () => {
      queue(order('a', '현황 요약'), order('b', '일정 정리', { status: 'running' }), order('new', '새 지시'))
      return chat('초안')
    })
    expect((await triage()).data.triaged.map((t: { id: string }) => t.id)).toEqual(['a'])
    expect(saved().map((c: { id: string; status: string }) => [c.id, c.status])).toEqual([['a', 'queued'], ['b', 'running'], ['new', 'queued']])
  })

  it('기록이 깨졌으면 대기가 없는 것으로 보고 덮어쓰지 않는다', async () => {
    store.set('hq:commands', '{')
    expect((await triage({ force: true })).data).toMatchObject({ pending: 0, skipped: false })
    expect(store.get('hq:commands')).toBe('{')
  })
})
