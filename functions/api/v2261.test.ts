// @vitest-environment node
// v2.26.1 긴급 명령(priority: urgent): 즉시 1차 접수·분류 · 대기열 최상단 정렬 · 긴급 배지 · BY 푸시 즉시 시도 · 빨강은 blocked 보류 유지.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { toBase64Url } from '../../src/webpush'
import { onRequest, type Env } from './hq'

const ORIGIN = 'https://hq.example'
const SECRET = 'test-only-value'
let store: Map<string, string>
let env: Env
let ip = 0
let vapid: Pick<Env, 'VAPID_PUBLIC_KEY' | 'VAPID_PRIVATE_KEY' | 'VAPID_SUBJECT'>
let keys: { p256dh: string; auth: string }

beforeAll(async () => {
  const pair = async () => (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair
  const raw = async (key: CryptoKey) => toBase64Url(new Uint8Array(await crypto.subtle.exportKey('raw', key)))
  const [server, client] = [await pair(), await pair()]
  vapid = { VAPID_PUBLIC_KEY: await raw(server.publicKey), VAPID_PRIVATE_KEY: (await crypto.subtle.exportKey('jwk', server.privateKey)).d, VAPID_SUBJECT: 'https://hq.example' }
  keys = { p256dh: await raw(client.publicKey), auth: toBase64Url(new Uint8Array(16)) }
})
beforeEach(() => {
  store = new Map()
  env = { CEO_TOKEN: SECRET, HQ_KV: { get: async (key) => store.get(key) ?? null, put: async (key, value) => void store.set(key, value) } }
  ip++
})
afterEach(() => void vi.unstubAllGlobals())

const call = (path: string, init: RequestInit = {}, on = env) =>
  onRequest({ request: new Request(`${ORIGIN}/api/${path}`, { ...init, headers: { 'CF-Connecting-IP': `192.0.2.${ip}`, ...init.headers } }), env: on })
const post = (path: string, body: unknown, on = env) =>
  call(path, { method: 'POST', headers: { Authorization: `Bearer ${SECRET}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }, on)
const get = (path: string, on = env) => call(path, { headers: { Authorization: `Bearer ${SECRET}` } }, on)
const commands = (): Record<string, unknown>[] => JSON.parse(store.get('hq:commands') ?? '[]')
const logs = (): Record<string, unknown>[] => JSON.parse(store.get('hq:autonomy:logs') ?? '[]')

describe('v2.26.1 POST /api/command priority: urgent', () => {
  it('priority는 urgent·normal만 받고, 모르는 값은 400 invalid_priority이며 아무것도 저장하지 않는다', async () => {
    const wrong = await post('command', { action: 'instruct', text: '요약해 줘', priority: 'high' })
    expect([wrong.status, await wrong.json()]).toEqual([400, { error: 'invalid_priority' }])
    expect(store.size).toBe(0)
  })

  it('긴급 초록 지시: 0원 규칙 분류(provider rule)로 즉시 1차 접수하고 priority·note·autonomy·감사 로그를 남긴다', async () => {
    const response = await post('command', { action: 'instruct', division: 'dev', tool: 't', text: '오늘 뉴스 정리해 줘', priority: 'urgent' })
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body).toMatchObject({
      configured: true, ok: true, priority: 'urgent', status: 'queued',
      triage: { tier: 'green', label: '자동 실행', provider: 'rule', reason: '요약·정리(정리) 규칙' },
    })
    const [saved] = commands()
    expect(saved).toMatchObject({ id: body.id, action: 'instruct', status: 'queued', priority: 'urgent', text: '오늘 뉴스 정리해 줘' })
    expect(String(saved.note)).toMatch(/^\[긴급\] \[자동 실행\] 왜 요약·정리/)
    expect(saved.autonomy).toMatchObject({ tier: 'green', source: 'manual', provider: 'rule' })
    // 판단 감사 로그에 실제 기록으로 남는다.
    expect(logs()).toHaveLength(1)
    expect(logs()[0]).toMatchObject({ commandId: body.id, actor: 'ceo', tier: 'green', source: 'manual', provider: 'rule', commandPreview: '오늘 뉴스 정리해 줘' })
    // GET /api/commands도 priority를 돌려주고, 긴급이 아니면 priority 칸이 없다.
    await post('command', { action: 'instruct', division: 'dev', tool: 't', text: '보통 지시' })
    const json = await (await get('commands?limit=10')).json()
    expect(json.commands[0]).toMatchObject({ priority: 'urgent', id: body.id })
    expect(json.commands[1].priority).toBeUndefined()
    // pending=1(감시기)에도 긴급이 그대로 있다.
    const pending = await (await get('commands?pending=1&action=instruct')).json()
    expect(pending.commands.map((c: { id: string }) => c.id)).toEqual([body.id, expect.any(String)])
  })

  it('긴급 노랑 지시: 준비 후 1탭 대기로 분류하고 queued를 유지한다', async () => {
    const body = await (await post('command', { action: 'instruct', text: 'PR #10 머지해 줘', priority: 'urgent' })).json()
    expect(body).toMatchObject({ priority: 'urgent', status: 'queued', triage: { tier: 'yellow', label: '준비 후 1탭 대기', provider: 'rule' } })
    expect(commands()[0]).toMatchObject({ status: 'queued', priority: 'urgent' })
  })

  it('긴급 빨강 지시: AI를 부르지 않고(provider rule·draft 없음) 무조건 blocked 보류로 둔다', async () => {
    const run = vi.fn(() => { throw new Error('AI must not be called for red') })
    const on: Env = { ...env, AI: { run } }
    const body = await (await post('command', { action: 'instruct', text: '카드 결제해 줘', priority: 'urgent' }, on)).json()
    expect(body).toMatchObject({ priority: 'urgent', status: 'blocked', triage: { tier: 'red', label: '무조건 보류', provider: 'rule' } })
    expect(body.triage.draft).toBeUndefined()
    expect(run).not.toHaveBeenCalled()
    const [saved] = commands()
    expect(saved).toMatchObject({ status: 'blocked', priority: 'urgent' })
    expect(String(saved.note)).toMatch(/^\[긴급\] \[무조건 보류\]/)
    expect(logs()[0]).toMatchObject({ tier: 'red', provider: 'rule', decision: '무조건 보류' })
  })

  it('긴급 명령은 대기열 맨 앞으로 정렬한다 — 미종료 긴급만 위로, 완료·취소된 긴급은 제자리(최신순)', async () => {
    const row = (id: string, at: string, status: string, extra: object = {}) => ({ id, at, action: 'instruct', status, text: id, projectId: '', name: '', division: 'dev', tool: 't', ...extra })
    store.set('hq:commands', JSON.stringify([
      row('n1', '2026-12-28T01:00:00.000Z', 'queued'),
      row('u1', '2026-12-28T01:01:00.000Z', 'queued', { priority: 'urgent' }),
      row('n2', '2026-12-28T01:02:00.000Z', 'queued'),
      row('u2', '2026-12-28T01:03:00.000Z', 'done', { priority: 'urgent' }),
      row('n3', '2026-12-28T01:04:00.000Z', 'queued'),
      row('u3', '2026-12-28T01:05:00.000Z', 'cancelled', { priority: 'urgent' }),
    ]))
    const json = await (await get('commands?limit=10')).json()
    // 최신순 [u3, n3, u2, n2, u1, n1]에서 미종료 긴급 u1만 맨 앞으로: [u1, u3, n3, u2, n2, n1]
    expect(json.commands.map((c: { id: string }) => c.id)).toEqual(['u1', 'u3', 'n3', 'u2', 'n2', 'n1'])
    expect(json.commands[0].priority).toBe('urgent')
    expect(json.commands.find((c: { id: string }) => c.id === 'n3').priority).toBeUndefined()
  })

  it('긴급 명령은 BY 푸시를 즉시 시도한다(구독 기기의 푸시 주소로 한 번 보내고 응답은 그대로 성공)', async () => {
    const sent = vi.fn(async (_url: string, _init?: RequestInit) => new Response(null, { status: 201 }))
    vi.stubGlobal('fetch', sent)
    const on: Env = { ...env, ...vapid }
    store.set('hq:push:subs', JSON.stringify([{ endpoint: 'https://fcm.googleapis.com/fcm/send/urgent-1', keys, addedAt: new Date().toISOString(), updatedAt: new Date().toISOString() }]))
    const response = await post('command', { action: 'instruct', text: '오늘 뉴스 정리해 줘', priority: 'urgent' }, on)
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body).toMatchObject({ configured: true, ok: true, priority: 'urgent' })
    expect(sent).toHaveBeenCalledTimes(1)
    expect(String(sent.mock.calls[0][0])).toBe('https://fcm.googleapis.com/fcm/send/urgent-1')
    expect(JSON.stringify(body)).not.toContain(SECRET)
  })

  it('긴급이 아닌 지시 응답과 저장 모양은 그대로다(priority·triage 없음)', async () => {
    const response = await post('command', { action: 'instruct', projectId: 'p', name: 'P', division: 'dev', tool: 't', text: '버그 고쳐줘' })
    const { id, ...rest } = await response.json()
    expect(rest).toEqual({ configured: true, ok: true })
    expect(commands()).toEqual([{ id, at: expect.any(String), action: 'instruct', status: 'queued', projectId: 'p', name: 'P', division: 'dev', tool: 't', text: '버그 고쳐줘' }])
    expect(logs()).toEqual([])
  })
})

describe('v2.26.1 POST /api/chat priority: urgent', () => {
  const chatLog = (): Record<string, unknown>[] => JSON.parse(store.get('hq:chat') ?? '[]')

  it('priority가 이상하면 400 invalid_priority이고 아무것도 저장하지 않는다', async () => {
    const response = await post('chat', { text: '안녕', priority: 'now' })
    expect([response.status, await response.json()]).toEqual([400, { error: 'invalid_priority' }])
    expect(store.size).toBe(0)
  })

  it('긴급 실행 지시: priority: urgent로 저장하고 즉시 1차 분류·긴급 말풍선을 남기며 상단 우선 정렬된다', async () => {
    const response = await post('chat', { text: '오늘 뉴스 정리해', priority: 'urgent' })
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body).toMatchObject({
      configured: true, ok: true, instruction: true, priority: 'urgent', status: 'queued',
      triage: { tier: 'green', label: '자동 실행', provider: 'rule' },
    })
    expect(body.reply.kind).toBe('instruct')
    expect(body.reply.text).toMatch(/^\[긴급\] 접수됨 · .*1차 분류 자동 실행 \(요약·정리\(정리\) 규칙\) · 상단 우선 정렬 · 15분 주기 본체 수거 대기$/)
    const [saved] = commands()
    expect(saved).toMatchObject({ id: body.commandId, action: 'instruct', status: 'queued', priority: 'urgent', text: '오늘 뉴스 정리해' })
    expect(String(saved.note)).toMatch(/^\[긴급\] \[자동 실행\]/)
    expect(logs()).toHaveLength(1)
    expect(chatLog().map((m) => [m.role, m.kind, m.commandId ?? null])).toEqual([['user', 'question', body.commandId], ['secretary', 'instruct', body.commandId]])
    // 목록 맨 앞
    await post('chat', { text: '보통 지시 정리해' })
    const json = await (await get('commands?limit=10')).json()
    expect(json.commands[0]).toMatchObject({ id: body.commandId, priority: 'urgent' })
  })

  it('긴급이라도 위험 지시는 blocked 보류 그대로 유지한다(카드 결제)', async () => {
    const body = await (await post('chat', { text: '카드 결제해 줘', instruct: true, priority: 'urgent' })).json()
    expect(body).toMatchObject({ instruction: true, priority: 'urgent', status: 'blocked', triage: { tier: 'red', label: '무조건 보류' } })
    expect(body.reply.kind).toBe('approval')
    expect(body.reply.text).toContain('보류로 접수됨')
    const [saved] = commands()
    expect(saved).toMatchObject({ status: 'blocked', priority: 'urgent' })
  })

  it('긴급이 아닌 채팅 지시는 priority 칸 없이 그대로다', async () => {
    const body = await (await post('chat', { text: '오늘 뉴스 정리해' })).json()
    expect(body).toMatchObject({ instruction: true, status: 'queued' })
    expect(body.priority).toBeUndefined()
    expect(body.triage).toBeUndefined()
    expect(commands()[0].priority).toBeUndefined()
    expect(logs()).toEqual([])
  })
})
