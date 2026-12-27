// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { onRequest as route } from './[[route]]'
import { onRequest, type Env } from './hq'
import { unitFreshness } from '../../src/freshness'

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
const state = (headers: Record<string, string> = { Authorization: `Bearer ${SECRET}` }, on = env) => call('state', { headers }, on)
const ask = (body: unknown = {}, headers: Record<string, string> = {}, on = env) =>
  call('ask', { method: 'POST', headers: { Authorization: `Bearer ${SECRET}`, ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) }, on)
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

  it('지시는 assist가 아니어도 queued로 저장하고 응답은 그대로이며, 다른 action에는 status가 없다', async () => {
    const response = await post({ action: 'instruct', projectId: 'ironfront', name: 'IRONFRONT', division: 'dev', tool: 't', text: '버그 고쳐줘', status: 'done' })
    const { id, ...rest } = await response.json()
    expect(rest).toEqual({ configured: true, ok: true })
    expect(commands()).toEqual([{ id, at: expect.any(String), action: 'instruct', status: 'queued', projectId: 'ironfront', name: 'IRONFRONT', division: 'dev', tool: 't', text: '버그 고쳐줘' }])
    for (const body of [approve, { ...approve, action: 'hold' }, { action: 'check', itemId: 'a' }, { action: 'qa', itemId: 'a', verdict: 'pass' }, { action: 'qa_request', itemId: 'a' }, { action: 'mode', mode: 'duet' }]) expect((await post({ ...body, status: 'queued' })).status).toBe(200)
    expect(commands().slice(1)).toHaveLength(6)
    for (const saved of commands().slice(1)) expect(saved).not.toHaveProperty('status')
  })

  it('일정 완료 체크는 일정의 id와 이름만 저장한다', async () => {
    expect((await post({ action: 'check', itemId: 'sample-paper', name: '견본 서류 마감', projectId: 'x', text: '무시' })).status).toBe(200)
    expect(commands()).toEqual([{ id: expect.any(String), at: expect.any(String), action: 'check', itemId: 'sample-paper', name: '견본 서류 마감' }])
  })

  it('검수 판정과 검수 요청은 허용한 항목만 저장하고, 사유는 다듬어 200자까지만 둔다', async () => {
    const item = { itemId: 'sangju-v3', name: '상주 삼백야 v3 서식2·3', division: 'contest' }
    for (const body of [
      { action: 'qa', ...item, verdict: 'pass', gates: ['rule'], from: 'review' },
      { action: 'qa', ...item, verdict: 'reject', reason: `여백\n조정 ${'가'.repeat(300)}`, text: '무시' },
      { action: 'qa_request', ...item, verdict: 'pass', reason: '무시' },
    ])
      expect((await post(body)).status).toBe(200)
    const kept = { id: expect.any(String), at: expect.stringMatching(/Z$/), ...item }
    expect(commands()).toEqual([
      { ...kept, action: 'qa', verdict: 'pass', reason: '' },
      { ...kept, action: 'qa', verdict: 'reject', reason: expect.stringMatching(/^여백 조정 가+$/) },
      { ...kept, action: 'qa_request' },
    ])
    expect(commands()[1].reason).toHaveLength(200)
  })

  it('검수도 토큰, 32KB 한도, 본문의 비밀값 검사를 똑같이 받는다', async () => {
    const qa = { action: 'qa', itemId: 'sangju-v3', verdict: 'reject', reason: '여백' }
    expect((await post(qa, { Authorization: '' })).status).toBe(401)
    expect((await post({ ...qa, reason: 'a'.repeat(33 * 1024) })).status).toBe(413)
    const leaked = await post({ ...qa, reason: `토큰 ${SECRET}` })
    expect([leaked.status, await leaked.json()]).toEqual([400, { error: 'secret_in_body' }])
    expect(await (await post(qa, {}, { CEO_TOKEN: SECRET })).json()).toEqual({ configured: false })
    expect(store.size).toBe(0)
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
    ['대상 없는 완료 체크', { action: 'check', name: '견본 방문', projectId: 'a' }, 'missing_field'],
    ['대상 없는 검수', { action: 'qa', verdict: 'pass', projectId: 'a' }, 'missing_field'],
    ['대상 없는 검수 요청', { action: 'qa_request', name: 'IRONFRONT' }, 'missing_field'],
    ['판정 없는 검수', { action: 'qa', itemId: 'a' }, 'invalid_verdict'],
    ['모르는 판정', { action: 'qa', itemId: 'a', verdict: 'maybe' }, 'invalid_verdict'],
    ['사유가 공백뿐인 반려', { action: 'qa', itemId: 'a', verdict: 'reject', reason: ' \n ' }, 'missing_field'],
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

describe('GET /api/commands', () => {
  const list = (query = '', headers: Record<string, string> = {}, on = env) => call(`commands${query}`, { headers: { Authorization: `Bearer ${SECRET}`, ...headers } }, on)
  const ids = async (query = '') => (await (await list(query)).json()).commands.map((c: { id: string }) => c.id)
  const at = '2026-12-25T06:00:00.000Z'
  const save = (...items: unknown[]) => store.set('hq:commands', JSON.stringify(items))
  /** 오래된 것부터 상태마다 하나씩. legacy는 2.8까지의 모양이라 status가 없다. */
  const each = () => save({ id: 'legacy', at, action: 'instruct', text: '예전 지시' }, ...['queued', 'running', 'done', 'blocked', 'cancelled', 'rejected'].map((status) => ({ id: status, at, action: 'instruct', text: status, status })))

  it('KV가 없으면 토큰과 상관없이 configured: false다', async () => {
    for (const Authorization of ['', `Bearer ${SECRET}`]) {
      const response = await list('', { Authorization }, { CEO_TOKEN: SECRET })
      expect([response.status, await response.json()]).toEqual([200, { configured: false }])
    }
  })

  it.each([
    ['없는 토큰', { Authorization: '' }, SECRET],
    ['틀린 토큰', { Authorization: 'Bearer wrong' }, SECRET],
    ['서버에 토큰을 정하지 않음', {}, undefined],
  ])('%s은 401이고 명령을 보이지 않는다', async (_, headers, CEO_TOKEN) => {
    each()
    const response = await list('?status=nope', headers, { ...env, CEO_TOKEN })
    expect([response.status, await response.json()]).toEqual([401, { error: 'unauthorized' }])
  })

  it('토큰이 맞으면 최신순으로 주고, 예전 항목과 모르는 상태는 queued로 보며, 아무것도 쓰지 않는다', async () => {
    each()
    const put = vi.spyOn(env.HQ_KV!, 'put')
    const response = await list()
    expect(response.headers.get('Cache-Control')).toBe('no-store')
    expect((await response.json()).configured).toBe(true)
    expect(await ids()).toEqual(['rejected', 'cancelled', 'blocked', 'done', 'running', 'queued', 'legacy'])
    save({ id: 'a', status: 'evil' }, { id: 'b', status: 1 })
    expect((await (await list()).json()).commands).toEqual([{ id: 'b', status: 'queued' }, { id: 'a', status: 'queued' }])
    expect(put).not.toHaveBeenCalled()
  })

  it('저장한 칸은 원래 값 그대로 두고, note와 updatedAt만 다듬으며 없으면 뺀다', async () => {
    const kept = { id: 'a', at, action: 'instruct', text: ' 줄\n바꿈 ', projectId: '', ai: ['claude', 'gpt'], extra: { n: 1 }, count: 3, flag: false, none: null }
    save(kept, { ...kept, id: 'b', status: 'blocked', note: `승인\u0000대기${'가'.repeat(300)}`, updatedAt: `${at}${'0'.repeat(40)}` }, { id: 'c', note: 7, updatedAt: 8 })
    const { commands: [c, b, a] } = await (await list()).json()
    expect(a).toEqual({ ...kept, status: 'queued' })
    expect(b).toEqual({ ...kept, id: 'b', status: 'blocked', note: `승인 대기${'가'.repeat(300)}`, updatedAt: expect.stringMatching(/^2026-12-25T06:00:00\.000Z0+$/) })
    expect([b.note.length, b.updatedAt.length]).toEqual([305, 40])
    expect(c).toEqual({ id: 'c', status: 'queued' })
  })

  it.each([
    ['?status=queued', ['queued', 'legacy']],
    ['?status=done', ['done']],
    ['?status=blocked', ['blocked']],
    ['?status=cancelled', ['cancelled']],
    ['?pending=1', ['blocked', 'running', 'queued', 'legacy']],
    ['?pending=true', ['blocked', 'running', 'queued', 'legacy']],
    ['?pending=0&limit=1', ['rejected']],
    ['?pending=1&status=blocked', ['blocked']],
    ['?pending=1&status=done', []],
    ['?pending=1&limit=2', ['blocked', 'running']],
  ])('%s로 거른다', async (query, expected) => {
    each()
    expect(await ids(query)).toEqual(expected)
  })

  it.each(['nope', '', 'constructor', 'QUEUED'])('모르는 상태 ‘%s’는 400이다', async (status) => {
    const response = await list(`?status=${status}`)
    expect([response.status, await response.json()]).toEqual([400, { error: 'invalid_status' }])
  })

  it('한 번에 50건, 많아야 200건을 준다', async () => {
    save(...Array.from({ length: 230 }, (_, i) => ({ id: String(i) })))
    for (const [query, size] of [['', 50], ['?limit=1', 1], ['?limit=120', 120], ['?limit=200', 200], ['?limit=999', 200], ['?limit=0', 50], ['?limit=-3', 50], ['?limit=abc', 50], ['?limit=', 50]] as const) expect((await ids(query)).length, query).toBe(size)
    expect((await ids('?limit=2'))).toEqual(['229', '228'])
  })

  it('기록이 없거나 깨졌으면 빈 목록이고, 객체가 아닌 항목은 뺀다', async () => {
    for (const saved of [undefined, '{', '{"a":1}', '[1,null,"x",[]]']) {
      saved === undefined ? store.clear() : store.set('hq:commands', saved)
      expect(await (await list()).json()).toEqual({ configured: true, commands: [] })
    }
  })

  it('감시기는 ?pending=1&limit=50 한 번으로 새 지시를 찾는다', async () => {
    await post(approve)
    const { id } = await (await post({ action: 'instruct', text: '보고서 써줘', division: 'dev' })).json()
    const { commands: found } = await (await list('?pending=1&limit=50')).json()
    expect(found[0]).toMatchObject({ id, at: expect.stringMatching(/Z$/), action: 'instruct', status: 'queued', text: '보고서 써줘' })
  })

  it('GET만 받고, 요청 한도도 똑같이 센다', async () => {
    const wrong = await call('commands', { method: 'POST' })
    expect([wrong.status, await wrong.json(), wrong.headers.get('Allow')]).toEqual([405, { error: 'method_not_allowed' }, 'GET'])
    for (let i = 0; i < 30; i++) await list()
    expect((await list()).status).toBe(429)
  })
})

describe('POST /api/command/status', () => {
  const change = (body: unknown, headers: Record<string, string> = {}, on = env) => call('command/status', { method: 'POST', headers: { Authorization: `Bearer ${SECRET}`, ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) }, on)
  const at = '2026-12-25T06:00:00.000Z'
  const legacy = { id: 'a', at, action: 'instruct', projectId: 'ironfront', name: 'IRONFRONT', division: 'dev', tool: 't', text: '버그 고쳐줘', extra: [1] }
  const other = { id: 'b', at, action: 'instruct', text: '다른 지시', status: 'running', note: '하는 중', updatedAt: at }
  beforeEach(() => void store.set('hq:commands', JSON.stringify([legacy, 'x', other])))

  it('status, note, updatedAt만 바꾸고 나머지 칸과 다른 항목은 그대로 둔다', async () => {
    const response = await change({ id: 'a', status: 'running', note: ' 시작\n했어요 ', text: '바꿔치기', at: 'x', action: 'approve' })
    expect(response.status).toBe(200)
    const changed = { ...legacy, status: 'running', note: '[개발본부] 시작\n했어요', updatedAt: expect.stringMatching(/^\d{4}-.+Z$/) }
    expect(await response.json()).toEqual({ configured: true, ok: true, command: changed })
    expect(commands()).toEqual([changed, 'x', other])
  })

  it('note를 빼면 예전 note를 두고, 넣으면 2,000자까지 줄바꿈째 남기고 더 길면 잘랐다고 적으며, 빈 글이면 지운다', async () => {
    expect((await (await change({ id: 'b', status: 'done' })).json()).command).toMatchObject({ status: 'done', note: '하는 중', text: '다른 지시' })
    expect(commands()[2].updatedAt > at).toBe(true)
    const long = `첫 줄\n${'가'.repeat(1996)}`
    await change({ id: 'b', status: 'blocked', note: long })
    expect(commands()[2]).toMatchObject({ status: 'blocked', note: `[총괄 비서실] ${long}` })
    await change({ id: 'b', status: 'blocked', note: '가'.repeat(5000) })
    expect(commands()[2].note).toMatch(/잘랐습니다\)$/)
    expect(commands()[2].note).toHaveLength(2200)
    await change({ id: 'b', status: 'queued', note: '' })
    expect(commands()[2]).toMatchObject({ status: 'queued', note: '' })
  })

  it.each([
    ['빈 id', { id: ' \n ', status: 'done' }, 400, 'missing_field'],
    ['id 없음', { status: 'done' }, 400, 'missing_field'],
    ['글이 아닌 id', { id: 1, status: 'done' }, 400, 'missing_field'],
    ['status 없음', { id: 'a' }, 400, 'invalid_status'],
    ['모르는 status', { id: 'a', status: 'evil' }, 400, 'invalid_status'],
    ['취소', { id: 'a', status: 'cancelled' }, 400, 'invalid_status'],
    ['거절', { id: 'a', status: 'rejected' }, 400, 'invalid_status'],
    ['배열 status', { id: 'a', status: ['done'] }, 400, 'invalid_status'],
    ['숫자 note', { id: 'a', status: 'done', note: 1 }, 400, 'invalid_note'],
    ['null note', { id: 'a', status: 'done', note: null }, 400, 'invalid_note'],
    ['없는 id', { id: 'zzz', status: 'done' }, 404, 'not_found'],
    ['깨진 JSON', '{', 400, 'invalid_json'],
    ['본문의 토큰', { id: 'a', status: 'done', note: SECRET }, 400, 'secret_in_body'],
    ['32KB 초과', { id: 'a', status: 'done', note: 'a'.repeat(33 * 1024) }, 413, 'body_too_large'],
  ])('%s은 거절하고 저장하지 않는다', async (_, body, status, error) => {
    const put = vi.spyOn(env.HQ_KV!, 'put')
    const response = await change(body)
    expect([response.status, await response.json()]).toEqual([status, { error }])
    expect(put).not.toHaveBeenCalled()
  })

  it('KV, 토큰, 오리진, 메서드, 횟수를 /api/command와 똑같이 본다', async () => {
    const ok = { id: 'a', status: 'done' }
    expect(await (await change(ok, {}, { CEO_TOKEN: SECRET })).json()).toEqual({ configured: false })
    for (const Authorization of ['', 'Bearer wrong']) expect((await change(ok, { Authorization })).status).toBe(401)
    expect((await change(ok, { Origin: 'https://evil.example' })).status).toBe(403)
    expect((await call('command/status')).status).toBe(405)
    expect(commands()).toEqual([legacy, 'x', other])
    for (let i = 0; i < 30; i++) await change('{')
    expect((await change(ok)).status).toBe(429)
  })

  it('기록이 없거나 깨졌으면 404다', async () => {
    for (const saved of ['{', '{"id":"a"}', 'null']) {
      store.set('hq:commands', saved)
      expect((await change({ id: 'a', status: 'done' })).status).toBe(404)
      expect(store.get('hq:commands')).toBe(saved)
    }
  })
})

describe('GET /api/state', () => {
  it('KV가 없으면 configured: false, 동기화 전이면 null이다', async () => {
    for (const headers of [{ Authorization: '' }, { Authorization: 'Bearer wrong' }, undefined]) expect(await (await state(headers, {})).json()).toEqual({ configured: false })
    expect(await (await state()).json()).toEqual({ configured: true, state: null, updatedAt: null, freshness: unitFreshness(Date.now()) })
  })

  it.each([
    ['없는 토큰', {}, SECRET],
    ['틀린 토큰', { Authorization: 'Bearer wrong' }, SECRET],
    ['앞부분만 맞는 토큰', { Authorization: `Bearer ${SECRET.slice(0, -1)}` }, SECRET],
    ['다른 방식', { Authorization: `Basic ${SECRET}` }, SECRET],
    ['서버에 토큰을 정하지 않음', { Authorization: `Bearer ${SECRET}` }, undefined],
  ])('%s은 401이고 현황을 한 글자도 주지 않는다', async (_, headers, CEO_TOKEN) => {
    await post({ action: 'sync', state: { active: [{ id: 'a', name: '숨길 이름' }], tokens: '62%' } })
    const response = await state(headers, { ...env, CEO_TOKEN })
    expect(response.status).toBe(401)
    expect(response.headers.get('Cache-Control')).toBe('no-store')
    expect(await response.json()).toEqual({ error: 'unauthorized' })
  })

  it('토큰을 바꿔 가며 맞혀 볼 수 없게, 틀린 토큰도 분당 한도에 센다', async () => {
    for (let i = 0; i < 30; i++) expect((await state({ Authorization: `Bearer wrong${i}` })).status).toBe(401)
    const blocked = await state()
    expect([blocked.status, await blocked.json()]).toEqual([429, { error: 'rate_limited' }])
    expect(Number(blocked.headers.get('Retry-After'))).toBeGreaterThan(0)
  })

  it('동기화한 현황을 허용한 항목만 돌려준다', async () => {
    const project = { id: 'a', name: '이름', division: 'dev', status: 'active', progress: 45 }
    const sync = await post({ action: 'sync', state: { active: [{ ...project, memo: '비밀' }, 'x'], done: null, deadlines: [{ id: 'c', name: '공모전', deadline: '2027-01-07T18:00', idea: '전략' }], tokens: 'Claude 62%', extra: 1 } })
    const { updatedAt } = await sync.json()
    expect(commands()).toEqual([])
    expect(await (await state()).json()).toEqual({
      configured: true,
      state: { updatedAt, active: [project], done: [], deadlines: [{ id: 'c', name: '공모전', deadline: '2027-01-07T18:00' }], tokens: 'Claude 62%', mode: 'lead' },
      updatedAt,
      freshness: unitFreshness(Date.now(), updatedAt),
    })
  })

  it('본부마다 확인한 날과 마지막 동기화 시각, 하루가 지났는지를 준다', async () => {
    store.set('hq:state', JSON.stringify({ updatedAt: '2026-12-25T10:00:00.000Z', active: [] }))
    const at = async (now: string) => {
      vi.spyOn(Date, 'now').mockReturnValue(Date.parse(now))
      return (await (await state()).json()) as { updatedAt: string; freshness: Record<string, object> }
    }
    const fresh = await at('2026-12-27T23:59:59+09:00')
    expect(Object.keys(fresh.freshness)).toEqual(['overview', 'schedule', 'cost', 'contest', 'security', 'intel', 'legal'])
    expect(fresh.freshness.cost).toEqual({ measured: '2026-12-27', updatedAt: '2026-12-25T10:00:00.000Z', stale: false })
    const stale = await at('2026-12-28T00:00:00+09:00')
    expect(stale.updatedAt).toBe('2026-12-25T10:00:00.000Z')
    for (const unit of Object.values(stale.freshness)) expect(unit).toMatchObject({ stale: true, updatedAt: stale.updatedAt }) // 동기화해도 손으로 적은 값은 새로워지지 않는다.
  })
})

describe('운영 모드', () => {
  const mode = async () => (await (await state()).json()).state.mode

  it('바꾼 모드를 기록하고, 현황은 그대로 둔 채 /api/state에서 읽힌다', async () => {
    await post({ action: 'sync', state: { active: [{ id: 'a', name: '이름' }], tokens: '62%' } })
    expect(await mode()).toBe('lead')
    expect((await post({ action: 'mode', mode: 'duet' })).status).toBe(200)
    expect(commands()).toEqual([{ id: expect.any(String), at: expect.any(String), action: 'mode', mode: 'duet' }])
    expect((await (await state()).json()).state).toMatchObject({ mode: 'duet', tokens: '62%', active: [{ id: 'a' }] })
  })

  it('동기화 전에도 모드를 남기고, 모드를 고른 적 없는 기기의 동기화가 지우지 않는다', async () => {
    await post({ action: 'mode', mode: 'claude' })
    expect(await (await state()).json()).toMatchObject({ configured: true, state: { mode: 'claude' }, updatedAt: null })
    await post({ action: 'sync', state: {} })
    expect(await mode()).toBe('claude')
    await post({ action: 'sync', state: { mode: 'duet' } })
    expect(await mode()).toBe('duet')
    await post({ action: 'sync', state: { mode: 'evil' } })
    expect(await mode()).toBe('duet')
  })

  it.each([
    [{ action: 'mode' }],
    [{ action: 'mode', mode: 'assist' }],
    [{ action: 'instruct', text: '일', mode: 'duet' }],
    [{ ...approve, mode: 'assist' }],
  ])('%j은 400이고 저장하지 않는다', async (body) => {
    const response = await post(body)
    expect([response.status, await response.json()]).toEqual([400, { error: 'invalid_mode' }])
    expect(store.size).toBe(0)
  })
})

describe('Workers AI 보조', () => {
  const GEMMA = '@cf/google/gemma-4-26b-a4b-it'
  const LLAMA = '@cf/meta/llama-3.3-70b-instruct-fp8-fast'
  const chat = (content: string) => ({ choices: [{ message: { content } }] })
  const run = vi.fn<(model: string, input: object) => Promise<unknown>>()
  const withAi = () => ({ ...env, AI: { run } })
  const RULE = '진행 중 2건(검수·승인 대기 1건), 완료 1건입니다. 토큰 잔여량: 62%'
  const prompt = () => JSON.stringify(run.mock.calls)

  beforeEach(async () => {
    run.mockReset()
    const project = { division: 'dev', status: 'active', progress: 45 }
    store.set('hq:state', JSON.stringify({ updatedAt: '2026-12-25T00:00:00.000Z', active: [{ ...project, id: 'a', name: '알파' }, { ...project, id: 'b', name: '베타', status: 'review' }], done: [{ ...project, id: 'c', name: '감마', status: 'done' }], deadlines: [{ id: 'd', name: '먼 공모전', deadline: '2099-01-05T10:00' }], tokens: '62%', mode: 'duet' }))
  })

  it('/api/ask는 저장된 현황과 질문을 모델에 보내고 답을 돌려주며, 명령 기록은 남기지 않는다', async () => {
    run.mockResolvedValue(chat('베타부터 결재하세요.\n\n둘째 줄\n셋째 줄\n넷째 줄'))
    const response = await ask({ text: '무엇부터 할까요?' }, {}, withAi())
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ configured: true, assist: { ok: true, model: GEMMA, text: '베타부터 결재하세요.\n둘째 줄\n셋째 줄' } })
    expect(run).toHaveBeenCalledOnce()
    for (const part of ['알파', '베타', '먼 공모전', '62%', '무엇부터 할까요?', RULE]) expect(prompt()).toContain(part)
    expect(commands()).toEqual([])
  })

  it('질문에는 모아 둔 공개 피드의 제목을 묶음마다 다섯 건까지 함께 보내고, 브리핑에는 보내지 않는다', async () => {
    const item = (title: string) => ({ title, url: 'https://example.com/1', source: '출처', publishedAt: '2026-12-25T00:00:00Z', summary: '본문 요약' })
    store.set('hq:osint', JSON.stringify({ updatedAt: '2026-12-25T00:00:00Z', groups: { cyber: Array.from({ length: 7 }, (_, i) => item(`권고 ${i + 1}호`)), ai: [item('새 모델')] } }))
    run.mockResolvedValue(chat('요약입니다'))
    await ask({ text: '오늘 공개 OSINT 4묶음 핵심을 3줄로 요약해 주세요.' }, {}, withAi())
    for (const part of ['권고 1호', '권고 5호', '새 모델', 'OSINT 4묶음']) expect(prompt()).toContain(part)
    expect(prompt()).not.toContain('권고 6호')
    run.mockClear()
    await ask({}, {}, withAi())
    expect(prompt()).not.toContain('권고 1호')
  })

  it('모아 둔 피드를 읽지 못해도 현황만으로 답한다', async () => {
    run.mockResolvedValue(chat('요약입니다'))
    store.set('hq:osint', '{')
    expect((await (await ask({ text: '요약해 주세요' }, {}, withAi())).json()).assist.text).toBe('요약입니다')
  })

  it('질문이 없으면 브리핑을 부탁하고, 현황이 없으면 없다고 알린다', async () => {
    run.mockResolvedValue({ response: '브리핑입니다' }) // Llama 계열의 응답 모양
    expect((await (await ask({}, {}, withAi())).json()).assist.text).toBe('브리핑입니다')
    expect(prompt()).toContain('브리핑하고')
    store.clear()
    expect((await (await ask()).json()).assist).toEqual({ ok: false, fallback: true, text: expect.stringContaining('아직 동기화한 현황이 없습니다') })
  })

  it('mode: assist는 지시를 queued로 먼저 기록하고 조언을 함께 준다', async () => {
    run.mockImplementation(async () => {
      expect(commands()).toHaveLength(1) // AI를 부를 때는 이미 저장돼 있다.
      return chat('바로 시작하세요.')
    })
    const response = await post({ mode: 'assist', text: '버그 고쳐줘', division: 'dev', evil: 1 }, {}, withAi())
    const body = await response.json()
    const queued = { id: expect.any(String), at: expect.any(String), action: 'instruct', status: 'queued', projectId: '', name: '', division: 'dev', tool: '', text: '버그 고쳐줘' }
    expect(body).toEqual({ configured: true, ok: true, id: body.queued.id, queued, assist: { ok: true, model: GEMMA, text: '바로 시작하세요.' } })
    expect(commands()).toEqual([queued])
  })

  it.each([
    ['던지면', async () => Promise.reject(new Error('3036: daily free allocation'))],
    ['바로 던지면', () => { throw new Error('sync') }],
    ['빈 답이면', async () => chat(' \n ')],
    ['모르는 모양이면', async () => ({ choices: 'x' })],
  ])('첫 모델이 %s 다른 무료 모델에 한 번 더 묻는다', async (_, first) => {
    run.mockImplementationOnce(first).mockResolvedValueOnce({ response: '대신 답합니다' })
    expect((await (await ask({}, {}, withAi())).json()).assist).toEqual({ ok: true, model: LLAMA, text: '대신 답합니다' })
    expect(run.mock.calls.map(([model]) => model)).toEqual([GEMMA, LLAMA])
  })

  it.each([
    ['바인딩이 없으면', () => env, 0],
    ['두 모델이 모두 실패하면', () => (run.mockRejectedValue(new Error(`내부 오류 ${SECRET}`)), withAi()), 2],
  ])('%s 지시는 저장하고 규칙 기반 요약을 준다', async (_, on, calls) => {
    const response = await post({ mode: 'assist', text: '버그 고쳐줘' }, {}, on())
    expect(response.status).toBe(200)
    const { queued, assist } = await response.json()
    expect(assist).toEqual({ ok: false, fallback: true, text: expect.stringContaining(RULE) })
    expect(assist.text).toContain('먼저 할 일: 베타 결재')
    expect(commands()).toEqual([queued])
    expect(run).toHaveBeenCalledTimes(calls)
  })

  it('8초 안에 답이 없으면 기다리지 않고 규칙 기반 요약을 준다', async () => {
    const wait = setTimeout // 토큰 비교는 진짜 시간이 걸리므로 가짜로 바꾸기 전의 것을 쓴다.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      run.mockReturnValue(new Promise(() => {}))
      let done = false
      const answered = ask({}, {}, withAi()).then((r) => ((done = true), r))
      while (!run.mock.calls.length) await new Promise((resolve) => wait(resolve))
      await vi.advanceTimersByTimeAsync(7999)
      expect(done).toBe(false)
      await vi.advanceTimersByTimeAsync(1)
      expect((await (await answered).json()).assist).toMatchObject({ ok: false, fallback: true })
    } finally {
      vi.useRealTimers()
    }
  })

  it('답에서 제어문자와 그림 문자를 지우고 길이를 줄이며, 태그는 글자 그대로 둔다', async () => {
    run.mockResolvedValue(chat(`<b>좋아요</b>\u0000\u202e${String.fromCodePoint(0x1f680)}\n${'가'.repeat(500)}`))
    const { text } = (await (await ask({}, {}, withAi())).json()).assist
    expect(text.split('\n')).toEqual(['<b>좋아요</b>', '가'.repeat(300)])
  })

  it('/api/ask도 KV, 토큰, 오리진, 길이, 형식, 횟수를 똑같이 검사하고 걸리면 AI를 부르지 않는다', async () => {
    const on = withAi()
    expect(await (await ask({}, {}, { CEO_TOKEN: SECRET, AI: { run } })).json()).toEqual({ configured: false })
    for (const [body, headers, status, error] of [
      [{}, { Authorization: 'Bearer wrong' }, 401, 'unauthorized'],
      [{}, { Authorization: '' }, 401, 'unauthorized'],
      [{}, { Origin: 'https://evil.example' }, 403, 'forbidden_origin'],
      ['{', {}, 400, 'invalid_json'],
      [{ text: '가'.repeat(2001) }, {}, 400, 'text_too_long'],
      [{ text: ' ' }, {}, 400, 'missing_field'],
      [{ text: 1 }, {}, 400, 'missing_field'],
      [{ text: 'a'.repeat(33 * 1024) }, {}, 413, 'body_too_large'],
    ] as [unknown, Record<string, string>, number, string][]) {
      const response = await ask(body, headers, on)
      expect([response.status, await response.json()]).toEqual([status, { error }])
    }
    expect((await call('ask', {}, on)).status).toBe(405)
    for (let i = 0; i < 30; i++) await ask('{', {}, on)
    expect((await ask({}, {}, on)).status).toBe(429)
    expect(run).not.toHaveBeenCalled()
  })

  it('토큰은 프롬프트, 응답, 기록 어디에도 없고, 본문에 잘못 넣으면 저장하지 않고 거절한다', async () => {
    const logs = (['log', 'error', 'warn'] as const).map((name) => vi.spyOn(console, name))
    run.mockRejectedValueOnce(new Error(`실패 ${SECRET}`)).mockResolvedValue(chat('네'))
    const on = withAi()
    const saved = store.get('hq:state')
    const texts = [await ask({}, {}, on), await post({ mode: 'assist', text: '일' }, {}, on)].map((r) => r.text())
    expect((await Promise.all(texts)).join() + prompt() + [...store.values()].join()).not.toContain(SECRET)
    run.mockClear()
    for (const response of [await ask({ text: `내 토큰은 ${SECRET}` }, {}, on), await post({ mode: 'assist', text: SECRET }, {}, on), await post({ action: 'sync', state: { tokens: SECRET } }, {}, on)]) {
      expect([response.status, await response.json()]).toEqual([400, { error: 'secret_in_body' }])
    }
    expect(run).not.toHaveBeenCalled()
    expect(store.get('hq:state')).toBe(saved)
    expect(commands()).toHaveLength(1)
    for (const log of logs) expect(log).not.toHaveBeenCalled()
  })
})

describe('GET /api/osint', () => {
  const ids = ['cyber', 'ai', 'space', 'world']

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
    expect(osint.groups).toEqual({ cyber: [item], ai: [], space: [], world: [] })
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
    const responses = [await post(approve), await post(approve, { Authorization: 'Bearer wrong' }), await post('{'), await call('state'), await state(), await call('osint'), await call('commands'), await call('commands', { headers: { Authorization: `Bearer ${SECRET}` } }), await call('none'), await post(approve, { Origin: 'https://evil.example' })]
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
