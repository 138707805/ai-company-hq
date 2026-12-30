// @vitest-environment node
// v2.25.0: POST /api/command/mirror — 피클이 실행 중인 일을 비서실과 ‘정확히 1건’으로 동기화한다.
import { beforeEach, describe, expect, it } from 'vitest'
import { merge, type Change } from '../../src/live'
import { DEFAULTS } from '../../src/storage'
import { EXTERNAL_ID, MIRROR_STATUSES, handoverPacketOf, mirrorIdOf, onRequest, type Env } from './hq'

const ORIGIN = 'https://hq.example'
const SECRET = 'test-only-value'
let store: Map<string, string>
let items: Map<string, string>
let env: Env
let ip = 0

/** D1 items와 같은 SQLite 테이블을 아주 좁게 흉내 낸다. items의 키·값만 기억하고 SELECT는 필요한 모양만 돌려준다. */
function memoryDB() {
  const rows = new Map<string, string>()
  type Stmt = { sql: string; values: unknown[]; bind: (...next: unknown[]) => Stmt }
  const make = (sql: string, values: unknown[] = []): Stmt => ({ sql, values, bind: (...next: unknown[]) => make(sql, next) })
  const db = {
    prepare: make,
    batch: async (list: Stmt[]) =>
      list.map(({ sql, values }) => {
        if (/^\s*SELECT/i.test(sql)) {
          if (sql.includes("key LIKE 'command:%'")) {
            return { results: [...rows].filter(([k, v]) => k.startsWith('command:') && v !== null).map(([key, value]) => ({ key, value })) }
          }
          if (sql.includes("'mode:now'")) {
            const raw = rows.get('mode:now')
            return { results: raw ? [{ id: JSON.parse(raw).id }] : [] }
          }
          if (sql.includes("'handoff:now'")) {
            const raw = rows.get('handoff:now')
            return { results: raw ? [{ value: raw }] : [] }
          }
          return { results: [] }
        }
        if (sql.includes('INSERT INTO items')) {
          const [key, value] = values
          if (typeof key === 'string') rows.set(key, typeof value === 'string' ? value : JSON.stringify(value))
        }
        return { results: [] }
      }),
  }
  return { db, rows }
}

beforeEach(() => {
  store = new Map()
  const mem = memoryDB()
  items = mem.rows
  env = {
    CEO_TOKEN: SECRET,
    HQ_DB: mem.db,
    HQ_KV: { get: async (key) => store.get(key) ?? null, put: async (key, value) => void store.set(key, value) },
  }
  ip++
})

