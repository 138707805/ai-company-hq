import { expect } from '@playwright/test'
import { go, logIn, test } from './fixtures'

const at = '2026-12-28T05:00:00.000Z'

test('v2.26.3 첫 화면과 상황판 맨 위에서 한 번 눌러 총괄을 바꾸고 자동으로 되돌린다', async ({ page }, info) => {
  let duty = { acting: 'pickle', auto: true, transitions: [] }
  await page.route('**/api/live', (route) => route.fulfill({ json: { rev: 0, items: [], at, events: [], agents: [{ id: 'pickle', seen: at }], checks: [], ...duty } }))
  await page.route('**/api/agent/acting', (route) => {
    const { ai } = route.request().postDataJSON() as { ai: string | null }
    duty = { acting: ai ?? 'pickle', auto: !ai, transitions: [] }
    return route.fulfill({ json: { ok: true, ...duty } })
  })
  await page.goto('/#/security')
  await logIn(page)
  const group = page.getByRole('group', { name: '총괄 한 번에 교대' })
  const status = group.getByRole('status')
  for (const tab of ['chat', 'overview'] as const) {
    await go(page, tab)
    for (const width of info.project.name === 'android' ? [320, 390] : [390, 1280]) {
      await page.setViewportSize({ width, height: 844 })
      await expect(group).toBeInViewport({ ratio: 1 })
      await expect(status).toHaveText('지금 피클 총괄 · 자동 교대')
      await group.getByRole('button', { name: '총괄을 듀엣으로 바꾸기' }).click()
      await expect(status).toHaveText('지금 듀엣 총괄 · 고정')
      await expect(page.locator('.mode-now')).toContainText('듀엣')
      await group.getByRole('button', { name: '자동 교대로 되돌리기' }).click()
      await expect(status).toHaveText('지금 피클 총괄 · 자동 교대')
      for (const button of await group.getByRole('button').all()) expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44)
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
    }
    await page.setViewportSize({ width: 390, height: 844 })
    await page.screenshot({ path: info.outputPath(`${tab}.png`) })
  }
})
