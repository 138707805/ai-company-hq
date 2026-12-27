// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { CHAT, onRequest, signSession, type Env } from './hq'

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

const call = (init: RequestInit = {}, on = env, path = 'chat') =>
  onRequest({ request: new Request(`${ORIGIN}/api/${path}`, { ...init, headers: { 'CF-Connecting-IP': `192.0.2.${ip}`, ...init.headers } }), env: on })
const auth = { Authorization: `Bearer ${SECRET}` }
const get = (headers: Record<string, string> = auth, on = env) => call({ headers }, on)
const send = (body: unknown, headers: Record<string, string> = {}, on = env) =>
  call({ method: 'POST', headers: { ...auth, ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) }, on)
const chat = (): Record<string, unknown>[] => JSON.parse(store.get(CHAT) ?? '[]')
const commands = (): Record<string, unknown>[] => JSON.parse(store.get('hq:commands') ?? '[]')

describe('GET /api/chat', () => {
  it('KV가 없으면 토큰과 상관없이 configured: false를 200으로 돌려준다', async () => {
    const response = await get({}, { CEO_TOKEN: SECRET })
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ configured: false })
  })

  it('인증 없이 부르면 401이고 저장된 대화를 주지 않는다', async () => {
    store.set(CHAT, JSON.stringify([{ id: 'm1', at: new Date().toISOString(), role: 'user', kind: 'question', text: '비밀 질문' }]))
    for (const Authorization of ['', 'Bearer wrong', 'Basic x']) expect((await get({ Authorization })).status).toBe(401)
    expect((await get({})).status).toBe(401)
  })

  it('30일 로그인 쿠키로도 읽는다', async () => {
    const { value } = await signSession(SECRET, Date.now())
    const response = await get({ Cookie: `hq_session=${value}` })
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ configured: true, messages: [] })
  })

  it('저장된 대화에서 형식이 맞는 최근 60건만 오래된 순으로 준다', async () => {
    const at = String(Date.parse('2026-12-27T05:00:00Z'))
    const many = Array.from({ length: 70 }, (_, i) => ({ id: `m${i}`, at: new Date(Number(at) + i * 1000).toISOString(), role: i % 2 ? 'secretary' : 'user', kind: i % 2 ? 'reply' : 'question', text: `글 ${i}` }))
    store.set(CHAT, JSON.stringify([...many, null, { id: 'bad' }, { id: 'x', at: '언젠가', role: 'user', kind: 'question', text: 'x' }, { id: 'y', at: new Date().toISOString(), role: 'system', kind: 'question', text: 'x' }]))
    const { messages } = await (await get()).json()
    expect(messages).toHaveLength(60)
    expect([messages[0].id, messages.at(-1).id]).toEqual(['m10', 'm69'])
  })

  it('깨진 값은 빈 대화로 본다', async () => {
    store.set(CHAT, '{')
    expect(await (await get()).json()).toEqual({ configured: true, messages: [] })
  })
})

describe('POST /api/chat — 문', () => {
  it('KV 없음·인증·오리진·메서드·횟수·형식을 /api/ask와 똑같이 본다', async () => {
    expect(await (await send({ text: '안녕' }, {}, { CEO_TOKEN: SECRET })).json()).toEqual({ configured: false })
    expect((await send({ text: '안녕' }, { Authorization: '' })).status).toBe(401)
    expect((await send({ text: '안녕' }, { Origin: 'https://evil.example' })).status).toBe(403)
    const notAllowed = await call({ method: 'DELETE', headers: auth })
    expect([notAllowed.status, notAllowed.headers.get('Allow')]).toEqual([405, 'GET, POST'])
    for (const [body, status, error] of [
      ['{', 400, 'invalid_json'],
      [{}, 400, 'missing_field'],
      [{ text: '   ' }, 400, 'missing_field'],
      [{ text: 1 }, 400, 'missing_field'],
      [{ text: '가'.repeat(2001) }, 400, 'text_too_long'],
      [{ text: '안녕', instruct: 'yes' }, 400, 'invalid_instruct'],
      [{ text: 'a'.repeat(33 * 1024) }, 413, 'body_too_large'],
      [{ text: `내 토큰은 ${SECRET}` }, 400, 'secret_in_body'],
    ] as [unknown, number, string][]) {
      const response = await send(body)
      expect([response.status, await response.json()], JSON.stringify(body).slice(0, 30)).toEqual([status, { error }])
    }
    expect(store.size).toBe(0)
    for (let i = 0; i < 30; i++) await send('{')
    expect((await send({ text: '안녕' })).status).toBe(429)
  })
})

