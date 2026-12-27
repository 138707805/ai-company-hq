// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { onRequest as kakao } from './kakao/[[route]]'
import { COMMANDS, onRequest, signSession, type Env } from './hq'
import { REPOS_CACHE_KEY } from '../../src/repos'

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
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const call = (path: string, init: RequestInit = {}, on = env) =>
  onRequest({ request: new Request(`${ORIGIN}/api/${path}`, { ...init, headers: { 'CF-Connecting-IP': `192.0.2.${ip}`, ...init.headers } }), env: on })
const auth = { Authorization: `Bearer ${SECRET}` }
const kakaoCall = (path: string, init: RequestInit = {}, on: Env = env) =>
  kakao({ request: new Request(`${ORIGIN}/api/${path}`, { ...init, headers: { 'CF-Connecting-IP': `198.51.100.${ip}`, ...init.headers } }), env: on })

describe('4각 교대근무 인수인계 패킷 API (GET /api/handover)', () => {
  it('인증 없이는 401이고 공유 장부를 읽지 못한다', async () => {
    store.set(COMMANDS, JSON.stringify([{ id: 'a', at: '2026-12-27T01:00:00Z', action: 'instruct', text: '일' }]))
    const res = await call('handover')
    expect(res.status).toBe(401)
  })

  it('인증하면 4순위 서열·진행 중·최근 완료/보류·절대 금지선을 돌려주고 개인 현황 비밀값은 담지 않는다', async () => {
    store.set(
      COMMANDS,
      JSON.stringify([
        { id: 'q', at: '2026-12-27T04:00:00Z', action: 'instruct', status: 'queued', text: '공모전 마감 점검' },
        { id: 'r', at: '2026-12-27T03:00:00Z', action: 'instruct', status: 'running', text: '영상 만들기', updatedAt: '2026-12-27T03:30:00Z' },
        { id: 'd', at: '2026-12-27T02:00:00Z', action: 'instruct', status: 'done', text: '완료한 일', updatedAt: '2026-12-27T02:30:00Z', note: '[개발부] 끝' },
        { id: 'b', at: '2026-12-27T01:00:00Z', action: 'instruct', status: 'blocked', text: '계약서 검토' },
        { id: 'ap', at: '2026-12-27T01:00:00Z', action: 'approve', projectId: 'x', name: 'X' },
      ]),
    )
    store.set('hq:state', JSON.stringify({ mode: 'duet', personal: { secret: '개인 비밀', memo: '개인 메모' }, contests: { items: [{ memo: '전략 비밀' }] } }))
    store.set('hq:handover', JSON.stringify({ note: '교대 메모' }))
    const res = await call('handover', { headers: auth })
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.configured).toBe(true)
    const packet = body.packet
    expect(packet.kind).toBe('handover-packet')
    expect(packet.rank.map((r: { rank: number; name: string }) => `${r.rank} ${r.name}`)).toEqual(['1 피클', '2 클로드 듀엣', '3 뮤즈', '4 GPT 닷츠'])
    expect(packet.mode).toBe('duet')
    expect(packet.inProgress.map((c: { id: string }) => c.id)).toEqual(['q', 'r'])
    expect(packet.recentDone.map((c: { id: string }) => c.id)).toEqual(['d'])
    expect(packet.recentBlocked.map((c: { id: string }) => c.id)).toEqual(['b'])
    expect(packet.forbidden).toHaveLength(5)
    expect(packet.forbidden.join(' ')).toMatch(/0원 모드.*전화.*외부 최종 발송.*소속기관 승인.*삭제/)
    expect(packet.note).toBe('교대 메모')
    expect(packet.firstStep).toContain('진행 중 명령')
    const text = JSON.stringify(body)
    expect(text).not.toContain('개인 비밀')
    expect(text).not.toContain('전략 비밀')
    expect(text).not.toContain('개인 메모')
    expect(text).not.toContain('personal')
  })

  it('30일 로그인 쿠키로도 읽고, KV가 비어 있으면 빈 진행 목록과 기본 모드로 정직하게 답한다', async () => {
    const { value } = await signSession(SECRET, Date.now())
    const res = await call('handover', { headers: { Cookie: `hq_session=${value}` } })
    expect(res.status).toBe(200)
    const packet = (await res.json()).packet
    expect(packet.inProgress).toEqual([])
    expect(packet.recentDone).toEqual([])
    expect(packet.kind).toBe('handover-packet')
    expect(packet.mode).toBe('lead') // KV에 저장된 운영 모드가 없으면 기본(리드 자동) 모드다.
  })
})

