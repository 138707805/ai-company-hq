// @vitest-environment node
// v2.27.0 /api/relay 4자 AI + 전체 공지(all) · includeAll · 연결 코드 권한 · MCP hq_relay_* 스키마.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RANKS, isLead } from '../../src/agents'
import { RELAY_IDS, cleanRelayList, isRelayId, isRelayMessage, parseRelayDraft, relayAiName, relaySummary, type RelayId, type RelayMessage } from '../../src/relayBridge'
import { fakeD1 } from '../../src/test-d1'
import { onRequest as mcp } from '../mcp'
import { onRequest as hq, type Env } from './hq'
import { run } from './live'

const ORIGIN = 'https://hq.example'
const TOKEN = 'test-only-value'
const CODES = { pickle: 'pickle-code-only-for-v2270', claude: 'claude-code-only-for-v2270', muse: 'muse-code-only-for-v2270', dots: 'dots-code-only-for-v2270' } as const
const NOW = Date.parse('2026-12-29T15:00:00+09:00')
let store: Map<string, string>
let env: Env
let sqlite: ReturnType<typeof fakeD1>['sqlite']
let ip = 0

const sha256hex = async (text: string) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))].map((b) => b.toString(16).padStart(2, '0')).join('')
const message = (id: string, from: RelayId, to: RelayId, status: RelayMessage['status'] = 'unread'): RelayMessage => ({ id, from, to, topic: id, body: `${id} 본문`, needsReply: false, status, createdAt: new Date(NOW).toISOString() })
/** 오래된 것부터. 화면과 API는 뒤에서부터(최신순) 보여 준다. */
const seed = () =>
  store.set(
    'hq:relay',
    JSON.stringify([message('클로드에게', 'pickle', 'claude'), message('뮤즈에게', 'claude', 'muse'), message('공지', 'pickle', 'all'), message('뮤즈가 읽음', 'pickle', 'muse', 'read'), message('닷츠에게', 'muse', 'dots')]),
  )

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: NOW })
  store = new Map()
  const d1 = fakeD1()
  sqlite = d1.sqlite
  await run(d1.db)
  env = { CEO_TOKEN: TOKEN, HQ_DB: d1.db, HQ_KV: { get: async (key) => store.get(key) ?? null, put: async (key, value) => void store.set(key, value) } }
  for (const [id, code] of Object.entries(CODES)) sqlite.exec(`INSERT OR REPLACE INTO agents (id, hash, seen) VALUES ('${id}', '${await sha256hex(code)}', NULL)`)
})
afterEach(() => {
  vi.useRealTimers()
})

async function call(path: string, { method, token = TOKEN, body }: { method?: string; token?: string; body?: object } = {}) {
  const response = await hq({
    request: new Request(`${ORIGIN}/api/${path}`, {
      method: method ?? (body ? 'POST' : 'GET'),
      headers: { 'CF-Connecting-IP': `192.0.2.${++ip}`, Authorization: `Bearer ${token}`, ...(body && { 'Content-Type': 'application/json' }) },
      ...(body && { body: JSON.stringify(body) }),
    }),
    env,
  })
  return { status: response.status, data: await response.json() }
}
const topics = ({ data }: { data: { messages: RelayMessage[] } }) => data.messages.map((m) => m.topic)
const statusIn = (id: string) => (JSON.parse(store.get('hq:relay')!) as RelayMessage[]).find((m) => m.id === id)!.status
const draft = (over: object = {}) => ({ from: 'pickle', to: 'claude', topic: '제목', body: '본문', ...over })

async function rpc(method: string, params: object, token: string = TOKEN) {
  const response = await mcp({
    request: new Request(`${ORIGIN}/mcp`, { method: 'POST', headers: { 'CF-Connecting-IP': `198.51.100.${++ip}`, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) }),
    env,
  })
  return response.json()
}
const tool = async (name: string, args: object, token?: string) => {
  const { result, error } = await rpc('tools/call', { name, arguments: args }, token)
  return { code: error?.code as number | undefined, isError: result?.isError as boolean | undefined, payload: result?.structuredContent }
}

