// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeD1 } from '../../src/test-d1'
import { HEALTH_APPS, healthSummary, isHealthCheck } from '../../src/health'
import { MAX_PROPOSALS, PROPOSALS_KEY, SEED_PROPOSALS } from '../../src/proposals'
import { CHAT, aiStatusLine, onRequest, signSession, type Env } from './hq'

const ORIGIN = 'https://hq.example'
const SECRET = 'test-only-value'
let store: Map<string, string>
let env: Env
let ip = 0

beforeEach(() => {
  store = new Map()
  env = { CEO_TOKEN: SECRET, HQ_KV: { get: async (key) => store.get(key) ?? null, put: async (key, value) => void store.set(key, value) } }
  ip++
})
afterEach(() => vi.unstubAllGlobals())

const call = (path: string, init: RequestInit = {}, on = env) =>
  onRequest({ request: new Request(`${ORIGIN}/api/${path}`, { ...init, headers: { 'CF-Connecting-IP': `192.0.2.${ip}`, ...init.headers } }), env: on })
const auth = { Authorization: `Bearer ${SECRET}` }
const send = (path: string, body: unknown, headers: Record<string, string> = {}, on = env) =>
  call(path, { method: 'POST', headers: { ...auth, ...headers }, body: JSON.stringify(body) }, on)
const commands = () => JSON.parse(store.get('hq:commands') ?? '[]')

describe('제안·개선함 API (/api/proposals)', () => {
  it('인증 없이는 읽지도 쓰지도 못하고, 다른 사이트 Origin은 403이다', async () => {
    expect((await call('proposals')).status).toBe(401)
    expect((await call('proposals', { method: 'POST', body: JSON.stringify({ title: 'x' }) })).status).toBe(401)
    expect((await send('proposals', { title: 'x' }, { Origin: 'https://evil.example' })).status).toBe(403)
    expect(store.size).toBe(0)
  })

  it('KV가 비어 있으면 실제 현황 기반 초기 시드 4건과 요약을 돌려주고 아무것도 쓰지 않는다', async () => {
    const response = await call('proposals', { headers: auth })
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.proposals).toHaveLength(4)
    expect(body.proposals.map((p: { id: string }) => p.id)).toEqual(['seed-private-repo', 'seed-instant-trigger', 'seed-anti-ai-video', 'seed-aside-oauth'])
    expect(body.summary).toBe('제안 3 · 채택 0 · 보류 0 · 완료 1')
    expect(body.counts).toEqual({ 제안: 3, 채택: 0, 보류: 0, 완료: 1 })
    expect(store.has(PROPOSALS_KEY)).toBe(false)
  })

  it('30일 로그인 쿠키로도 읽는다', async () => {
    const { value } = await signSession(SECRET, Date.now())
    const response = await call('proposals', { headers: { Cookie: `hq_session=${value}` } })
    expect(response.status).toBe(200)
    expect((await response.json()).proposals).toHaveLength(4)
  })

  it('채택·보류·완료로 1탭 전환하면 KV에 저장하고 갱신 시각을 남긴다', async () => {
    const response = await send('proposals', { id: 'seed-private-repo', status: '채택' })
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.proposal).toMatchObject({ id: 'seed-private-repo', status: '채택', cost: '0원' })
    expect(body.summary).toBe('제안 2 · 채택 1 · 보류 0 · 완료 1')
    const saved = JSON.parse(store.get(PROPOSALS_KEY)!)
    expect(saved).toHaveLength(4)
    expect(saved.find((p: { id: string }) => p.id === 'seed-private-repo').status).toBe('채택')

    await send('proposals', { id: 'seed-private-repo', status: '보류' })
    await send('proposals', { id: 'seed-private-repo', status: '완료' })
    const done = await (await call('proposals', { headers: auth })).json()
    expect(done.summary).toBe('제안 2 · 채택 0 · 보류 0 · 완료 2')
  })

  it('새 제안을 수동으로 더하면 0원·제안 상태로 맨 뒤에 붙고, 40건을 넘으면 오래된 것부터 밀려난다', async () => {
    const response = await send('proposals', { title: '일정 화면에 다음 주 교대 미리보기', category: '조직', dept: '일정관리본부', impact: '보통', summary: '다음 주 근무를 한눈에 봅니다.' })
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.proposal).toMatchObject({ title: '일정 화면에 다음 주 교대 미리보기', category: '조직', dept: '일정관리본부', impact: '보통', cost: '0원', status: '제안' })
    expect(body.proposals).toHaveLength(5)

    for (let i = 0; i < 3; i++) {
      ip++
      await send('proposals', { title: `제안 ${i}` })
    }
    // 한도(분당 30회)에 걸리지 않게 저장소를 직접 채워 상한을 확인한다.
    const many = Array.from({ length: MAX_PROPOSALS + 5 }, (_, i) => ({ ...SEED_PROPOSALS[0], id: `p${i}`, title: `많은 제안 ${i}` }))
    store.set(PROPOSALS_KEY, JSON.stringify(many))
    ip++
    const ok = await (await call('proposals', { headers: auth })).json()
    expect(ok.proposals).toHaveLength(MAX_PROPOSALS)
    expect(ok.proposals[0].id).toBe('p5')
  })

  it('잘못된 요청은 400·404로 막는다', async () => {
    for (const [body, status, error] of [
      [{}, 400, 'missing_field'],
      [{ title: '  ' }, 400, 'missing_field'],
      [{ title: 'x', category: '없는분류' }, 400, 'invalid_category'],
      [{ title: 'x', impact: '매우높음' }, 400, 'invalid_impact'],
      [{ id: 'seed-private-repo', status: '없는상태' }, 400, 'invalid_status'],
      [{ id: 'nope', status: '채택' }, 404, 'not_found'],
      [{ id: 'seed-private-repo' }, 400, 'invalid_status'],
    ] as [unknown, number, string][]) {
      const response = await send('proposals', body)
      expect([response.status, (await response.json()).error], JSON.stringify(body)).toEqual([status, error])
    }
    expect(store.has(PROPOSALS_KEY)).toBe(false)
  })
})

