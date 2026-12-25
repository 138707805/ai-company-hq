// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Change, LiveReply } from '../../src/live'
import { WATCHED } from '../../src/live'
import { fakeD1 } from '../../src/test-d1'
import { onRequest as github } from './github'
import { onRequest as rest } from './hq'
import { onRequest as live, type LiveEnv } from './live'

const ORIGIN = 'https://hq.example'
const TOKEN = 'test-only-value'
const HOOK = 'test-only-hook'
let env: LiveEnv
let sqlite: ReturnType<typeof fakeD1>['sqlite']
let probes: string[]
let ip = 0

beforeEach(() => {
  const d1 = fakeD1()
  sqlite = d1.sqlite
  env = { CEO_TOKEN: TOKEN, GITHUB_WEBHOOK_SECRET: HOOK, HQ_DB: d1.db, HQ_KV: { get: async () => null, put: async () => {} } }
  probes = []
  vi.stubGlobal('fetch', async (url: string) => {
    probes.push(url)
    if (url === WATCHED[0].live) throw new TypeError('down')
    return new Response(null, { status: url === WATCHED[1].live ? 503 : 200 })
  })
  ip++
})

const post = (body: unknown, token = TOKEN, on = env) =>
  live({ request: new Request(`${ORIGIN}/api/live`, { method: 'POST', headers: { 'CF-Connecting-IP': `198.51.100.${ip}`, Authorization: `Bearer ${token}` }, body: JSON.stringify(body) }), env: on })
const sync = async (since: number, changes: Change[] = []): Promise<LiveReply> => {
  const response = await post({ since, changes })
  expect(response.status).toBe(200)
  return response.json()
}

async function hook(type: string, body: object, { secret = HOOK, id = crypto.randomUUID() as string, form = false } = {}) {
  const raw = form ? `payload=${encodeURIComponent(JSON.stringify(body))}` : JSON.stringify(body)
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const hex = [...new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(raw)))].map((b) => b.toString(16).padStart(2, '0')).join('')
  return github({ request: new Request(`${ORIGIN}/api/github`, { method: 'POST', headers: { 'X-GitHub-Event': type, 'X-GitHub-Delivery': id, 'X-Hub-Signature-256': `sha256=${hex}` }, body: raw }), env })
}
const repository = { name: 'demo', html_url: 'https://github.com/o/demo' }
const pull = (action: string, merged = false) => ({ action, number: 7, pull_request: { title: '첫 PR', merged, html_url: 'https://github.com/o/demo/pull/7' }, repository })

describe('POST /api/live', () => {
  it('토큰이 없거나 틀리면 읽지도 쓰지도 못한다', async () => {
    await sync(0, [['plan:secret-plan', 'true']])
    for (const token of ['', 'wrong']) {
      const response = await post({ since: 0, changes: [['plan:x', 'true']] }, token)
      expect(response.status).toBe(401)
      expect(await response.text()).not.toContain('secret-plan')
    }
    expect((await sync(0)).items).toEqual([['plan:secret-plan', 'true']])
  })

  it('인증 없이 읽는 주소에는 새 자료가 나오지 않는다', async () => {
    await sync(0, [['plan:secret-plan', 'true']])
    await hook('pull_request', { ...pull('opened'), repository: { ...repository, name: 'secret-repo' } })
    for (const path of ['state', 'osint', 'live', 'github']) {
      const serve = { live, github }[path] ?? rest
      expect(await (await serve({ request: new Request(`${ORIGIN}/api/${path}`), env })).text()).not.toMatch(/secret/)
    }
  })

  it('DB가 없으면 그렇다고 알리고, 형식이 틀리면 저장하지 않는다', async () => {
    expect(await (await post({ since: 0, changes: [] }, TOKEN, { ...env, HQ_DB: undefined })).json()).toEqual({ error: 'db_missing' })
    for (const body of [{}, { since: -1, changes: [] }, { since: 0.5, changes: [] }, { since: 0, changes: [['accounts:google', '{}']] }, { since: 0, changes: [['plan', 'true']] }, { since: 0, changes: [['plan:x', true]] }]) {
      expect((await post(body)).status).toBe(400)
    }
    expect(await sync(0)).toMatchObject({ rev: 0, items: [] })
  })

  it('바뀐 항목만 번호를 올려 돌려주고, 지운 것도 다른 기기에 알린다', async () => {
    const first = await sync(0, [['plan:a', 'true'], ['project:p', '{"status":"done"}']])
    expect(first).toMatchObject({ rev: 1, items: [['plan:a', 'true'], ['project:p', '{"status":"done"}']] })
    expect(await sync(1)).toMatchObject({ rev: 1, items: [] })
    expect(await sync(1, [['plan:a', null]])).toMatchObject({ rev: 2, items: [['plan:a', null]] })
    expect((await sync(0)).items).toEqual(expect.arrayContaining([['plan:a', null], ['project:p', '{"status":"done"}']]))
  })

  it('다른 기기가 먼저 바꾼 항목은 덮어쓰지 않고 서버 값을 돌려준다', async () => {
    await sync(0, [['project:p', '{"progress":1}']])
    await sync(1, [['project:p', '{"progress":2}']])
    const late = await sync(1, [['project:p', '{"progress":9}'], ['plan:new', 'true']])
    expect(late.items).toEqual(expect.arrayContaining([['project:p', '{"progress":2}'], ['plan:new', 'true']]))
    expect((await sync(late.rev, [['project:p', '{"progress":9}']])).items).toEqual([['project:p', '{"progress":9}']])
  })

  it('마지막 동기화 시각과 본부별 신선도를 함께 주고, KV를 읽지 못해도 나머지는 그대로 준다', async () => {
    expect(await sync(0)).toMatchObject({ rev: 0, updatedAt: null, freshness: { cost: { measured: '2026-12-25', updatedAt: null } } })
    const updatedAt = '2026-12-25T10:00:00.000Z'
    env.HQ_KV = { get: async () => JSON.stringify({ updatedAt }), put: async () => {} }
    const reply = await sync(0)
    expect([reply.updatedAt, reply.freshness.legal.updatedAt]).toEqual([updatedAt, updatedAt])
    expect(Object.keys(reply)).toEqual(expect.arrayContaining(['rev', 'at', 'items', 'events', 'agents', 'checks', 'acting', 'auto', 'transitions']))
    env.HQ_KV = { get: () => Promise.reject(new Error('KV down')), put: async () => {} }
    expect(await sync(0)).toMatchObject({ rev: 0, updatedAt: null, acting: 'pickle' })
  })

  it('앱 접속은 10분에 한 번만 확인하고, 응답이 없으면 0으로 적는다', async () => {
    vi.useFakeTimers({ now: Date.parse('2026-12-25T12:00:00Z'), toFake: ['Date'] })
    const { checks } = await sync(0)
    expect(probes.toSorted()).toEqual(WATCHED.map((a) => a.live).toSorted())
    expect(checks.slice(0, 3).map((c) => c.status)).toEqual([0, 503, 200])
    vi.setSystemTime(Date.parse('2026-12-25T12:09:59Z'))
    expect((await sync(0)).checks).toHaveLength(WATCHED.length)
    expect(probes).toHaveLength(WATCHED.length)
    vi.setSystemTime(Date.parse('2026-12-25T12:10:01Z'))
    expect((await sync(0)).checks.every((c) => c.at === '2026-12-25T12:10:01.000Z')).toBe(true)
  })
})