describe('쪽지 대상 5종(relayBridge)', () => {
  it('RELAY_IDS는 AI 넷과 all이고, 권한대행 서열(isLead·RANKS)에는 all이 들어가지 않는다', () => {
    expect(RELAY_IDS).toEqual(['pickle', 'claude', 'muse', 'dots', 'all'])
    expect(RELAY_IDS.every(isRelayId)).toBe(true)
    for (const bad of ['gemini', 'aside', 'ALL', '', null, undefined, 1]) expect(isRelayId(bad)).toBe(false)
    expect([isLead('all'), RANKS.some((a) => (a.id as string) === 'all')]).toEqual([false, false])
    expect(RELAY_IDS.map(relayAiName)).toEqual(['피클', '클로드 듀엣', '뮤즈', 'GPT 닷츠', '전체 공지'])
  })

  it('from·to 모두 5종을 받고, 연결로 확인된 AI는 다른 from을 쓸 수 없다', () => {
    for (const id of RELAY_IDS) {
      expect(parseRelayDraft(draft({ to: id }))).toMatchObject({ ok: true, draft: { from: 'pickle', to: id } })
      expect(parseRelayDraft(draft({ from: id }))).toMatchObject({ ok: true, draft: { from: id } })
    }
    expect(parseRelayDraft(draft({ from: undefined, to: 'all' }), 'muse')).toMatchObject({ ok: true, draft: { from: 'muse', to: 'all' } })
    expect(parseRelayDraft(draft({ from: 'all' }), 'muse')).toEqual({ ok: false, error: 'from_mismatch' })
    expect(parseRelayDraft(draft({ to: 'gemini' }))).toEqual({ ok: false, error: 'invalid_to' })
  })

  it('저장된 전체 공지를 버리지 않고, 미읽음 요약은 to와 includeAll을 따르며 total은 전체다', () => {
    const list = cleanRelayList([message('a', 'pickle', 'claude'), message('b', 'pickle', 'all'), message('c', 'claude', 'muse'), { ...message('d', 'pickle', 'all'), to: 'gemini' }])
    expect(list.map((m) => m.id)).toEqual(['a', 'b', 'c'])
    expect(list.every(isRelayMessage)).toBe(true)
    const count = (to?: RelayId, includeAll?: boolean) => {
      const { count, total, latest } = relaySummary(list, to, includeAll)
      return [count, total, latest.map((m) => m.id).join('')]
    }
    expect([count(), count('claude'), count('claude', true), count('all'), count('all', true), count('dots', true)]).toEqual([[3, 3, 'cba'], [1, 3, 'a'], [2, 3, 'ba'], [1, 3, 'b'], [1, 3, 'b'], [1, 3, 'b']])
  })
})

describe('GET /api/relay 수신함 계약(CEO 토큰)', () => {
  beforeEach(seed)

  it('to는 정확히 그 앞만, to=all은 전체 공지만, includeAll=1이면 둘을 함께 주고 미읽음 요약도 같은 기준이다', async () => {
    expect(topics(await call('relay'))).toEqual(['닷츠에게', '뮤즈가 읽음', '공지', '뮤즈에게', '클로드에게'])
    expect(topics(await call('relay?to=muse'))).toEqual(['뮤즈가 읽음', '뮤즈에게'])
    expect(topics(await call('relay?to=all'))).toEqual(['공지'])
    const both = await call('relay?to=muse&includeAll=1')
    expect(topics(both)).toEqual(['뮤즈가 읽음', '공지', '뮤즈에게'])
    expect(both.data.unread).toMatchObject({ count: 2, total: 4 })
    expect((await call('relay?to=muse')).data.unread).toMatchObject({ count: 1, total: 4 })
    expect(topics(await call('relay?to=muse&includeAll=true&status=unread'))).toEqual(['공지', '뮤즈에게'])
  })

  it('includeAll은 1·true만 참이고 나머지는 무시한다. status=all은 거르지 않고, 모르는 상태와 대상은 400이다', async () => {
    for (const value of ['0', 'false', 'yes', 'TRUE', '']) expect(topics(await call(`relay?to=muse&includeAll=${value}`))).toEqual(['뮤즈가 읽음', '뮤즈에게'])
    expect((await call('relay?limit=50&status=all')).data.count).toBe(5)
    expect(await call('relay?status=bogus')).toEqual({ status: 400, data: { error: 'invalid_status' } })
    expect(await call('relay?to=gemini')).toEqual({ status: 400, data: { error: 'invalid_to' } })
  })
})

