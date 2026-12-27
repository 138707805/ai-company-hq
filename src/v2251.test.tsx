import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { signSession } from '../functions/api/hq'
import App from './App'
import { repoFreshness, repoAgo } from './ReposCard'
import { TOKEN, jar, mockServer } from './test-session'

const at = '2026-12-27T15:00:00.000Z'
const open = (tab = '') => {
  location.hash = tab ? `#/${tab}` : ''
  return render(<App />)
}
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const MIN = 60_000
const board = (extra: Record<string, unknown> = {}) => ({
  configured: true,
  ok: true,
  at,
  owner: '138707805',
  cached: false,
  totals: { total: 2, active: 1, dormant: 1, archived: 0, openPrs: 1 },
  openPrs: [{ repo: 'ai-company-hq', number: 8, title: '열린 PR', url: 'https://github.com/138707805/ai-company-hq/pull/8' }],
  repos: [
    { name: 'ai-company-hq', url: 'https://github.com/138707805/ai-company-hq', description: '', language: 'TypeScript', archived: false, fork: false, pushedAt: '2026-12-27T00:00:00Z', openIssues: 1, openPrs: 1, stars: 0, state: '활성' },
    { name: 'old', url: 'https://github.com/138707805/old', description: '', language: null, archived: false, fork: false, pushedAt: '2026-09-01T00:00:00Z', openIssues: 0, openPrs: 0, stars: 0, state: '휴면' },
  ],
  ...extra,
})
const openRepos = async (handler?: (url: string, init?: RequestInit) => Response | undefined) => {
  const urls: string[] = []
  mockServer(async (url, init) => {
    urls.push(url)
    const custom = handler?.(url, init)
    if (custom) return custom
    return Response.json({ configured: true, commands: [] })
  })
  jar.cookie = `hq_session=${(await signSession(TOKEN, Date.now())).value}`
  open('projects?division=dev')
  fireEvent.click(screen.getByRole('button', { name: '유지보수팀' }))
  const card = await screen.findByRole('region', { name: /GitHub 전체 저장소/ })
  return { card, urls }
}

