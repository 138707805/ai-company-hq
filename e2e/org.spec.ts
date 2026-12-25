import { expect } from '@playwright/test'
import { TITLES, go, test, type Tab } from './fixtures'

test('직속 보안센터 아래 일곱 본부가 넓은 화면에서는 한 줄, 모바일에서는 세로로 놓이고 넘치지 않는다', async ({ page }, info) => {
  await page.goto('/')
  const units = page.getByRole('region', { name: '조직도' }).getByRole('article')
  await expect(units).toHaveCount(8)
  await expect(units.first()).toContainText('총괄 비서실 직속')
  await expect(units.last()).toContainText('토큰·API 비용관리본부')
  const [direct, ...divisions] = await units.evaluateAll((all) => all.map((el) => el.getBoundingClientRect().toJSON()))
  expect(new Set(divisions.map((r) => `${Math.round(r.top)}~${Math.round(r.bottom)}`)).size).toBe(info.project.name === 'desktop' ? 1 : 7)
  for (const r of divisions) expect(r.top).toBeGreaterThan(direct.bottom)
  if (info.project.name === 'desktop') {
    const rows = await page.locator('.divisions .counts > :first-child').evaluateAll((all) => all.map((el) => el.getBoundingClientRect().top))
    expect(Math.max(...rows) - Math.min(...rows)).toBeLessThan(1) // 승인 대기 배지가 있어도 줄이 맞는다.
  }
  await expect(page.locator('.divisions .waiting')).toHaveCount(2)
})

test('어느 화면도 가로로 넘치지 않고, 버튼과 입력은 44px 이상이다', async ({ page }) => {
  await page.goto('/')
  for (const tab of Object.keys(TITLES) as Tab[]) {
    await go(page, tab)
    if (tab === 'contests') await page.getByRole('button', { name: 'GenRank 동네 호명부 수정' }).click()
    for (const view of tab === 'projects' ? ['칸반', '리스트'] : [null]) {
      if (view) await page.getByRole('button', { name: view }).click()
      const found = await page.evaluate(() => ({
        over: document.documentElement.scrollWidth - innerWidth,
        small: [...document.querySelectorAll<HTMLElement>('nav a, main :is(button, input, textarea, select, summary, a.live, .units a, .app-links a, .links a)')]
          .filter((el) => el.checkVisibility() && !el.closest('label.check') && el.getBoundingClientRect().height < 44)
          .map((el) => el.outerHTML.slice(0, 100)),
      }))
      expect(found, `${tab} ${view}`).toEqual({ over: 0, small: [] })
    }
  }
})
