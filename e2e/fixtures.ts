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
  benefits: ['실익관리본부', '실익관리본부'],
  security: ['보안센터', '보안센터'],
  qa: ['검수팀', '검수팀'],
  legal: ['법무팀', '법무팀'],
  diagnosis: ['조직진단', '조직진단'],
  charter: ['헌법·SOP', '5대 절대 헌법'],
} as const
export type Tab = keyof typeof TITLES

/** 좁은 화면의 하단 탭과 업무 칩의 이름. 여기에 없는 화면은 더보기 시트에 있다. */
const BAR: Partial<Record<Tab, RegExp>> = { overview: /^홈$/, projects: /^업무$/, schedule: /^일정$/, qa: /^검수( 대기 \d+건)?$/ }
export const CHIPS = { projects: '프로젝트', contests: '공모전', media: '미디어', career: '커리어' } as const

export const chips = (page: Page) => page.getByRole('main').getByRole('list', { name: '업무 화면 전환' })
export const sheet = (page: Page) => page.getByRole('dialog', { name: '더보기' })
export const moreButton = (page: Page) => page.getByRole('navigation').getByRole('button', { name: '더보기', exact: true })

/** 탭으로 간다. 좁은 화면에서는 사용자처럼 하단 탭, 업무 칩, 더보기 시트의 순서로 찾는다. */
export async function go(page: Page, tab: Tab) {
  const nav = page.getByRole('navigation')
  await nav.getByRole('link').first().waitFor()
  if (!(await moreButton(page).isVisible())) return nav.getByRole('link', { name: TITLES[tab][0], exact: true }).click()
  if (BAR[tab]) return nav.getByRole('link', { name: BAR[tab] }).click()
  if (tab in CHIPS) {
    if (!(await chips(page).isVisible())) await go(page, 'projects')
    return chips(page).getByRole('link', { name: CHIPS[tab as keyof typeof CHIPS], exact: true }).click()
  }
  await moreButton(page).click()
  await sheet(page).getByRole('link', { name: TITLES[tab][0], exact: true }).click()
  await expect(sheet(page)).toBeHidden()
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