describe('v2.25.1 repos 캐시 표시 1줄 정직 문구', () => {
  it('마지막 성공 시각을 방금·분 전·일 전으로 적고 시각을 읽을 수 없으면 null이다', () => {
    const now = Date.parse(at)
    expect(repoAgo(new Date(now - 20_000).toISOString(), now)).toBe('방금')
    expect(repoAgo(new Date(now - 5 * MIN).toISOString(), now)).toBe('5분 전')
    expect(repoAgo(new Date(now - 90 * MIN).toISOString(), now)).toBe('90분 전')
    expect(repoAgo(new Date(now - 2 * 24 * 60 * MIN).toISOString(), now)).toBe('2일 전')
    expect(repoAgo(undefined, now)).toBeNull()
    expect(repoAgo('not-a-date', now)).toBeNull()
  })

  it('stale·한도에서는 마지막 성공과 한도 안내를, 캐시 적중과 새로 받음도 갱신 시각을 1줄로 적는다', () => {
    const now = Date.parse(at)
    expect(repoFreshness(board({ cached: true, stale: true, rateLimited: true, retryAt: '2026-12-27T16:53:20.000Z', updatedAt: new Date(now - 75 * MIN).toISOString() }), now)).toBe(
      '마지막 성공: 75분 전 · GitHub 한도로 캐시 표시 중 (한도 초기화 16:53 UTC)',
    )
    expect(repoFreshness(board({ cached: true, stale: false, updatedAt: new Date(now - 5 * MIN).toISOString() }), now)).toBe('캐시에서 표시 중 · 마지막 성공: 5분 전')
    expect(repoFreshness(board({ cached: false, stale: false, updatedAt: at }), now)).toBe('GitHub에서 새로 받음 · 마지막 성공: 방금')
    expect(repoFreshness(board({ cached: true, stale: true, rateLimited: false, staleReason: 'network', updatedAt: new Date(now - 30 * MIN).toISOString() }), now)).toBe(
      '마지막 성공: 30분 전 · GitHub 연결 실패로 캐시 표시 중',
    )
    expect(repoFreshness(board({ cached: true, stale: true, rateLimited: false, staleReason: 'github_error', updatedAt: new Date(now - 30 * MIN).toISOString() }), now)).toBe(
      '마지막 성공: 30분 전 · GitHub 응답 오류로 캐시 표시 중',
    )
  })

  it('한도로 stale 캐시를 보여 줄 때도 저장소 목록을 그리고 에러 화면 대신 정직한 1줄을 적는다', async () => {
    const updated = new Date(Date.now() - 75 * MIN).toISOString()
    const { card } = await openRepos((url) =>
      url === '/api/repos'
        ? Response.json(board({ cached: true, stale: true, rateLimited: true, retryAt: '2026-12-27T16:53:20.000Z', updatedAt: updated }))
        : undefined,
    )
    await waitFor(() => expect(within(card).getByTestId('repos-updated')).toHaveTextContent(/마지막 성공: (75|76)분 전 · GitHub 한도로 캐시 표시 중 \(한도 초기화 16:53 UTC\)/))
    expect(card).toHaveTextContent('전체 2 · 활성 1 · 휴면 1 · 보관 0 · 열린 PR 1')
    expect(card).toHaveTextContent('ai-company-hq')
    expect(within(card).queryByRole('alert')).toBeNull()
  })

  it('캐시에서 돌려준 목록에는 캐시 표시와 마지막 성공 시각을 적는다', async () => {
    const updated = new Date(Date.now() - 5 * MIN).toISOString()
    const { card } = await openRepos((url) => (url === '/api/repos' ? Response.json(board({ cached: true, stale: false, updatedAt: updated })) : undefined))
    await waitFor(() => expect(within(card).getByTestId('repos-updated')).toHaveTextContent(/캐시에서 표시 중 · 마지막 성공: (5|6)분 전/))
    expect(card).toHaveTextContent('ai-company-hq')
  })

  it('새로고침 버튼은 ?refresh=1로 강제 재조회하고, 새로 받으면 갱신 시각을 바꾼다', async () => {
    const updated = new Date(Date.now() - 5 * MIN).toISOString()
    const { card, urls } = await openRepos((url, init) => {
      if (url === '/api/repos') return Response.json(board({ cached: true, stale: false, updatedAt: updated }))
      if (url === '/api/repos?refresh=1' && !init?.body) return Response.json(board({ cached: false, stale: false, updatedAt: new Date().toISOString(), at: new Date().toISOString() }))
      return undefined
    })
    await waitFor(() => expect(within(card).getByTestId('repos-updated')).toHaveTextContent(/캐시에서 표시 중/))
    expect(urls).toContain('/api/repos')
    expect(urls).not.toContain('/api/repos?refresh=1')
    fireEvent.click(within(card).getByRole('button', { name: '새로고침' }))
    await waitFor(() => expect(urls).toContain('/api/repos?refresh=1'))
    await waitFor(() => expect(within(card).getByTestId('repos-updated')).toHaveTextContent('GitHub에서 새로 받음 · 마지막 성공: 방금'))
  })

  it('캐시도 없이 실패하면 기존처럼 실패 사유를 숨기지 않고 적는다', async () => {
    const { card } = await openRepos((url) =>
      url === '/api/repos' ? Response.json({ configured: true, ok: false, error: 'rate_limited', message: 'GitHub 무료 API 한도를 넘었습니다. 잠시 뒤 다시 시도해 주세요.', retryAt: '2026-12-27T16:53:20.000Z' }) : undefined,
    )
    await waitFor(() => expect(within(card).getByRole('alert')).toHaveTextContent('GitHub 무료 API 한도를 넘었습니다'))
    expect(within(card).queryByTestId('repos-updated')).toBeNull()
  })
})