const call = (body: unknown, headers: Record<string, string> = {}, on = env, path = '/api/command/mirror') =>
  onRequest({
    request: new Request(`${ORIGIN}${path}`, {
      method: 'POST',
      headers: { 'CF-Connecting-IP': `203.0.113.${ip}`, Authorization: `Bearer ${SECRET}`, ...headers },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
    env: on,
  })
const mirror = (body: unknown, on = env, headers: Record<string, string> = {}) => call(body, headers, on)
const log = () => JSON.parse(store.get('hq:commands') ?? '[]') as Record<string, unknown>[]
const item = (key: string) => (items.has(key) ? JSON.parse(items.get(key)!) : null)
const boardKeys = () => [...items.keys()].filter((k) => k !== 'hq:chat').sort()

const base = {
  externalId: 'ironfront-v0.8.0',
  text: 'IRONFRONT v0.8.0 통합 캠페인 — 전차 돌파',
  status: 'running',
  division: 'dev',
  tool: 'Claude Code Opus 5.6 엑스트라',
  note: '전차 돌파 막 구현·검증 중',
  artifacts: [
    { title: 'IRONFRONT 라이브', kind: 'link', url: 'https://ironfront-fps.pages.dev' },
    { title: '캠페인 화면', kind: 'image', url: '/artifacts/ironfront-campaign.png' },
  ],
}

describe('POST /api/command/mirror — Bearer 인증과 입력 검증', () => {
  it('HQ_KV가 없으면 토큰과 상관없이 configured:false를 200으로 돌려준다', async () => {
    const response = await mirror(base, { CEO_TOKEN: SECRET })
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ configured: false })
  })

  it.each([
    ['인증 없음', { Authorization: '' }],
    ['틀린 Bearer', { Authorization: 'Bearer wrong' }],
    ['Basic 인증', { Authorization: `Basic ${SECRET}` }],
    ['앞부분만 맞는 토큰', { Authorization: `Bearer ${SECRET.slice(0, -1)}` }],
  ])('%s은 401이고 아무것도 저장하지 않는다', async (_, headers) => {
    const response = await mirror(base, env, headers)
    expect(response.status).toBe(401)
    expect(await response.json()).toEqual({ error: 'unauthorized' })
    expect(store.size).toBe(0)
    expect(items.size).toBe(0)
  })

  it('로그인 쿠키만으로는 부를 수 없다(Bearer 필수)', async () => {
    const { signSession } = await import('./hq')
    const cookie = `hq_session=${(await signSession(SECRET, Date.now())).value}`
    const response = await mirror(base, env, { Authorization: '', Cookie: cookie })
    expect(response.status).toBe(401)
    expect(store.size).toBe(0)
  })

  it('서버에 CEO_TOKEN이 없으면 401이다', async () => {
    const response = await mirror(base, { ...env, CEO_TOKEN: undefined })
    expect(response.status).toBe(401)
  })

  it('본문에 CEO 토큰이 섞이면 저장하지 않고 400으로 거절한다', async () => {
    const response = await mirror({ ...base, note: `토큰 ${SECRET}` })
    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({ error: 'secret_in_body' })
    expect(store.size).toBe(0)
    expect(items.size).toBe(0)
  })

  it.each([
    ['빈 externalId', { ...base, externalId: '' }, 'invalid_external_id'],
    ['공백·기호 externalId', { ...base, externalId: 'iron front/0.8' }, 'invalid_external_id'],
    ['60자 초과 externalId', { ...base, externalId: 'a'.repeat(61) }, 'invalid_external_id'],
    ['externalId 없음', { ...base, externalId: undefined }, 'invalid_external_id'],
    ['queued는 지원하지 않는다', { ...base, status: 'queued' }, 'invalid_status'],
    ['모르는 상태', { ...base, status: 'paused' }, 'invalid_status'],
    ['상태 없이 처음 만들기', { ...base, status: undefined }, 'invalid_status'],
    ['본문 없는 글', { ...base, text: '   ' }, 'missing_field'],
    ['숫자 text', { ...base, text: 123 }, 'invalid_text'],
    ['모르는 부서', { ...base, division: 'marketing' }, 'invalid_division'],
    ['모르는 AI', { ...base, ai: 'gpt' }, 'invalid_ai'],
    ['숫자 note', { ...base, note: 5 }, 'invalid_note'],
    ['숫자 tool', { ...base, tool: 5 }, 'invalid_tool'],
    ['http 결과물', { ...base, artifacts: [{ title: 'x', kind: 'link', url: 'http://example.com' }] }, 'invalid_artifacts'],
    ['javascript 결과물', { ...base, artifacts: [{ title: 'x', kind: 'link', url: 'javascript:alert(1)' }] }, 'invalid_artifacts'],
    ['다른 주소 경로(//)', { ...base, artifacts: [{ title: 'x', kind: 'link', url: '//evil.example/a' }] }, 'invalid_artifacts'],
    ['형식이 틀린 결과물', { ...base, artifacts: [{ title: 'x', kind: 'link' }] }, 'invalid_artifacts'],
    ['결과물 9개', { ...base, artifacts: Array.from({ length: 9 }, (_, i) => ({ title: `f${i}`, kind: 'link', url: `https://example.com/${i}` })) }, 'invalid_artifacts'],
  ])('%s → 400 %s, 아무것도 저장하지 않는다', async (_, body, error) => {
    const response = await mirror(body)
    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({ error })
    expect(store.size).toBe(0)
    expect(items.size).toBe(0)
  })

  it('허용하는 상태는 running·done·blocked 셋뿐이고 externalId 규칙이 고정 id를 만든다', () => {
    expect([...MIRROR_STATUSES]).toEqual(['running', 'done', 'blocked'])
    expect(EXTERNAL_ID.test('ironfront-v0.8.0')).toBe(true)
    expect(EXTERNAL_ID.test('task_01:abc.def')).toBe(true)
    expect(EXTERNAL_ID.test('-leading')).toBe(false)
    expect(mirrorIdOf('ironfront-v0.8.0')).toBe('ext:ironfront-v0.8.0')
    expect(mirrorIdOf('ironfront-v0.8.0').length).toBeLessThanOrEqual(80)
  })
})