describe('POST /api/chat — 실행 지시 접수', () => {
  it.each([
    ['공모전 제안서 마감 점검해 줘', 'contest'],
    ['오늘 뉴스 정리해', 'intel'],
    ['버그 찾아서 보고해', 'dev'],
  ])('실행 말투 "%s"는 hq:commands에 queued 지시를 넣고 접수 말풍선을 남긴다 (담당 %s)', async (text, division) => {
    const response = await send({ text })
    expect(response.status).toBe(200)
    const body = await response.json()
    const [saved] = commands()
    expect(saved).toEqual({ id: body.commandId, at: expect.stringMatching(/Z$/), action: 'instruct', status: 'queued', projectId: '', name: '', division, tool: expect.any(String), text })
    expect(body).toMatchObject({ configured: true, ok: true, instruction: true, division, reply: { role: 'secretary', kind: 'instruct', commandId: body.commandId, text: `지시 접수됨 · ${division === 'contest' ? '공모전·전략본부' : division === 'intel' ? '정보본부' : '개발본부'} · 15분 자동 수거 대기` } })
    expect(chat().map((m) => [m.role, m.kind, m.commandId ?? null])).toEqual([['user', 'question', null], ['secretary', 'instruct', body.commandId]])
    expect(chat()[1].text).toBe(body.reply.text)
  })

  it('지시로 보내기를 켜면 말투와 상관없이 지시로 접수한다', async () => {
    const response = await send({ text: '이번 주 우주 발사 일정', instruct: true })
    const body = await response.json()
    expect(body.instruction).toBe(true)
    expect(commands()).toHaveLength(1)
    expect(commands()[0]).toMatchObject({ action: 'instruct', status: 'queued', text: '이번 주 우주 발사 일정' })
    expect(body.reply.text).toMatch(/^지시 접수됨 · .+ · 15분 자동 수거 대기$/)
  })

  it('접수한 지시는 GET /api/commands에서도 지시로 보인다', async () => {
    const { commandId } = await (await send({ text: '일정 관리 점검해 줘' })).json()
    const list = await (await call({ headers: auth }, env, 'commands?action=instruct&limit=10')).json()
    expect(list.commands).toEqual([expect.objectContaining({ id: commandId, action: 'instruct', status: 'queued', text: '일정 관리 점검해 줘', division: 'schedule' })])
  })
})

describe('POST /api/chat — 절대 금지', () => {
  it.each(['카드 결제해 줘', '전화 걸어서 확인해 줘', '그 메일 보내 줘', '오래된 파일 삭제해', '공모전 최종 제출해', '유튜브에 업로드해'])(
    '"%s"는 결제·전화·발송·삭제·최종 제출로 보고 실행하지 않되, 지시로 보내기를 켜지 않아도 보류 지시로 남긴다',
    async (text) => {
      const put = vi.spyOn(env.HQ_KV!, 'put')
      const response = await send({ text })
      expect(response.status).toBe(200)
      const body = await response.json()
      expect(body).toMatchObject({ instruction: true, status: 'blocked', reply: { role: 'secretary', kind: 'approval', commandId: body.commandId } })
      expect(body.reply.text).toContain('보류로 접수됨')
      expect(body.reply.text).toContain('아직 아무것도 실행하지 않았습니다')
      expect(body.reply.text).toContain('결제·전화·외부 발송·삭제·최종 제출')
      expect(commands()).toEqual([expect.objectContaining({ id: body.commandId, action: 'instruct', status: 'blocked', text, note: expect.stringContaining('보류로 접수됨') })])
      expect(put.mock.calls.map(([key]) => key)).toContain(CHAT)
      expect(chat().map((m) => m.kind)).toEqual(['question', 'approval'])
    },
  )

  it('위험 낱말이 든 질문은 남기지 않고 안내만 하며, 지시로 보내기를 켜면 보류로 남긴다', async () => {
    const text = '이번 달 결제 내역 어때?'
    expect(await (await send({ text })).json()).toMatchObject({ instruction: false, reply: { kind: 'approval', text: expect.stringContaining('지시로 남기지 않았습니다') } })
    expect(commands()).toEqual([])
    await send({ text, instruct: true })
    expect(commands()).toEqual([expect.objectContaining({ status: 'blocked', text })])
  })
})

