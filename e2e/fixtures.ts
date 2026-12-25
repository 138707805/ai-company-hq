import { expect, test as base, type Page } from '@playwright/test'

/** 모든 테스트에서 콘솔 오류, 실패한 요청, 외부 요청이 없는지 함께 검사한다. */
export const test = base.extend<{ clean: void }>({
  clean: [
    async ({ page, baseURL }, use) => {
      const problems: string[] = []
      page.on('console', (m) => m.type() === 'error' && problems.push(`console: ${m.text()}`))
      page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`))
      page.on('requestfailed', (r) => problems.push(`failed: ${r.url()}`))
      page.on('response', (r) => r.status() >= 400 && problems.push(`${r.status()}: ${r.url()}`))
      page.on('request', (r) => /^(https?|wss?):/.test(r.url()) && !r.url().startsWith(baseURL!) && problems.push(`external: ${r.url()}`))
      await use()
      expect(problems).toEqual([])
    },
    { auto: true },
  ],
})

export const TITLES = {
  overview: ['개요', '개요'],
  projects: ['프로젝트', '실시간 프로젝트 보드'],
  contests: ['공모전', '공모전·전략본부'],
  video: ['영상제작', '영상·미디어 제작 파이프라인'],
  security: ['보안센터', '보안센터'],
  charter: ['헌법·SOP', '5대 절대 헌법'],
} as const
export type Tab = keyof typeof TITLES

export const go = (page: Page, tab: Tab) => page.getByRole('navigation').getByRole('link', { name: TITLES[tab][0] }).click()

export async function expectTab(page: Page, tab: Tab, query = '') {
  await expect(page.locator('nav [aria-current="page"]')).toHaveAccessibleName(TITLES[tab][0])
  await expect(page.locator('main h2').first()).toHaveText(TITLES[tab][1])
  expect(new URL(page.url()).hash).toBe(`#/${tab}${query}`)
}

/** 히스토리에 남은 편집기·모달 엔트리 수가 n이 될 때까지 기다린다. */
export const expectLayer = (page: Page, n: number) => expect.poll(() => page.evaluate(() => history.state?.layer ?? 0)).toBe(n)
