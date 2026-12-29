import { expect, type Page } from '@playwright/test'
import { logIn, test } from './fixtures'

const at = '2026-12-29T05:00:00.000Z'

async function open(page: Page, path: string) {
  await page.route('**/api/live', (route) => route.fulfill({ json: { rev: 0, items: [], at, events: [], agents: [], checks: [], acting: 'pickle', auto: true, transitions: [], autonomy: null } }))
  await page.route('**/api/commands?pending=1&limit=20&action=instruct', (route) => route.fulfill({ json: { configured: true, commands: [{ id: 'c1', at, action: 'instruct', status: 'running', text: '자료 정리', ai: ['muse'] }] } }))
  await page.route('**/api/relay?**', (route) => route.fulfill({ json: { configured: true, messages: [] } }))
  await page.goto('/#/security')
  await logIn(page)
  await page.goto(path)
}

test('v2.27.2 해시 없는 /wall 주소는 해시·저장된 탭과 상관없이 검은 4AI 벽을 열고, 루트 홈은 그대로다', async ({ page }) => {
  await open(page, '/wall')
  await expect(page.getByTestId('wall')).toBeVisible()
  await expect(page.locator('.wall-now')).toHaveText('대행 ON · 피클')
  await expect(page.locator('.wall-ais li')).toHaveText(['피클 총괄', '듀엣 대기', '뮤즈 작업 중', '닷츠 대기'])
  await expect(page.locator('header.top')).toHaveCount(0)
  expect(new URL(page.url()).pathname).toBe('/wall')
  expect(new URL(page.url()).hash).toBe('#/wall')
  expect(await page.evaluate(() => getComputedStyle(document.querySelector('.wall')!).backgroundColor)).toBe('rgb(6, 6, 8)')
  expect(await page.evaluate(() => localStorage.getItem('hq:wall'))).toBe('1')

  // 같은 해시(#/qa)로 열어도 /wall 경로면 벽이다.
  await page.goto('/wall#/qa')
  await expect(page.getByTestId('wall')).toBeVisible()
  await expect(page.locator('header.top')).toHaveCount(0)
  expect(new URL(page.url()).hash).toBe('#/wall')

  // `/wall`에서 연 새 창 링크는 뿌리(/)의 ?wall=0 주소라 벽에 끌려가지 않는다.
  const href = await page.locator('.wall a[href*="wall=0"]').first().getAttribute('href')
  expect(href).toMatch(/^http:\/\/localhost:4173\/#\/.+[?&]wall=0$/)

  // 루트(/)의 일반 홈은 그대로 검수 화면을 연다.
  await page.goto('/#/qa')
  await expect(page.locator('header.top')).toBeVisible()
  await expect(page.getByTestId('wall')).toHaveCount(0)
})