describe('POST /api/chat — 즉석 응대', () => {
  const GEMMA = '@cf/google/gemma-4-26b-a4b-it'
  const chatReply = (content: string) => ({ choices: [{ message: { content } }] })
  const run = vi.fn<(model: string, input: object) => Promise<unknown>>()
  const withAi = () => ({ ...env, AI: { run } })

  beforeEach(() => {
    run.mockReset()
    store.set('hq:state', JSON.stringify({ updatedAt: '2026-12-27T00:00:00.000Z', active: [{ id: 'a', name: '알파', division: 'dev', status: 'active', progress: 45 }, { id: 'b', name: '베타', division: 'dev', status: 'review', progress: 80 }], done: [], deadlines: [{ id: 'd', name: '먼 공모전', deadline: '2099-01-05T10:00' }], tokens: '62%' }))
    store.set('hq:commands', JSON.stringify([{ id: 'c1', at: '2026-12-27T01:00:00.000Z', action: 'instruct', status: 'queued', text: '오래된 지시', division: 'dev' }, { id: 'c2', at: '2026-12-27T02:00:00.000Z', action: 'instruct', status: 'done', text: '끝난 지시', division: 'intel', note: '[정보본부] 결과' }]))
  })

  it('Workers AI가 답하면 짧게 다듬은 한국어 응대와 모델 이름을 남긴다', async () => {
    run.mockResolvedValue(chatReply('베타 결재가 먼저입니다.\n둘째 줄\n셋째 줄\n넷째 줄'))
    const body = await (await send({ text: '지금 뭐부터 할까?' }, {}, withAi())).json()
    expect(body).toMatchObject({ configured: true, ok: true, instruction: false, reply: { role: 'secretary', kind: 'reply', via: 'ai', model: GEMMA, text: '베타 결재가 먼저입니다.\n둘째 줄\n셋째 줄' } })
    expect(run).toHaveBeenCalledOnce()
    const prompt = JSON.stringify(run.mock.calls)
    for (const part of ['알파', '베타', '먼 공모전', '62%', '지시: 대기 1 · 진행 중 0 · 완료 1 · 보류 0', '지금 뭐부터 할까?', '오래된 지시', '정보본부']) expect(prompt).toContain(part)
    expect(prompt).not.toContain(SECRET)
    expect(chat().map((m) => [m.role, m.kind, m.via ?? null])).toEqual([['user', 'question', null], ['secretary', 'reply', 'ai']])
    expect(commands()).toHaveLength(2) // 질문은 지시를 만들지 않는다.
  })

  it.each([
    ['AI 바인딩이 없으면', () => env],
    ['무료 모델이 모두 실패하면', () => (run.mockRejectedValue(new Error(`한도 초과 ${SECRET}`)), withAi())],
  ])('%s 규칙 기반 요약으로 폴백하고 그렇다고 밝힌다', async (_, on) => {
    const response = await send({ text: '오늘 현황 알려 줘' }, {}, on())
    expect(response.status).toBe(200)
    const { reply } = await response.json()
    expect(reply).toMatchObject({ role: 'secretary', kind: 'reply', via: 'rule' })
    expect(reply.text).toContain('규칙 기반 요약입니다(Workers AI 미사용)')
    expect(reply.text).toContain('지시 대기 1건 · 진행 중 0건 · 완료 1건')
    expect(reply.text).toContain('진행 중 2건(검수·승인 대기 1건), 완료 0건입니다. 토큰 잔여량: 62%')
    expect(reply.text).not.toContain(SECRET)
    expect(reply.model).toBeUndefined()
  })

  it('규칙 기반 응답은 부서 이름을 물으면 그 부서의 역할을 함께 적는다', async () => {
    const { reply } = await (await send({ text: '공모전·전략본부는 무슨 일 해?', instruct: false })).json()
    expect(reply.via).toBe('rule')
    expect(reply.text).toContain('공모전·전략본부: ')
    expect(reply.text.split('\n')).toHaveLength(3)
  })

  it('동기화한 현황이 없어도 정직하게 그렇다고 답한다', async () => {
    store.delete('hq:state')
    const { reply } = await (await send({ text: '지금 어때?' })).json()
    expect(reply.text).toContain('아직 동기화한 현황이 없습니다')
  })

  it('8초 안에 답이 없으면 기다리지 않고 규칙 기반 요약을 준다', async () => {
    const wait = setTimeout
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      run.mockReturnValue(new Promise(() => {}))
      let done = false
      const answered = send({ text: '지금 어때?' }, {}, withAi()).then((r) => ((done = true), r))
      while (!run.mock.calls.length) await new Promise((resolve) => wait(resolve))
      await vi.advanceTimersByTimeAsync(7999)
      expect(done).toBe(false)
      await vi.advanceTimersByTimeAsync(1)
      expect((await (await answered).json()).reply).toMatchObject({ kind: 'reply', via: 'rule' })
    } finally {
      vi.useRealTimers()
    }
  })

  it('대화 기록은 최근 60건만 남긴다', async () => {
    for (let i = 0; i < 32; i++) {
      ip++ // 분당 한도(30회)에 걸리지 않게 요청마다 다른 주소로 보낸다.
      await send({ text: `질문 ${i}` })
    }
    const saved = chat()
    expect(saved).toHaveLength(60)
    expect(saved[0].text).toBe('질문 2')
    expect(saved.at(-1)).toMatchObject({ kind: 'reply', via: 'rule' })
  })
})
