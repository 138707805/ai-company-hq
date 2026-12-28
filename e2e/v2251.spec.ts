import { expect } from '@playwright/test'
import { go, logIn, test } from './fixtures'

const at = '2026-12-27T15:00:00.000Z'
const MIN = 60_000
const repoBoard = {
  configured: true,
  ok: true,
  at,
  owner: '138707805',
  totals: { total: 2, active: 1, dormant: 1, archived: 0, openPrs: 1 },
  openPrs: [{ repo: 'ai-company-hq', number: 8, title: '열린 PR', url: 'https://github.com/138707805/ai-company-hq/pull/8' }],
  repos: [
    { name: 'ai-company-hq', url: 'https://github.com/138707805/ai-company-hq', description: '비서실', language: 'TypeScript', archived: false, fork: false, pushedAt: '2026-12-27T00:00:00Z', openIssues: 1, openPrs: 1, stars: 0, state: '활성' },
    { name: 'old', url: 'https://github.com/138707805/old', description: '', language: null, archived: false, fork: false, pushedAt: '2026-09-01T00:00:00Z', openIssues: 0, openPrs: 0, stars: 0, state: '휴면' },
  ],
}

test('v2.25.1 repos 캐시: GitHub 한도로 stale 캐시를 보여 줘도 저장소 목록과 갱신 시각 1줄을 정직하게 적고, 새로고침은 ?refresh=1로 부른다', async ({ page }) => {
  const seen: string[] = []
  await page.route('**/api/repos**', (route) => {
    const url = new URL(route.request().url())
    seen.push(url.pathname + url.search)
    if (url.searchParams.get('refresh') === '1') {
      const now = new Date().toISOString()
      return route.fulfill({ json: { ...repoBoard, at: now, cached: false, stale: false, updatedAt: now } })
    }
    return route.fulfill({
      json: {
        ...repoBoard,
        cached: true,
        stale: true,
        rateLimited: true,
        staleReason: 'rate_limited',
        retryAt: '2026-12-27T16:53:20.000Z',
        updatedAt: new Date(Date.now() - 75 * MIN).toISOString(),
      },
    })
  })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/#/security')
  await logIn(page)
  await page.goto('/#/projects?division=dev')
  await page.getByRole('button', { name: '유지보수팀' }).click()
  const card = page.getByRole('region', { name: /GitHub 전체 저장소/ })
  await expect(card).toBeVisible()
  const line = card.getByTestId('repos-updated')
  await expect(line).toHaveText(/^마지막 성공: (75|76)분 전 · GitHub 한도로 캐시 표시 중 \(한도 초기화 16:53 UTC\)$/)
  await expect(card.getByRole('alert')).toHaveCount(0) // 에러 화면 대신 실제 목록을 보여 준다.
  await expect(card).toContainText('전체 2 · 활성 1 · 휴면 1 · 보관 0 · 열린 PR 1')
  await expect(card).toContainText('ai-company-hq')
  await expect(card).toContainText('열린 PR 1')
  expect(seen).toEqual(['/api/repos'])
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)

  await card.getByRole('button', { name: '새로고침' }).click()
  await expect.poll(() => seen).toContain('/api/repos?refresh=1')
  await expect(line).toHaveText('GitHub에서 새로 받음 · 마지막 성공: 방금')
  await expect(card.getByRole('alert')).toHaveCount(0)

  // 한도에 걸려도 직전 캐시가 있으면 같은 카드가 목록과 안내 1줄을 그대로 보여 준다.
  await page.route('**/api/repos**', (route) =>
    route.fulfill({ json: { ...repoBoard, cached: true, stale: true, rateLimited: true, staleReason: 'rate_limited', updatedAt: new Date(Date.now() - 5 * MIN).toISOString() } }),
  )
  await page.reload()
  await page.getByRole('button', { name: '유지보수팀' }).click()
  await expect(card.getByTestId('repos-updated')).toHaveText(/^마지막 성공: (5|6)분 전 · GitHub 한도로 캐시 표시 중$/)
  await expect(card).toContainText('ai-company-hq')
})

test('v2.25.1 모바일 390px: 조직도와 채팅 홈의 내용·입력창이 하단 탭바에 가리지 않는다', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/#/security')
  await logIn(page)

  await go(page, 'org')
  const org = await page.evaluate(() => {
    const nodes = [...document.querySelectorAll<HTMLElement>('.tree .node')]
    const last = nodes[nodes.length - 1]
    last.scrollIntoView({ block: 'end' })
    const nav = document.querySelector('nav')!.getBoundingClientRect()
    const gapEnd = nav.top - last.getBoundingClientRect().bottom
    last.querySelector<HTMLElement>('a[href]')?.focus()
    const gapFocus = nav.top - last.getBoundingClientRect().bottom
    const cs = getComputedStyle(document.querySelector('footer')!)
    const scrollPad = parseFloat(getComputedStyle(document.documentElement).scrollPaddingBottom)
    return { navH: nav.height, gapEnd, gapFocus, footerPad: parseFloat(cs.paddingBottom), scrollPad }
  })
  expect(org.navH).toBeGreaterThanOrEqual(60)
  expect(org.footerPad).toBeGreaterThanOrEqual(org.navH + 20)
  expect(org.scrollPad).toBeGreaterThanOrEqual(org.navH + 20)
  expect(org.gapEnd).toBeGreaterThanOrEqual(20)
  expect(org.gapFocus).toBeGreaterThanOrEqual(20)

  await go(page, 'chat')
  const chat = await page.evaluate(() => {
    const nav = document.querySelector('nav')!.getBoundingClientRect()
    const input = document.querySelector<HTMLElement>('#chat-input')!
    input.focus()
    const gapInput = nav.top - input.getBoundingClientRect().bottom
    const card = document.querySelector<HTMLElement>('.chat-card')!
    return { gapInput, cardHeight: card.getBoundingClientRect().height, over: document.documentElement.scrollWidth - innerWidth }
  })
  expect(chat.gapInput).toBeGreaterThanOrEqual(20)
  expect(chat.cardHeight).toBeGreaterThan(300)
  expect(chat.over).toBe(0)
  // v2.25.2: 6줄짜리 기술 설명·AI 배지는 기본 화면에 없고, 안내 아이콘을 눌렀을 때만 펼쳐진다.
  await expect(page.locator('.chat-form .note')).toHaveCount(0)
  await expect(page.locator('.chat-info')).toHaveCount(0)
  await page.getByRole('button', { name: '채팅 안내' }).click()
  await expect(page.locator('.chat-info .note')).toBeVisible()
  await expect(page.locator('.chat-info .provider-chain li')).toHaveCount(4)
})