describe('GitHub 전체 저장소 현황 API (GET /api/repos)', () => {
  const repos = [
    { name: 'ai-company-hq', html_url: 'https://github.com/138707805/ai-company-hq', description: '비서실', language: 'TypeScript', archived: false, fork: false, pushed_at: new Date(Date.now() - 86_400_000).toISOString(), open_issues_count: 1, stargazers_count: 0 },
    { name: 'old', html_url: 'https://github.com/138707805/old', archived: true, pushed_at: new Date(Date.now() - 200 * 86_400_000).toISOString(), open_issues_count: 0 },
  ]
  const prs = { items: [{ number: 39, title: 'fix', html_url: 'https://github.com/138707805/ai-company-hq/pull/39', repository_url: 'https://api.github.com/repos/138707805/ai-company-hq' }] }

  it('인증 없이는 401이고 GitHub를 부르지 않는다', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const res = await call('repos')
    expect(res.status).toBe(401)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('공개 저장소와 열린 PR을 0원 GitHub REST API로 읽어 활성·휴면·보관과 PR 수를 돌려주고 KV(hq:repos:cache)에 60분 캐시한다', async () => {
    const fetchMock = vi.fn(async (url: string, _init?: RequestInit) =>
      url.includes('/users/138707805/repos')
        ? Response.json(repos)
        : Response.json(prs),
    )
    vi.stubGlobal('fetch', fetchMock)
    const res = await call('repos', { headers: auth })
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.ok).toBe(true)
    expect(body.cached).toBe(false)
    expect(body.totals).toEqual({ total: 2, active: 1, dormant: 0, archived: 1, openPrs: 1 })
    expect(body.openPrs[0]).toMatchObject({ repo: 'ai-company-hq', number: 39 })
    expect(fetchMock.mock.calls.map(([u]) => String(u))).toEqual([
      'https://api.github.com/users/138707805/repos?per_page=100&sort=pushed&direction=desc&type=owner',
      'https://api.github.com/search/issues?q=user:138707805+is:pr+is:open&per_page=100',
    ])
    expect(String((fetchMock.mock.calls[0][1] as RequestInit).headers)).not.toContain('Authorization')
    expect(store.has(REPOS_CACHE_KEY)).toBe(true)

    const again = await (await call('repos', { headers: auth })).json()
    expect(again.cached).toBe(true)
    expect(fetchMock).toHaveBeenCalledTimes(2) // 캐시에서 돌려줬다.

    const withToken = { ...env, GITHUB_TOKEN: 'gh-test-token' }
    store.delete(REPOS_CACHE_KEY)
    await call('repos', { headers: auth }, withToken)
    expect(JSON.stringify((fetchMock.mock.calls[2][1] as RequestInit).headers)).toContain('Bearer gh-test-token')
    expect(JSON.stringify(fetchMock.mock.calls)).toContain('gh-test-token') // 요청 헤더에만 쓰임
  })

  it('한도 초과(403/429)는 숨기지 않고 rate_limited와 초기화 시각을 적는다', async () => {
    store.delete(REPOS_CACHE_KEY)
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 403, headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '1798400000' } })))
    const body = await (await call('repos', { headers: auth })).json()
    expect(body.ok).toBe(false)
    expect(body.error).toBe('rate_limited')
    expect(body.retryAt).toBe(new Date(1798400000 * 1000).toISOString())
    expect(body.message).toContain('한도')
    expect(store.has(REPOS_CACHE_KEY)).toBe(false)
  })

  it('GitHub에 연결하지 못하면 network 오류로 정직하게 답한다', async () => {
    store.delete(REPOS_CACHE_KEY)
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('failed'))))
    const body = await (await call('repos', { headers: auth })).json()
    expect(body).toMatchObject({ ok: false, error: 'network' })
    expect(body.message).toContain('연결하지 못했습니다')
  })
})

