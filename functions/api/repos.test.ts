// @vitest-environment node
// v2.25.1: GET /api/repos — HQ_KV(hq:repos:cache) 60분 캐시 · 마지막 성공 스냅샷 stale 폴백 · ?refresh=1 · 캐시가 없을 때만 rate_limited.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { onRequest, type Env } from './hq'
import { REPOS_CACHE_KEY } from '../../src/repos'

const ORIGIN = 'https://hq.example'
const SECRET = 'test-only-value'
const auth = { Authorization: `Bearer ${SECRET}` }
let store: Map<string, string>
let ttls: Map<string, number | undefined>
let env: Env
let ip = 0

beforeEach(() => {
  store = new Map()
  ttls = new Map()
  env = {
    CEO_TOKEN: SECRET,
    HQ_KV: {
      get: async (key) => store.get(key) ?? null,
      put: async (key, value, options) => {
        store.set(key, value)
        ttls.set(key, options?.expirationTtl)
      },
    },
  }
  ip++
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const call = (path: string, init: RequestInit = {}, on: Env = env) =>
  onRequest({ request: new Request(`${ORIGIN}/api/${path}`, { ...init, headers: { 'CF-Connecting-IP': `192.0.2.${ip}`, ...init.headers } }), env: on })

const repos = [
  { name: 'ai-company-hq', html_url: 'https://github.com/138707805/ai-company-hq', description: '비서실', language: 'TypeScript', archived: false, fork: false, pushed_at: new Date(Date.now() - 86_400_000).toISOString(), open_issues_count: 1, stargazers_count: 0 },
  { name: 'old', html_url: 'https://github.com/138707805/old', archived: true, pushed_at: new Date(Date.now() - 200 * 86_400_000).toISOString(), open_issues_count: 0 },
]
const prs = { items: [{ number: 8, title: '열린 PR', html_url: 'https://github.com/138707805/ai-company-hq/pull/8', repository_url: 'https://api.github.com/repos/138707805/ai-company-hq' }] }

const okFetch = () =>
  vi.fn(async (url: string, _init?: RequestInit) => (url.includes('/users/138707805/repos') ? Response.json(repos) : Response.json(prs)))
const rateLimitedFetch = (status = 403, reset = 1798400000) =>
  vi.fn(async () => new Response('{}', { status, headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(reset) } }))

/** 마지막 성공 스냅샷을 KV에 심는다. ageMs만큼 전에 받아 온 것으로 둔다. */
function seed(ageMs: number): { fetchedAt: number } {
  const fetchedAt = Date.now() - ageMs
  store.set(
    REPOS_CACHE_KEY,
    JSON.stringify({
      fetchedAt,
      ok: true,
      at: new Date(fetchedAt).toISOString(),
      owner: '138707805',
      cached: false,
      totals: { total: 2, active: 1, dormant: 0, archived: 1, openPrs: 1 },
      openPrs: [{ repo: 'ai-company-hq', number: 8, title: '열린 PR', url: 'https://github.com/138707805/ai-company-hq/pull/8' }],
      repos: [{ name: 'ai-company-hq', url: 'https://github.com/138707805/ai-company-hq', description: '비서실', language: 'TypeScript', archived: false, fork: false, pushedAt: new Date(fetchedAt - 86_400_000).toISOString(), openIssues: 1, openPrs: 1, stars: 0, state: '활성' }],
    }),
  )
  return { fetchedAt }
}

describe('GET /api/repos 캐시 (v2.25.1)', () => {
  it('60분 안의 캐시가 있으면 GitHub를 부르지 않고 cached:true, stale:false, updatedAt으로 즉시 돌려준다', async () => {
    const { fetchedAt } = seed(5 * 60_000)
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const res = await call('repos', { headers: auth })
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(fetchMock).not.toHaveBeenCalled()
    expect(body).toMatchObject({
      configured: true,
      ok: true,
      cached: true,
      stale: false,
      updatedAt: new Date(fetchedAt).toISOString(),
      totals: { total: 2, active: 1, dormant: 0, archived: 1, openPrs: 1 },
    })
    expect(body.repos.map((r: { name: string }) => r.name)).toEqual(['ai-company-hq'])
    expect(body.openPrs[0]).toMatchObject({ repo: 'ai-company-hq', number: 8 })

    // 59분이어도 아직 신선한 캐시다.
    seed(59 * 60_000)
    const near = await (await call('repos', { headers: auth })).json()
    expect(near.cached).toBe(true)
    expect(near.stale).toBe(false)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('캐시가 60분을 넘으면 GitHub를 다시 부르고, 성공하면 새 스냅샷으로 덮고 cached:false로 돌려준다', async () => {
    seed(61 * 60_000)
    const fetchMock = okFetch()
    vi.stubGlobal('fetch', fetchMock)
    const before = Date.now()
    const body = await (await call('repos', { headers: auth })).json()
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(body.ok).toBe(true)
    expect(body.cached).toBe(false)
    expect(body.stale).toBe(false)
    expect(body.updatedAt).toBe(body.at)
    expect(body.totals).toEqual({ total: 2, active: 1, dormant: 0, archived: 1, openPrs: 1 })
    const saved = JSON.parse(store.get(REPOS_CACHE_KEY)!)
    expect(saved.fetchedAt).toBeGreaterThanOrEqual(before)
    expect(saved.repos.map((r: { name: string }) => r.name)).toContain('ai-company-hq')
    expect(saved.repos.map((r: { name: string }) => r.name)).toContain('old')
    expect(saved.totals).toEqual(body.totals)
    // 한 번 성공한 스냅샷은 일주일 남겨 한도·장애 때 stale 폴백으로 쓴다.
    expect(ttls.get(REPOS_CACHE_KEY)).toBe(7 * 24 * 3600)
  })

  it('?refresh=1이면 60분 안의 캐시가 있어도 GitHub를 다시 부르고, 성공하면 cached:false로 새로 받는다', async () => {
    const { fetchedAt } = seed(5 * 60_000)
    const fetchMock = okFetch()
    vi.stubGlobal('fetch', fetchMock)
    const body = await (await call('repos?refresh=1', { headers: auth })).json()
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(body.ok).toBe(true)
    expect(body.cached).toBe(false)
    expect(body.stale).toBe(false)
    expect(Date.parse(body.updatedAt)).toBeGreaterThan(fetchedAt)
    expect(JSON.parse(store.get(REPOS_CACHE_KEY)!).fetchedAt).toBe(Date.parse(body.updatedAt))
  })

  it('403 한도 초과(remaining 0)로 답해도 이전 성공 캐시가 있으면 HTTP 200 stale:true, rateLimited:true, retryAt로 정직하게 보여 준다', async () => {
    const { fetchedAt } = seed(75 * 60_000)
    const fetchMock = rateLimitedFetch(403, 1798400000)
    vi.stubGlobal('fetch', fetchMock)
    const res = await call('repos', { headers: auth })
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body).toMatchObject({
      configured: true,
      ok: true,
      cached: true,
      stale: true,
      rateLimited: true,
      retryAt: new Date(1798400000 * 1000).toISOString(),
      staleReason: 'rate_limited',
      updatedAt: new Date(fetchedAt).toISOString(),
      totals: { total: 2, active: 1, dormant: 0, archived: 1, openPrs: 1 },
    })
    expect(body.repos.map((r: { name: string }) => r.name)).toEqual(['ai-company-hq'])
    expect(body.error).toBeUndefined()
    expect(body.message).toBeUndefined()
    expect(JSON.parse(store.get(REPOS_CACHE_KEY)!).fetchedAt).toBe(fetchedAt) // 실패 응답으로 캐시를 덮지 않는다.
  })

  it('429 한도도 stale 캐시로 폴백하고 초기화 시각이 없으면 retryAt을 지어내지 않는다', async () => {
    seed(90 * 60_000)
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 429 })))
    const body = await (await call('repos', { headers: auth })).json()
    expect(body.ok).toBe(true)
    expect(body.cached).toBe(true)
    expect(body.stale).toBe(true)
    expect(body.rateLimited).toBe(true)
    expect(body.retryAt).toBeUndefined()
    expect(body.repos).toHaveLength(1)
  })

  it('?refresh=1로 다시 받다가 한도에 걸리면 방금 쓰던 캐시로 폴백한다', async () => {
    const { fetchedAt } = seed(5 * 60_000)
    vi.stubGlobal('fetch', rateLimitedFetch(403, 1798400000))
    const res = await call('repos?refresh=1', { headers: auth })
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body).toMatchObject({ ok: true, cached: true, stale: true, rateLimited: true, updatedAt: new Date(fetchedAt).toISOString() })
    expect(body.repos).toHaveLength(1)
  })

  it('네트워크 오류에도 이전 성공 캐시가 있으면 200 stale:true, rateLimited:false, staleReason network로 보여 준다', async () => {
    const { fetchedAt } = seed(3 * 3600_000)
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('failed'))))
    const res = await call('repos', { headers: auth })
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body).toMatchObject({ ok: true, cached: true, stale: true, rateLimited: false, staleReason: 'network', updatedAt: new Date(fetchedAt).toISOString() })
    expect(body.repos).toHaveLength(1)
    expect(body.error).toBeUndefined()
  })

  it('403이지만 한도 초과가 아닌 일반 오류도 캐시가 있으면 stale로 폴백한다', async () => {
    seed(80 * 60_000)
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 500 })))
    const body = await (await call('repos', { headers: auth })).json()
    expect(body).toMatchObject({ ok: true, cached: true, stale: true, rateLimited: false, staleReason: 'github_error' })
    expect(body.repos).toHaveLength(1)
  })

  it('캐시가 하나도 없을 때만 기존 rate_limited 정직 안내를 유지한다', async () => {
    vi.stubGlobal('fetch', rateLimitedFetch(403, 1798400000))
    const res = await call('repos', { headers: auth })
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.ok).toBe(false)
    expect(body.error).toBe('rate_limited')
    expect(body.status).toBe(403)
    expect(body.retryAt).toBe(new Date(1798400000 * 1000).toISOString())
    expect(body.message).toContain('한도')
    expect(body.cached).toBeUndefined()
    expect(body.stale).toBeUndefined()
    expect(store.has(REPOS_CACHE_KEY)).toBe(false)
  })

  it('캐시가 없고 연결에 실패하면 network 오류를 그대로 적는다', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('failed'))))
    const body = await (await call('repos', { headers: auth })).json()
    expect(body).toMatchObject({ ok: false, error: 'network' })
    expect(body.message).toContain('연결하지 못했습니다')
  })

  it('깨진 캐시나 옛 hq:repos 모양은 캐시로 치지 않고 GitHub를 다시 부른다', async () => {
    store.set(REPOS_CACHE_KEY, '{not json')
    store.set('hq:repos', JSON.stringify({ at: Date.now(), board: { ok: true, repos: [], totals: {}, openPrs: [] } }))
    const fetchMock = rateLimitedFetch(403, 1798400000)
    vi.stubGlobal('fetch', fetchMock)
    const body = await (await call('repos', { headers: auth })).json()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(body.ok).toBe(false)
    expect(body.error).toBe('rate_limited')
  })

  it('GITHUB_TOKEN은 Authorization 헤더로만 쓰고 응답·캐시 어디에도 담지 않는다', async () => {
    const fetchMock = okFetch()
    vi.stubGlobal('fetch', fetchMock)
    const on = { ...env, GITHUB_TOKEN: 'gh-test-token-value' }
    const body = await (await call('repos', { headers: auth }, on)).json()
    expect(body.ok).toBe(true)
    expect(JSON.stringify(fetchMock.mock.calls[0][1]?.headers)).toContain('Bearer gh-test-token-value')
    expect(JSON.stringify(fetchMock.mock.calls[1][1]?.headers)).toContain('Bearer gh-test-token-value')
    expect(JSON.stringify(body)).not.toContain('gh-test-token-value')
    expect(store.get(REPOS_CACHE_KEY)!).not.toContain('gh-test-token-value')
    expect(JSON.stringify(fetchMock.mock.calls[0][1]?.headers)).not.toContain('Bearer undefined')
  })

  it('인증 없이는 401이고 캐시도 GitHub도 건드리지 않는다', async () => {
    seed(5 * 60_000)
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const res = await call('repos')
    expect(res.status).toBe(401)
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
