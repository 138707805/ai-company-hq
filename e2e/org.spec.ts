import { expect } from '@playwright/test'
import { test } from './fixtures'

test('조직도의 다섯 본부가 넓은 화면에서는 한 줄, 모바일에서는 세로로 놓이고 넘치지 않는다', async ({ page }, info) => {
  await page.goto('/')
  const divisions = page.getByRole('region', { name: '조직도' }).getByRole('article')
  await expect(divisions).toHaveCount(5)
  await expect(divisions.last()).toContainText('정보보안센터')
  const boxes = await divisions.evaluateAll((all) => all.map((el) => el.getBoundingClientRect()).map((r) => `${Math.round(r.top)}~${Math.round(r.bottom)}`))
  expect(new Set(boxes).size).toBe(info.project.name === 'desktop' ? 1 : 5)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
})