describe('POST /api/github', () => {
  it('PR, 머지, 테스트, 배포를 받아 최근 것부터 준다', async () => {
    vi.useFakeTimers({ now: Date.parse('2026-12-25T12:00:00Z'), toFake: ['Date'] })
    const check = (name: string, conclusion: string, slug: string) => ({ action: 'completed', check_run: { name, conclusion, app: { slug }, html_url: 'https://github.com/o/demo/runs/1' }, repository })
    const sent: [string, object][] = [
      ['pull_request', pull('opened')],
      ['pull_request', pull('closed', true)],
      ['pull_request', pull('closed')],
      ['check_run', check('unit', 'failure', 'github-actions')],
      ['check_run', check('Cloudflare Pages', 'success', 'cloudflare-workers-and-pages')],
      ['deployment_status', { deployment_status: { state: 'success' }, deployment: { environment: 'Production' }, repository }],
    ]
    for (const [type, body] of sent) {
      expect(await (await hook(type, body)).json()).toEqual({ ok: true, saved: true })
      vi.advanceTimersByTime(1000)
    }
    const { events } = await sync(0)
    expect(events.map((e) => [e.kind, e.state, e.title])).toEqual([
      ['deploy', 'success', 'Production'],
      ['deploy', 'success', 'Cloudflare Pages'],
      ['test', 'failure', 'unit'],
      ['pr', 'closed', '#7 첫 PR'],
      ['merge', 'merged', '#7 첫 PR'],
      ['pr', 'open', '#7 첫 PR'],
    ])
    expect(events.at(-1)).toMatchObject({ repo: 'demo', at: '2026-12-25T12:00:00.000Z', url: 'https://github.com/o/demo/pull/7' })
  })

  it('서명이 틀리면 버리고, 같은 소식은 한 번만, 기본 형식(form)으로 와도 저장한다', async () => {
    expect((await hook('pull_request', pull('opened'), { secret: 'wrong' })).status).toBe(401)
    const plain = new Request(`${ORIGIN}/api/github`, { method: 'POST', headers: { 'X-GitHub-Event': 'pull_request' }, body: JSON.stringify(pull('opened')) })
    expect((await github({ request: plain, env })).status).toBe(401)
    await hook('pull_request', pull('opened'), { id: 'same' })
    await hook('pull_request', pull('opened'), { id: 'same' })
    await hook('pull_request', pull('reopened'), { form: true })
    expect((await sync(0)).events).toHaveLength(2)
  })

  it('관심 없는 소식과 GitHub이 아닌 링크는 저장하지 않고, 200건까지만 남긴다', async () => {
    const other: [string, object][] = [['ping', { zen: 'x' }], ['pull_request', pull('synchronize')], ['pull_request', { ...pull('opened'), pull_request: { title: 'x', html_url: 'javascript:alert(1)' } }], ['push', { repository }]]
    for (const [type, body] of other) expect(await (await hook(type, body)).json()).toEqual({ ok: true, saved: false })
    for (let i = 0; i < 205; i++) await hook('pull_request', pull('opened'))
    expect(sqlite.prepare('SELECT COUNT(*) AS n FROM events').all()).toEqual([expect.objectContaining({ n: 200 })])
    expect((await sync(0)).events).toHaveLength(10)
  })

  it('비밀값이나 DB가 없으면 받지 않는다', async () => {
    env.GITHUB_WEBHOOK_SECRET = undefined
    expect((await hook('pull_request', pull('opened'))).status).toBe(501)
  })
})