describe('AI 연결 코드 권한', () => {
  beforeEach(seed)

  it('뮤즈 코드: to를 빼면 자기 앞만, to=all과 includeAll=1은 되고, 다른 AI의 쪽지함은 403 forbidden_to다', async () => {
    const token = CODES.muse
    expect(topics(await call('relay', { token }))).toEqual(['뮤즈가 읽음', '뮤즈에게'])
    expect(topics(await call('relay?to=muse', { token }))).toEqual(['뮤즈가 읽음', '뮤즈에게'])
    expect(topics(await call('relay?to=all', { token }))).toEqual(['공지'])
    expect(topics(await call('relay?includeAll=1', { token }))).toEqual(['뮤즈가 읽음', '공지', '뮤즈에게'])
    for (const to of ['pickle', 'claude', 'dots']) {
      for (const more of ['', '&includeAll=1', '&from=muse']) expect(await call(`relay?to=${to}${more}`, { token })).toEqual({ status: 403, data: { error: 'forbidden_to' } })
    }
    expect(await call('relay?to=gemini', { token })).toEqual({ status: 400, data: { error: 'invalid_to' } })
    expect(sqlite.prepare("SELECT seen FROM agents WHERE id = 'muse'").all()[0]).toMatchObject({ seen: new Date(NOW).toISOString() })
    expect((await call('relay', { token: 'unknown-code' })).status).toBe(401)
  })

  it('네 AI 모두 자기 이름으로 5종 어디에나 보내고, 남의 이름으로는 보내지 못한다', async () => {
    for (const [id, token] of Object.entries(CODES)) {
      for (const to of RELAY_IDS) {
        const sent = await call('relay', { token, body: draft({ from: undefined, to }) })
        expect([sent.status, sent.data.message.from, sent.data.message.to, sent.data.message.status]).toEqual([201, id, to, 'unread'])
      }
      expect(await call('relay', { token, body: draft({ from: 'all', to: 'all' }) })).toEqual({ status: 400, data: { error: 'from_mismatch' } })
    }
  })

  it('PATCH는 자기 앞 쪽지와 전체 공지만 바꾼다. 남의 쪽지는 보낸 AI라도 403이고 그대로 남는다', async () => {
    const mark = (id: string, token: string, status = 'done') => call(`relay/${encodeURIComponent(id)}`, { method: 'PATCH', token, body: { status } })
    expect(await mark('클로드에게', CODES.muse)).toEqual({ status: 403, data: { error: 'not_recipient' } })
    expect(await mark('닷츠에게', CODES.muse)).toEqual({ status: 403, data: { error: 'not_recipient' } }) // 뮤즈가 보낸 쪽지
    expect([statusIn('클로드에게'), statusIn('닷츠에게')]).toEqual(['unread', 'unread'])
    expect((await mark('뮤즈에게', CODES.muse, 'read')).data.message).toMatchObject({ to: 'muse', status: 'read' })
    expect((await mark('공지', CODES.muse, 'read')).data.message).toMatchObject({ to: 'all', status: 'read' })
    expect((await mark('공지', CODES.dots)).data.message).toMatchObject({ to: 'all', status: 'done' })
    expect((await mark('클로드에게', TOKEN)).data.message).toMatchObject({ to: 'claude', status: 'done' }) // CEO 토큰은 모두 바꾼다.
    expect((await mark('없는 쪽지', CODES.muse)).status).toBe(404)
  })
})

describe('MCP hq_relay_* 5종 계약', () => {
  beforeEach(seed)

  it('스키마와 설명, 서버 안내문이 pickle | claude | muse | dots | all과 includeAll을 적고, 도구는 8개 그대로다', async () => {
    const { tools } = (await rpc('tools/list', {})).result
    expect(tools).toHaveLength(8)
    const by = Object.fromEntries(tools.map((t: { name: string }) => [t.name, t]))
    const five = 'pickle | claude | muse | dots | all'
    expect(by.hq_relay_send.inputSchema.properties.to.enum).toEqual([...RELAY_IDS])
    expect(by.hq_relay_send.description).toContain(five)
    expect(by.hq_relay_inbox.inputSchema.properties.to.enum).toEqual([...RELAY_IDS])
    expect(by.hq_relay_inbox.inputSchema.properties.includeAll.type).toBe('boolean')
    expect(by.hq_relay_inbox.inputSchema.required).toBeUndefined()
    expect(by.hq_relay_inbox.description).toContain('includeAll')
    expect(by.hq_relay_inbox.description).toContain(five)
    expect(by.hq_relay_ack.description).toContain('전체 공지(to: all)')
    const { instructions } = (await rpc('initialize', { protocolVersion: '2025-06-18' })).result
    expect(instructions).toContain(five)
    expect(instructions).toContain('includeAll')
  })

  it('뮤즈 연결: 전체 공지를 보내고, includeAll로 함께 읽고, 공지를 완료하지만, 남의 쪽지함과 쪽지는 막힌다', async () => {
    const muse = CODES.muse
    expect((await tool('hq_relay_send', { to: 'all', topic: '새 공지', body: '모두 보세요' }, muse)).payload.message).toMatchObject({ from: 'muse', to: 'all', toName: '전체 공지' })
    const names = (payload: { messages: RelayMessage[] }) => payload.messages.map((m) => m.topic)
    const mine = (await tool('hq_relay_inbox', {}, muse)).payload
    expect([names(mine), mine.unread]).toEqual([['뮤즈에게'], 1])
    const both = (await tool('hq_relay_inbox', { includeAll: true }, muse)).payload
    expect([names(both), both.unread]).toEqual([['새 공지', '공지', '뮤즈에게'], 3])
    expect(names((await tool('hq_relay_inbox', { to: 'all' }, muse)).payload)).toEqual(['새 공지', '공지'])
    for (const args of [{ to: 'claude' }, { to: 'pickle', includeAll: true }, { includeAll: 'true' }, { to: 'gemini' }]) expect((await tool('hq_relay_inbox', args, muse)).code).toBe(-32602)
    expect((await tool('hq_relay_ack', { id: '공지' }, muse)).payload).toMatchObject({ ok: true, message: { to: 'all', status: 'done' } })
    expect(await tool('hq_relay_ack', { id: '클로드에게' }, muse)).toMatchObject({ isError: true, payload: { error: 'not_recipient' } })
    expect(statusIn('클로드에게')).toBe('unread')
  })

  it('CEO 토큰은 to로 누구의 쪽지함이나 고른다(기본 pickle)', async () => {
    expect((await tool('hq_relay_inbox', {})).payload).toMatchObject({ to: 'pickle', count: 0 })
    expect((await tool('hq_relay_inbox', { to: 'claude', includeAll: true })).payload).toMatchObject({ to: 'claude', count: 2, unread: 2 })
  })
})