describe('채팅 → 0원 즉시 실행 (배포 앱 헬스 체크)', () => {
  it('헬스 체크 의도를 잡고, 일반 지시·질문은 잡지 않는다', () => {
    for (const text of ['배포된 앱들 오류나 장애 있는지 점검해 줘', '헬스 체크 해줘', '배포 앱들 다 확인해 줘', '라이브 상태 확인', '서버 장애 있는지 확인해줘']) expect(isHealthCheck(text), text).toBe(true)
    for (const text of ['공모전 제안서 마감 점검해 줘', '오늘 뉴스 정리해', '버그 찾아서 보고해', '영상 만든거 보고해', '지금 뭐부터 할까?']) expect(isHealthCheck(text), text).toBe(false)
    expect(HEALTH_APPS).toHaveLength(9)
  })

  it('POST /api/chat은 배포 앱 9곳을 바로 확인해 "실행 완료 · 즉시 처리" 말풍선을 남기고 지시를 만들지 않는다', async () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    const response = await send('chat', { text: '배포된 앱들 오류나 장애 있는지 점검해 줘' })
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body).toMatchObject({ configured: true, ok: true, instruction: false, instant: true, reply: { role: 'secretary', kind: 'reply', via: 'instant' } })
    expect(body.reply.text).toMatch(/^실행 완료 · 즉시 처리 — 배포 앱 9곳 헬스 체크: 정상 9\/9 · 장애 0건 \(\d{4}-\d{2}-\d{2} \d{2}:\d{2} KST\)$/)
    expect(fetchMock).toHaveBeenCalledTimes(9)
    for (const [url, init] of fetchMock.mock.calls as unknown as [string, RequestInit][]) {
      const headers = init.headers as Record<string, string>
      expect([init.method, init.redirect, headers['User-Agent']]).toEqual(['HEAD', 'manual', 'beomyong-watcher/1.0'])
      expect(String(url)).toMatch(/^https:\/\//)
    }
    expect(commands()).toEqual([])
    const saved = JSON.parse(store.get(CHAT)!)
    expect(saved.map((m: { role: string; via?: string }) => [m.role, m.via ?? null])).toEqual([['user', null], ['secretary', 'instant']])
  })

  it('문제가 있는 앱은 이름과 상태를 정직하게 적는다', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => new Response(null, { status: String(url).includes('ironfront') ? 503 : 200 })),
    )
    const { reply } = await (await send('chat', { text: '헬스 체크 해줘' })).json()
    expect(reply.text).toContain('정상 8/9 · 문제 IRONFRONT HTTP 503')
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new Error('down'))))
    const failed = await (await send('chat', { text: '헬스 체크 해줘' })).json()
    expect(failed.reply.text).toContain('정상 0/9 · 문제')
    expect(failed.reply.text).toContain('응답 없음')
    expect(healthSummary([{ name: 'A', status: 0, ok: false }], Date.parse('2026-12-27T08:00:00Z'))).toContain('정상 0/1 · 문제 A 응답 없음 (2026-12-27 17:00 KST)')
  })

  it('지시로 보내기를 켜면 헬스 체크 같은 말도 지시로 접수하고, 15분 자동 수거 대기를 정직하게 적는다', async () => {
    const response = await send('chat', { text: '배포된 앱들 점검해 줘', instruct: true })
    const body = await response.json()
    expect(body).toMatchObject({ instruction: true, trigger: 'queue', reply: { kind: 'instruct', text: '지시 접수됨 · 개발본부 · 15분 자동 수거 대기' } })
  })

  it('채팅 컨텍스트에 제안 건수·AI 연결·검수실 대기·대기 지시를 넣고, 규칙 기반 답에도 반영한다', async () => {
    const one = fakeD1()
    one.sqlite.exec(
      "CREATE TABLE items (key TEXT PRIMARY KEY, value TEXT, rev INTEGER NOT NULL) WITHOUT ROWID; CREATE TABLE agents (id TEXT PRIMARY KEY, hash TEXT NOT NULL, seen TEXT);" +
        "INSERT INTO agents (id, hash, seen) VALUES ('pickle', 'h', '2026-12-27T08:00:00.000Z'), ('dots', 'h', '2026-12-27T07:50:00.000Z');" +
        "INSERT INTO items (key, value, rev) VALUES ('request:r1', '{\"id\":\"r1\",\"name\":\"새 검수\",\"division\":\"dev\",\"note\":\"\"}', 1);",
    )
    const withDb: Env = { ...env, HQ_DB: one.db }
    const now = Date.parse('2026-12-27T08:10:00.000Z')
    vi.spyOn(Date, 'now').mockReturnValue(now)
    try {
      store.set('hq:state', JSON.stringify({ updatedAt: '2026-12-27T00:00:00.000Z', active: [{ id: 'a', name: '알파', division: 'dev', status: 'active' }], done: [], deadlines: [], tokens: '62%' }))
      const run = vi.fn(async () => ({ choices: [{ message: { content: '현황을 확인했습니다.' } }] }))
      const body = await (await send('chat', { text: '지금 제안·개선함 현황 알려 줘' }, {}, { ...withDb, AI: { run } })).json()
      expect(body.reply.via).toBe('ai')
      const prompt = JSON.stringify(run.mock.calls)
      expect(prompt).toContain('제안·개선함: 제안 3 · 채택 0 · 보류 0 · 완료 1')
      expect(prompt).toContain('AI 연결: 피클 연결(10분 전) · 클로드 듀엣 신호 없음 · 뮤즈 신호 없음 · GPT 닷츠 연결(20분 전) · 어사이드 미연결')
      expect(prompt).toContain('검수실 대기: 7건')

      const rule = await (await send('chat', { text: '제안·개선함 현황 알려 줘' }, {}, withDb)).json()
      expect(rule.reply).toMatchObject({ kind: 'reply', via: 'rule' })
      expect(rule.reply.text).toContain('제안·개선함: 제안 3 · 채택 0 · 보류 0 · 완료 1')
      expect(rule.reply.text).toContain('AI 연결: 피클 연결(10분 전)')
      expect(rule.reply.text).toContain('검수실 대기 7건')
    } finally {
      vi.mocked(Date.now).mockRestore?.()
    }
  })

  it('AI 상태 한 줄은 15분이 지난 하트비트를 끊김으로 적는다', () => {
    const now = Date.parse('2026-12-27T08:20:00.000Z')
    expect(aiStatusLine([{ id: 'pickle', seen: '2026-12-27T08:10:00.000Z' }], now)).toBe('피클 연결(10분 전) · 클로드 듀엣 신호 없음 · 뮤즈 신호 없음 · GPT 닷츠 미연결 · 어사이드 미연결')
    expect(aiStatusLine([{ id: 'claude', seen: '2026-12-27T08:00:00.000Z' }], now)).toContain('클로드 듀엣 신호 끊김(20분 전)')
  })
})