describe('POST /api/command/mirror — KV·최근 보고·AI 업무 게시판·인수인계에 정확히 1건', () => {
  it('처음 부르면 KV commands·게시판(D1)·/api/handover inProgress에 한 건이 생기고 채팅은 건드리지 않는다', async () => {
    const response = await mirror(base)
    expect(response.status).toBe(200)
    const reply = await response.json()
    expect(reply).toMatchObject({ configured: true, ok: true, created: true })
    expect(reply.command).toMatchObject({
      id: 'ext:ironfront-v0.8.0',
      externalId: 'ironfront-v0.8.0',
      action: 'instruct',
      status: 'running',
      text: base.text,
      division: 'dev',
      tool: base.tool,
      ai: ['pickle'],
      note: `[개발부] ${base.note}`,
      artifacts: base.artifacts,
    })

    // 1) HQ_KV commands에 정확히 1건
    expect(log()).toHaveLength(1)
    expect(log()[0]).toMatchObject({ id: 'ext:ironfront-v0.8.0', externalId: 'ironfront-v0.8.0', action: 'instruct', status: 'running', text: base.text, division: 'dev', updatedAt: expect.stringMatching(/Z$/) })
    // 채팅(AI 폴백)은 부르지 않는다 — hq:chat이 없다.
    expect(store.has('hq:chat')).toBe(false)

    // 2) AI 업무 게시판(D1): command·relay·report가 각각 하나
    expect(boardKeys()).toEqual(['command:ext:ironfront-v0.8.0', 'relay:ext:ironfront-v0.8.0', 'report:ext:ironfront-v0.8.0/pickle'])
    expect(item('command:ext:ironfront-v0.8.0')).toMatchObject({ id: 'ext:ironfront-v0.8.0', text: base.text, division: 'dev', done: false, ai: ['pickle'], tool: base.tool })
    expect(item('relay:ext:ironfront-v0.8.0')).toMatchObject({ stage: 3 })
    expect(item('report:ext:ironfront-v0.8.0/pickle')).toMatchObject({ command: 'ext:ironfront-v0.8.0', ai: 'pickle', state: 'doing' })

    // 화면이 /api/live로 받아 그대로 넣을 수 있다
    const rows = [...items].map(([key, value]) => [key, value] as Change)
    expect(merge(DEFAULTS, rows)).toMatchObject({ commands: [{ id: 'ext:ironfront-v0.8.0', done: false }], relay: { 'ext:ironfront-v0.8.0': { stage: 3 } }, reports: [{ command: 'ext:ironfront-v0.8.0', ai: 'pickle', state: 'doing' }] })

    // 3) /api/handover inProgress에 그 건이 들어간다
    const packet = await handoverPacketOf(env, Date.now())
    expect(packet.inProgress).toHaveLength(1)
    expect(packet.inProgress[0]).toMatchObject({ id: 'ext:ironfront-v0.8.0', status: 'running', by: 'pickle', text: base.text, division: 'dev', tool: base.tool })
    expect(packet.recentDone).toEqual([])

    // 4) 홈 ‘최근 보고’가 읽는 GET /api/commands에도 한 건
    const listed = await (await onRequest({ request: new Request(`${ORIGIN}/api/commands?action=instruct&limit=5`, { headers: { Authorization: `Bearer ${SECRET}`, 'CF-Connecting-IP': `203.0.113.${ip}` } }), env })).json()
    expect(listed.commands).toHaveLength(1)
    expect(listed.commands[0]).toMatchObject({ id: 'ext:ironfront-v0.8.0', status: 'running' })
  })

  it('같은 externalId로 다시 불러도 행이 늘지 않고 같은 건이 바뀐다 (멱등 upsert)', async () => {
    await mirror(base)
    const first = log()[0]
    const second = await (await mirror({ ...base, note: '전차 돌파 막 검증 중', status: 'running' })).json()
    expect(second).toMatchObject({ ok: true, created: false })
    expect(log()).toHaveLength(1)
    expect(log()[0]).toMatchObject({ id: 'ext:ironfront-v0.8.0', at: first.at, status: 'running', note: '[개발부] 전차 돌파 막 검증 중' })
    expect(boardKeys()).toEqual(['command:ext:ironfront-v0.8.0', 'relay:ext:ironfront-v0.8.0', 'report:ext:ironfront-v0.8.0/pickle'])

    const done = await (await mirror({ externalId: 'ironfront-v0.8.0', status: 'done', note: 'v0.8.0 라이브 배포 완료' })).json()
    expect(done).toMatchObject({ ok: true, created: false, command: { status: 'done', note: '[개발부] v0.8.0 라이브 배포 완료' } })
    expect(log()).toHaveLength(1)
    expect(log()[0]).toMatchObject({ status: 'done', text: base.text, at: first.at })
    expect(boardKeys()).toEqual(['command:ext:ironfront-v0.8.0', 'relay:ext:ironfront-v0.8.0', 'report:ext:ironfront-v0.8.0/pickle'])
    expect(item('command:ext:ironfront-v0.8.0')).toMatchObject({ done: true })
    expect(item('relay:ext:ironfront-v0.8.0')).toMatchObject({ stage: 5 })
    expect(item('report:ext:ironfront-v0.8.0/pickle')).toMatchObject({ state: 'done', text: '[개발부] v0.8.0 라이브 배포 완료' })

    const packet = await handoverPacketOf(env, Date.now())
    expect(packet.inProgress).toEqual([])
    expect(packet.recentDone).toHaveLength(1)
    expect(packet.recentDone[0]).toMatchObject({ id: 'ext:ironfront-v0.8.0', status: 'done' })
  })

  it('blocked는 게시판 4단계와 보류 보고, 인수인계 recentBlocked로 간다', async () => {
    await mirror({ ...base, status: 'blocked', note: '대표 승인 대기' })
    expect(item('relay:ext:ironfront-v0.8.0')).toMatchObject({ stage: 4 })
    expect(item('report:ext:ironfront-v0.8.0/pickle')).toMatchObject({ state: 'doing', text: '[개발부] 대표 승인 대기' })
    expect(item('command:ext:ironfront-v0.8.0')).toMatchObject({ done: false })
    const packet = await handoverPacketOf(env, Date.now())
    expect(packet.inProgress).toEqual([])
    expect(packet.recentBlocked).toHaveLength(1)
    expect(packet.recentBlocked[0]).toMatchObject({ id: 'ext:ironfront-v0.8.0', status: 'blocked' })
  })

  it('다른 externalId는 다른 건으로 따로 쌓이고, 같은 글이라도 서로 합치지 않는다', async () => {
    await mirror(base)
    await mirror({ ...base, externalId: 'ironfront-v0.8.1', text: 'IRONFRONT v0.8.1 후속' })
    expect(log().map((c) => c.id)).toEqual(['ext:ironfront-v0.8.0', 'ext:ironfront-v0.8.1'])
    expect([...items.keys()].filter((k) => k.startsWith('command:'))).toHaveLength(2)
    const packet = await handoverPacketOf(env, Date.now())
    expect(packet.inProgress.map((c) => c.id).sort()).toEqual(['ext:ironfront-v0.8.0', 'ext:ironfront-v0.8.1'])
  })

  it('나중에 온 본문은 글·부서·도구·AI를 고치고, 상태만 보내면 그대로 둔다', async () => {
    await mirror({ ...base, ai: 'claude' })
    expect(log()[0]).toMatchObject({ ai: ['claude'] })
    expect(item('report:ext:ironfront-v0.8.0/claude')).toMatchObject({ state: 'doing' })

    const reply = await (await mirror({ externalId: 'ironfront-v0.8.0', text: 'IRONFRONT v0.8.0 통합 캠페인 (수정)', division: null, tool: '', ai: 'pickle' })).json()
    expect(reply.command).toMatchObject({ status: 'running', text: 'IRONFRONT v0.8.0 통합 캠페인 (수정)', ai: ['pickle'] })
    expect(reply.command.division).toBeUndefined()
    expect(reply.command.tool).toBeUndefined()
    expect(log()).toHaveLength(1)
    expect(item('command:ext:ironfront-v0.8.0')).toMatchObject({ text: 'IRONFRONT v0.8.0 통합 캠페인 (수정)', division: null, ai: ['pickle'], done: false })
  })

  it('HQ_DB가 없거나 실패해도 KV·인수인계는 그대로 반영된다', async () => {
    const reply = await (await mirror(base, { ...env, HQ_DB: undefined })).json()
    expect(reply).toMatchObject({ configured: true, ok: true, created: true })
    expect(log()).toHaveLength(1)
    const packet = await handoverPacketOf({ ...env, HQ_DB: undefined }, Date.now())
    expect(packet.inProgress).toHaveLength(1)

    const broken = { prepare: () => { throw new Error('down') }, batch: async () => { throw new Error('down') } }
    const second = await mirror({ ...base, externalId: 'ironfront-v0.8.2', text: '다른 캠페인' }, { ...env, HQ_DB: broken as never })
    expect(second.status).toBe(200)
    expect(log()).toHaveLength(2)
  })

  it('미러 한도는 분당 30회이고, 다른 경로의 한도와 따로 센다', async () => {
    const fresh = `198.51.100.${ip}`
    const headers = { 'CF-Connecting-IP': fresh, Authorization: `Bearer ${SECRET}` }
    for (let i = 0; i < 30; i++) expect((await mirror({ ...base, externalId: `burst-${i}`, text: `작업 ${i}` }, env, headers)).status).toBe(200)
    const blocked = await mirror({ ...base, externalId: 'burst-31', text: '작업 31' }, env, headers)
    expect(blocked.status).toBe(429)
    expect(await blocked.json()).toEqual({ error: 'rate_limited' })
    // 일반 /api 경로는 같은 IP라도 아직 여유가 있다
    const listed = await onRequest({ request: new Request(`${ORIGIN}/api/commands?limit=5`, { headers: { 'CF-Connecting-IP': fresh, Authorization: `Bearer ${SECRET}` } }), env })
    expect(listed.status).toBe(200)
  })

  it('모르는 메서드와 다른 오리진은 거절한다', async () => {
    const get = await onRequest({ request: new Request(`${ORIGIN}/api/command/mirror`, { headers: { Authorization: `Bearer ${SECRET}`, 'CF-Connecting-IP': `203.0.113.${ip}` } }), env })
    expect(get.status).toBe(405)
    const cross = await onRequest({ request: new Request(`${ORIGIN}/api/command/mirror`, { method: 'POST', headers: { Origin: 'https://evil.example', Authorization: `Bearer ${SECRET}`, 'CF-Connecting-IP': `203.0.113.${ip}` }, body: JSON.stringify(base) }), env })
    expect(cross.status).toBe(403)
    expect(store.size).toBe(0)
  })
})
