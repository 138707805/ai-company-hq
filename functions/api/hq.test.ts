// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { onRequest as route } from './[[route]]'
import { onRequest, type Env } from './hq'

const ORIGIN = 'https://hq.example'
const SECRET = 'test-only-value'
let store: Map<string, string>
let env: Env
let ip = 0

beforeEach(() => {
  store = new Map()
  env = { CEO_TOKEN: SECRET, HQ_KV: { get: async (key) => store.get(key) ?? null, put: async (key, value) => void store.set(key, value) } }
  ip++ // 한도는 IP마다 세므로 테스트마다 다른 주소를 쓴다.
})

const call = (path: string, init: RequestInit = {}, on = env) =>
  onRequest({ request: new Request(`${ORIGIN}/api/${path}`, { ...init, headers: { 'CF-Connecting-IP': `192.0.2.${ip}`, ...init.headers } }), env: on })
const post = (body: unknown, headers: Record<string, string> = {}, on = env) =>
  call('command', { method: 'POST', headers: { Authorization: `Bearer ${SECRET}`, ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) }, on)
const commands = () => JSON.parse(store.get('hq:commands') ?? '[]')
const approve = { action: 'approve', projectId: 'ironfront', name: 'IRONFRONT', division: 'dev', from: 'review', to: 'active' }

describe('POST /api/command', () => {
  it('KV가 없으면 토큰과 상관없이 configured: false를 200으로 돌려준다', async () => {
    const response = await post(approve, { Authorization: '' }, { CEO_TOKEN: SECRET })
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ configured: false })
  })

  it.each([
    ['없는 토큰', { Authorization: '' }, SECRET],
    ['틀린 토큰', { Authorization: 'Bearer wrong' }, SECRET],
    ['앞부분만 맞는 토큰', { Authorization: `Bearer ${SECRET.slice(0, -1)}` }, SECRET],
    ['다른 방식', { Authorization: `Basic ${SECRET}` }, SECRET],
    ['서버에 토큰을 정하지 않음', { Authorization: `Bearer ${SECRET}` }, undefined],
    ['서버의 토큰이 빈 값', { Authorization: 'Bearer ' }, ''],
  ])('%s은 401이고 아무것도 저장하지 않는다', async (_, headers, CEO_TOKEN) => {
    const response = await post(approve, headers, { ...env, CEO_TOKEN })
    expect(response.status).toBe(401)
    expect(await response.json()).toEqual({ error: 'unauthorized' })
    expect(store.size).toBe(0)
  })

  it('승인을 허용한 항목만 골라 저장한다', async () => {
    const response = await post({ ...approve, evil: '<script>', text: '무시' })
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ configured: true, ok: true })
    expect(commands()).toEqual([{ id: expect.any(String), at: expect.stringMatching(/Z$/), ...approve }])
  })

  it('지시는 제어문자를 지우고 글자 그대로 저장한다', async () => {
    await post({ action: 'instruct', projectId: 'a', division: 'dev', tool: 't'.repeat(500), text: '<b>줄\u0000바꿈\n\u202e끝</b>' })
    const [saved] = commands()
    expect(saved.text).toBe('<b>줄 바꿈 끝</b>')
    expect(saved.tool).toHaveLength(200)
  })

  it('32KB를 넘으면 413, 2,000자를 넘으면 400이다', async () => {
    expect((await post(JSON.stringify({ action: 'instruct', text: 'a'.repeat(33 * 1024) }))).status).toBe(413)
    expect((await post(JSON.stringify({ action: 'instruct', text: '가'.repeat(11_000) }))).status).toBe(413) // 글자 수가 아니라 바이트로 센다.
    const long = await post({ action: 'instruct', text: '가'.repeat(2001) })
    expect([long.status, await long.json()]).toEqual([400, { error: 'text_too_long' }])
    expect((await post({ action: 'instruct', text: '가'.repeat(2000) })).status).toBe(200)
  })

  it.each([
    ['깨진 JSON', '{', 'invalid_json'],
    ['배열', '[]', 'invalid_json'],
    ['모르는 action', { action: 'delete' }, 'invalid_action'],
    ['상속된 이름', { action: 'constructor' }, 'invalid_action'],
    ['빈 지시', { action: 'instruct', text: ' \n ' }, 'missing_field'],
    ['대상 없는 승인', { action: 'approve' }, 'missing_field'],
    ['현황 없는 동기화', { action: 'sync' }, 'state_required'],
  ])('%s은 400이다', async (_, body, error) => {
    const response = await post(body)
    expect([response.status, await response.json()]).toEqual([400, { error }])
    expect(store.size).toBe(0)
  })

  it('최신 200건만 남긴다', async () => {
    store.set('hq:commands', JSON.stringify(Array.from({ length: 200 }, (_, i) => ({ id: String(i) }))))
    await post({ ...approve, action: 'hold' })
    expect(commands()).toHaveLength(200)
    expect(commands()[0].id).toBe('1')
    expect(commands().at(-1).action).toBe('hold')
  })

  it('저장된 기록이 깨졌으면 새로 시작한다', async () => {
    store.set('hq:commands', '{')
    expect((await post(approve)).status).toBe(200)
    expect(commands()).toHaveLength(1)
  })

  it('한 IP가 1분에 30번을 넘으면 429와 Retry-After를 주고, 다른 IP와 다음 1분은 받는다', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      const wrong = { Authorization: 'Bearer wrong' } // 토큰을 맞춰 보는 시도도 센다.
      for (let i = 0; i < 30; i++) expect((await post(approve, wrong)).status).toBe(401)
      const blocked = await post(approve)
      expect(blocked.status).toBe(429)
      expect(Number(blocked.headers.get('Retry-After'))).toBe(60)
      expect((await post(approve, { 'CF-Connecting-IP': '198.51.100.1' })).status).toBe(200)
      vi.advanceTimersByTime(60_000)
      expect((await post(approve)).status).toBe(200)
    } finally {
      vi.useRealTimers()
    }
  })

  it('KV가 실패하면 자세한 내용 없이 503이다', async () => {
    const put = async () => Promise.reject(new Error('KV put() limit exceeded for the day'))
    const response = await post(approve, {}, { ...env, HQ_KV: { ...env.HQ_KV!, put } })
    expect([response.status, await response.json()]).toEqual([503, { error: 'storage_failed' }])
  })
})