describe('카카오톡 나에게 보내기 백업 연동 틀 (/api/kakao/callback)', () => {
  it('KAKAO_REST_API_KEY가 없으면 연동 준비됨 (미연결)만 정직하게 돌려주고 카카오를 부르지 않는다', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const res = await kakaoCall('kakao/callback')
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body).toMatchObject({ configured: true, appId: '1712942', kakaoConfigured: false, status: '연동 준비됨 (미연결)', ok: true, linked: false })
    expect(fetchMock).not.toHaveBeenCalled()
    expect(JSON.stringify(body)).not.toMatch(/KAKAO_REST_API_KEY=[^\s]/)

    const login = await kakaoCall('kakao/login')
    expect((await login.json()).kakaoConfigured).toBe(false) // 키가 없으면 카카오 로그인으로 보내지 않는다.
  })

  it('키가 있으면 로그인은 카카오 인증 주소로 302 보내고, 콜백은 토큰 교환 뒤 나에게 보내기로 연결을 확인하며 토큰을 저장·노출하지 않는다', async () => {
    const on = { ...env, KAKAO_REST_API_KEY: 'kakao-rest-key-x', KAKAO_CLIENT_SECRET: 'kakao-secret-y' }
    const login = await kakaoCall('kakao/login', {}, on)
    expect(login.status).toBe(302)
    const loc = new URL(login.headers.get('location')!)
    expect(loc.origin + loc.pathname).toBe('https://kauth.kakao.com/oauth/authorize')
    expect(loc.searchParams.get('client_id')).toBe('kakao-rest-key-x')
    expect(loc.searchParams.get('redirect_uri')).toBe(`${ORIGIN}/api/kakao/callback`)
    expect(loc.searchParams.get('scope')).toBe('talk_message')
    expect(loc.searchParams.get('response_type')).toBe('code')

    const accessToken = 'kakao-access-token-z'
    const fetchMock = vi.fn(async (url: string, _init?: RequestInit) =>
      url.includes('/oauth/token') ? Response.json({ access_token: accessToken, token_type: 'bearer' }) : Response.json({ result_code: 0 }),
    )
    vi.stubGlobal('fetch', fetchMock)
    const res = await kakaoCall('kakao/callback?code=abc123', {}, on)
    const body = await res.json()
    expect(body).toMatchObject({ ok: true, linked: true, kakaoConfigured: true, status: '연결 확인 메모를 보냈습니다' })
    expect(JSON.stringify(body)).not.toContain(accessToken)
    expect(JSON.stringify(body)).not.toContain('kakao-secret-y')
    expect(fetchMock).toHaveBeenCalledTimes(2)
    const [tokenUrl, tokenInit] = fetchMock.mock.calls[0]
    expect(tokenUrl).toBe('https://kauth.kakao.com/oauth/token')
    expect(String(tokenInit?.body)).toContain('code=abc123')
    expect(String(tokenInit?.body)).toContain('client_secret=kakao-secret-y')
    const [sendUrl, sendInit] = fetchMock.mock.calls[1]
    expect(sendUrl).toBe('https://kapi.kakao.com/v2/api/talk/memo/default/send')
    expect(JSON.stringify(sendInit?.headers)).toContain(`Bearer ${accessToken}`)
    expect(String(sendInit?.body)).toContain('template_object')
    expect([...store.keys()]).toEqual([]) // 토큰을 서버 저장소에 남기지 않는다.
  })

  it('토큰 교환이나 보내기가 실패하면 성공처럼 꾸미지 않고 실패 코드를 적는다', async () => {
    const on = { ...env, KAKAO_REST_API_KEY: 'kakao-rest-key-x' }
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ error: 'invalid_grant' }, { status: 400 })))
    expect(await (await kakaoCall('kakao/callback?code=bad', {}, on)).json()).toMatchObject({ ok: false, linked: false, error: 'kakao_token_failed', statusCode: 400 })

    vi.stubGlobal('fetch', vi.fn(async (url: string) => (url.includes('/oauth/token') ? Response.json({ access_token: 't' }) : Response.json({ msg: 'fail' }, { status: 500 }))))
    expect(await (await kakaoCall('kakao/callback?code=ok', {}, on)).json()).toMatchObject({ ok: false, error: 'kakao_send_failed', statusCode: 500 })

    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('failed'))))
    expect(await (await kakaoCall('kakao/callback?code=ok', {}, on)).json()).toMatchObject({ ok: false, error: 'kakao_unreachable' })
  })
})
