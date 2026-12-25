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

/** 탭의 이름과 화면의 첫 제목 */
export const TITLES = {
  overview: ['개요', '개요'],
  org: ['조직도', '조직도'],
  projects: ['프로젝트', '실시간 프로젝트 보드'],
  contests: ['공모전', '공모전·전략본부'],
  schedule: ['일정', '일정관리본부'],
  costs: ['비용', '토큰·API 비용관리본부'],
  intel: ['정보센터', '정보센터'],
  media: ['영상·미디어', '영상·미디어제작본부'],
  career: ['커리어', '커리어·학습본부'],
  security: ['보안센터', '보안센터'],
  qa: ['검수팀', '검수팀'],
  charter: ['헌법·SOP', '5대 절대 헌법'],
} as const
export type Tab = keyof typeof TITLES

/** 탭으로 간다. 좁은 화면의 탭바에 없는 본부는 사용자처럼 ‘본부 이동’이나 개요의 조직도로 간다. */
export async function go(page: Page, tab: Tab) {
  await page.getByRole('navigation').getByRole('link').first().waitFor()
  const inNav = page.getByRole('navigation').getByRole('link', { name: TITLES[tab][0], exact: true })
  await ((await inNav.isVisible()) ? inNav : page.getByRole('main').getByRole('link', { name: new RegExp(`^${TITLES[tab][1]}(,|$| 크게 보기$)`) })).click()
}

/** 화면 맨 아래의 저장 안내·설정을 편다. 화면을 옮기거나 새로고침하면 다시 접힌다. */
export const openSettings = (page: Page) => page.getByText('저장 안내·설정').click()

export async function expectTab(page: Page, tab: Tab, query = '') {
  await expect(page.locator('nav [aria-current="page"]')).toHaveAttribute('href', `#/${tab}`) // 좁은 화면에서는 숨은 탭도 있어 이름 대신 주소로 본다.
  await expect(page.locator('main h2').first()).toHaveText(query.includes('division=dev') ? '개발본부' : TITLES[tab][1])
  expect(new URL(page.url()).hash).toBe(`#/${tab}${query}`)
}

/** 히스토리에 남은 편집기·모달 엔트리 수가 n이 될 때까지 기다린다. */
export const expectLayer = (page: Page, n: number) => expect.poll(() => page.evaluate(() => history.state?.layer ?? 0)).toBe(n)