describe('GET /api/state', () => {
  it('KV가 없으면 configured: false, 동기화 전이면 null이다', async () => {
    expect(await (await call('state', {}, {})).json()).toEqual({ configured: false })
    expect(await (await call('state')).json()).toEqual({ configured: true, state: null })
  })

  it('동기화한 현황을 허용한 항목만 돌려준다', async () => {
    const project = { id: 'a', name: '이름', division: 'dev', status: 'active', progress: 45 }
    const sync = await post({ action: 'sync', state: { active: [{ ...project, memo: '비밀' }, 'x'], done: null, deadlines: [{ id: 'c', name: '공모전', deadline: '2027-01-07T18:00', idea: '전략' }], tokens: 'Claude 62%', extra: 1 } })
    const { updatedAt } = await sync.json()
    expect(commands()).toEqual([])
    expect(await (await call('state')).json()).toEqual({
      configured: true,
      state: { updatedAt, active: [project], done: [], deadlines: [{ id: 'c', name: '공모전', deadline: '2027-01-07T18:00' }], tokens: 'Claude 62%' },
    })
  })
})

describe('GET /api/osint', () => {
  const ids = ['cyber', 'world', 'industry', 'space']

  it.each([['KV 없음', false], ['캐시 없음', true]])('%s이면 안내와 네 묶음의 공개 피드, 샘플을 준다', async (_, configured) => {
    const fetched = vi.spyOn(globalThis, 'fetch')
    const body = await (await call('osint', {}, configured ? env : {})).json()
    expect(body).toMatchObject({ configured, osint: null, message: expect.stringContaining('Workers'), sample: { groups: expect.any(Object) } })
    expect(body.feeds.map((g: { id: string }) => g.id)).toEqual(ids)
    for (const g of body.feeds) for (const [, url] of g.feeds) expect(url).toMatch(/^https:\/\//)
    expect(fetched).not.toHaveBeenCalled()
  })

  it('캐시가 있으면 https 링크만 남겨 돌려준다', async () => {
    const item = { title: '새 권고', url: 'https://example.com/1', source: '출처', publishedAt: '2026-12-25T00:00:00Z', summary: '요약' }
    store.set('hq:osint', JSON.stringify({ updatedAt: '2026-12-25T00:00:00Z', groups: { cyber: [item, { ...item, url: 'javascript:alert(1)' }, null], other: [item] } }))
    const { osint } = await (await call('osint')).json()
    expect(osint.groups).toEqual({ cyber: [item], world: [], industry: [], space: [] })
  })
})

describe('공통 규칙', () => {
  it('다른 오리진은 403, 같은 오리진과 Origin이 없는 요청은 받는다', async () => {
    for (const Origin of ['https://evil.example', 'null', 'http://hq.example']) expect((await post(approve, { Origin })).status).toBe(403)
    expect((await call('state', { headers: { Origin: 'https://evil.example' } })).status).toBe(403)
    expect(store.size).toBe(0)
    expect((await post(approve, { Origin: ORIGIN })).status).toBe(200)
  })

  it('모르는 경로는 404, 다른 메서드는 405다', async () => {
    for (const path of ['', 'hq', 'command/x', 'toString']) expect((await call(path)).status, path).toBe(404)
    expect((await call('command')).status).toBe(405)
    const wrong = await call('state', { method: 'POST' })
    expect([wrong.status, wrong.headers.get('Allow')]).toEqual([405, 'GET'])
  })

  it('모든 응답은 JSON이고 형식 추측과 저장을 막으며, 비밀값과 전체 허용 CORS가 없다', async () => {
    const logs = (['log', 'error', 'warn'] as const).map((name) => vi.spyOn(console, name))
    const responses = [await post(approve), await post(approve, { Authorization: 'Bearer wrong' }), await post('{'), await call('state'), await call('osint'), await call('none'), await post(approve, { Origin: 'https://evil.example' })]
    for (const response of responses) {
      expect(response.headers.get('Content-Type')).toBe('application/json; charset=utf-8')
      expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff')
      expect(response.headers.get('Cache-Control')).toBe('no-store')
      expect(response.headers.has('Access-Control-Allow-Origin')).toBe(false)
      expect(JSON.stringify([...response.headers]) + (await response.text())).not.toContain(SECRET)
    }
    expect([...store.values()].join()).not.toContain(SECRET)
    for (const log of logs) expect(log).not.toHaveBeenCalled()
  })

  it('[[route]].ts는 같은 처리기를 쓴다', () => expect(route).toBe(onRequest))
})
