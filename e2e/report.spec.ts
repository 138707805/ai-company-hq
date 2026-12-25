import { expect, type Page } from '@playwright/test'
import { expectTab, test, type Tab } from './fixtures'

test.beforeEach(({ page }) => page.clock.setFixedTime(new Date('2026-12-25T17:10:00+09:00')))

/** 조직도에 놓인 순서의 칸: 이름, 책임자, 화면, 그 화면의 요약 보고를 올리는 사람 */
const NODES: [string, string, Tab, string, string?][] = [
  ['총괄 비서실', '비서 · 총괄 비서실장', 'overview', '', '총괄 비서실장'],
  ['보안센터', '보안센터장 (직속)', 'security', ''],
  ['개발본부', '개발본부장 (Claude Code)', 'projects', '?division=dev'],
  ['공모전·전략본부', '공모전·전략본부장', 'contests', ''],
  ['영상·미디어제작본부', '영상·미디어제작본부장', 'media', ''],
  ['커리어·학습본부', '커리어·학습본부장', 'career', ''],
  ['정보센터', '정보센터장', 'intel', ''],
  ['일정관리본부', '일정관리본부장', 'schedule', ''],
  ['토큰·API 비용관리본부', '토큰·API 비용관리본부장', 'costs', ''],
]
const report = (page: Page) => page.getByRole('region', { name: /요약 보고$/ })
const acting = (page: Page) => page.getByRole('switch', { name: /권한대행 모드/ })

test('개요에서 한 번 눌러 조직도를 크게 열고 뒤로가기로 돌아온다', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('region', { name: '조직도' }).getByRole('link', { name: '조직도 크게 보기' }).click()
  await expectTab(page, 'org')
  await expect(page.getByRole('list', { name: '본부 이동' })).toHaveCount(0)
  await page.goBack()
  await expectTab(page, 'overview')
})

test('조직도는 CEO, 총괄 비서실, 직속 보안센터, 일곱 본부를 결재선으로 잇고 넘치지 않는다', async ({ page }, info) => {
  await page.goto('/#/org')
  await expect(page.locator('main h3')).toHaveText(['CEO (범용)', ...NODES.map(([name]) => name)])
  await expect(page.locator('main .leader')).toHaveText(NODES.map(([, leader]) => leader))
  await expect(page.getByRole('article', { name: '보안센터' }).locator('.badge')).toHaveText(['총괄 비서실 직속', 'CISO 게이트키퍼'])
  const boxes = await page.locator('main article').evaluateAll((all) => all.map((el) => el.getBoundingClientRect().toJSON()))
  const [secretariat, security, ...divisions] = boxes
  const wide = info.project.name === 'desktop'
  if (wide) expect(security.left).toBeGreaterThan(secretariat.right)
  else expect(security.top).toBeGreaterThan(secretariat.bottom)
  expect(new Set(divisions.map((r) => Math.round(r.top))).size).toBe(wide ? 1 : 7)
  for (const r of divisions) expect(r.top).toBeGreaterThan(security.bottom)
  const small = await page.locator('main :is(a, button)').evaluateAll((all) => all.filter((el) => el.getBoundingClientRect().height < 44 || el.getBoundingClientRect().width < 44).map((el) => el.outerHTML))
  expect(small).toEqual([])
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
})

test('조직도의 칸은 저마다의 화면으로 가고, 맨 위 요약 보고를 보여 준 뒤 뒤로가기로 돌아온다', async ({ page }) => {
  await page.goto('/#/org')
  for (const [name, leader, tab, query, by = leader] of NODES) {
    await page.getByRole('article', { name, exact: true }).getByRole('link').click({ position: { x: 20, y: 20 } })
    await expectTab(page, tab, query)
    await expect(report(page).getByRole('heading')).toHaveText(`${by} 요약 보고`)
    await expect(report(page).locator('dt')).toHaveText(['핵심 현황', '리스크·대기', 'CEO 결재 요청'])
    await expect(report(page)).toContainText('기준 시각 2026-12-25 17:10 KST · 현황과 실측 자료에서 자동 계산')
    const found = await page.evaluate(() => {
      const card = document.querySelector('.report')!
      return {
        first: card.previousElementSibling === document.querySelector('main > .head') && !document.querySelector('main > .report ~ .report'),
        long: [...card.querySelectorAll('dd')].filter((dd) => dd.getBoundingClientRect().height > parseFloat(getComputedStyle(dd).lineHeight) * 3.1).map((dd) => dd.textContent),
        over: document.documentElement.scrollWidth - innerWidth,
      }
    })
    expect(found, name).toEqual({ first: true, long: [], over: 0 })
    await page.goBack()
    await expectTab(page, 'org')
  }
})

test('조직도의 칸은 Tab으로 닿아 Enter로 열린다', async ({ page }) => {
  await page.goto('/#/org')
  await page.locator('main').focus()
  await page.keyboard.press('Tab')
  await expect(page.getByRole('link', { name: /^총괄 비서실,/ })).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(acting(page)).toBeFocused()
  await page.keyboard.press('Tab')
  await page.keyboard.press('Enter')
  await expectTab(page, 'security')
})

test('조직도의 권한대행 스위치는 칸의 링크에 가리지 않고, 새로고침해도 남아 개요와 같다', async ({ page }) => {
  await page.goto('/#/org')
  await acting(page).click()
  await expectTab(page, 'org')
  await expect(page.locator('.notice')).toContainText('권한대행 모드를 켰습니다')
  await page.reload()
  await expect(acting(page)).toHaveAttribute('aria-checked', 'true')
  await page.goto('/#/overview')
  await expect(acting(page)).toHaveAttribute('aria-checked', 'true')
})

test('결재와 완료 체크, 운영 모드가 요약 보고에 바로 이어진다', async ({ page }) => {
  await page.goto('/#/projects?division=dev')
  await expect(report(page).locator('dd').last()).toHaveText('없음')
  await page.getByRole('button', { name: 'IRONFRONT 보류' }).click()
  await expect(report(page).locator('dd').last()).toHaveText('IRONFRONT 승인·보류 결재')

  await page.goto('/#/schedule')
  await expect(report(page)).toContainText('남은 일정 10건 · 다음 D-1 팀 모임(2026.12.26 18:00)')
  await page.getByRole('checkbox', { name: '팀 모임 완료 체크' }).check()
  await expect(report(page)).toContainText('남은 일정 9건 · 다음 D-5 대학원 원본서류 마감')

  await page.goto('/#/contests')
  await page.getByRole('checkbox', { name: 'Cell-Scientist 사전제안서 완료' }).click() // 누르면 완료 목록으로 옮겨져 check()는 확인하지 못한다.
  await expect(report(page)).toContainText('진행 공모전 3건, 가장 가까운 마감 GenRank D-17')

  await page.goto('/#/overview')
  await expect(report(page)).toContainText('검수·승인 대기 4건: IRONFRONT·')
  await page.getByRole('radio', { name: /듀엣 단독 비상 모드/ }).check()
  await expect(report(page)).toContainText('운영 모드 듀엣 비상')
})

test('조직도 탭이 늘어도 태블릿 너비에서 헤더가 넘치지 않는다', async ({ page }) => {
  for (const width of [768, 820, 1024, 1200]) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/#/org')
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), String(width)).toBe(0)
  }
})
