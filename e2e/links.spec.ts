import { expect, type Page } from '@playwright/test'
import { expectTab, go, test, type Tab } from './fixtures'

const chip = (page: Page, group: string, name: string) => page.getByRole('group', { name: group }).getByRole('button', { name, exact: true })
const link = (page: Page, name: RegExp) => page.getByRole('main').getByRole('link', { name })
const length = (page: Page) => page.evaluate(() => history.length)

const KPIS: [RegExp, Tab, string, string?][] = [
  [/^가동 중/, 'projects', '?status=active', '가동 중'],
  [/^검수·승인 대기/, 'projects', '?status=review', '검수·승인 대기'],
  [/^D-7 이내 마감/, 'schedule', ''],
  [/^완료/, 'projects', '?status=done', '완료'],
]
for (const [name, tab, query, status] of KPIS)
  test(`개요 KPI ${name.source}은 #/${tab}${query}로 가고 뒤로가기로 개요에 돌아온다`, async ({ page }) => {
    await page.goto('/')
    await expectTab(page, 'overview')
    const before = await length(page)
    await link(page, name).click()
    await expectTab(page, tab, query)
    await expect(page.locator('main')).toBeFocused()
    expect(await page.evaluate('scrollY')).toBe(0)
    expect(await length(page)).toBe(before + 1)
    if (status) {
      await expect(chip(page, '상태 필터', status)).toHaveAttribute('aria-pressed', 'true')
      await expect(page.getByRole('main').getByRole('region')).toHaveCount(1)
      await expect(page.getByRole('region', { name: status }).getByRole('article')).not.toHaveCount(0)
      await page.getByRole('button', { name: '리스트' }).click()
      const badges = await page.locator('.list tbody .badge').allTextContents()
      expect(new Set(badges)).toEqual(new Set([status]))
    }
    await page.goBack()
    await expectTab(page, 'overview')
  })

const DIVISIONS: [string, Tab, string][] = [
  ['개발본부', 'projects', '?division=dev'],
  ['공모전·전략본부', 'contests', ''],
  ['영상·미디어본부', 'media', ''],
  ['커리어·학습본부', 'career', ''],
  ['정보본부', 'intel', ''],
  ['일정관리본부', 'schedule', ''],
  ['비용관리본부', 'costs', ''],
  ['실익관리본부', 'benefits', ''],
  ['보안실', 'security', ''],
  ['검수실', 'qa', ''],
  ['법무실', 'legal', ''],
]
test('본부 카드 여덟 개와 직속 보안실·검수실·법무실은 저마다의 화면으로 가고 뒤로가기로 개요에 돌아온다', async ({ page }) => {
  await page.goto('/')
  const cards = page.getByRole('region', { name: '조직도' }).locator('a.cover')
  await expect(cards).toHaveCount(DIVISIONS.length)
  for (const [name, tab, query] of DIVISIONS) {
    await cards.filter({ has: page.locator(`xpath=self::*[starts-with(@aria-label, "${name}")]`) }).click()
    await expectTab(page, tab, query)
    if (query) {
      await expect(chip(page, '본부 필터', name)).toHaveAttribute('aria-pressed', 'true')
      for (const card of await page.getByRole('article').all()) await expect(card).toContainText(name)
    }
    await page.goBack()
    await expectTab(page, 'overview')
  }
})

test('KPI와 비용·본부 카드는 44px 이상이고, Tab으로 닿아 Enter로 열린다', async ({ page }) => {
  await page.goto('/')
  const links = page.locator('main a.cover')
  await expect(links).toHaveCount(16)
  for (const box of await links.evaluateAll((all) => all.map((a) => a.getBoundingClientRect().toJSON()))) {
    expect(box.height).toBeGreaterThanOrEqual(44)
    expect(box.width).toBeGreaterThanOrEqual(44)
  }
  await page.locator('main').focus()
  // KPI보다 앞에 긴급 결재 배너와 비서실 보고가, 뒤에 알림 카드가 있고, 연결하기 전에는 진단 버튼을 누를 수 없다.
  for (const link of await page.locator('main :is(.urgent a, .urgent button, .day a, .day button, .push button, a.cover, a.org-open, .live-board input, .live-board button:enabled)').all()) {
    await page.keyboard.press('Tab')
    await expect(link).toBeFocused()
    expect(await link.evaluate((el) => getComputedStyle(el).outlineStyle)).toBe('solid')
  }
  await page.keyboard.press('Enter')
  await expectTab(page, 'benefits')
  await page.goBack()
  await page.locator('main').focus()
  for (const _ of [...(await page.locator(':is(.urgent, .day) :is(a, button)').all()), 'KPI']) await page.keyboard.press('Tab')
  await page.keyboard.press('Enter')
  await expectTab(page, 'projects', '?status=active')
})

test('필터 주소로 바로 열고 새로고침해도 유지하며, 잘못된 값은 무시한다', async ({ page }) => {
  await page.goto('/#/projects?status=review')
  for (let i = 0; i < 2; i++) {
    await expectTab(page, 'projects', '?status=review')
    await expect(chip(page, '상태 필터', '검수·승인 대기')).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByRole('article')).toHaveCount(3)
    await page.reload()
  }
  await page.evaluate(() => (location.hash = '#/projects?status=active&division=dev'))
  await expect(page.getByRole('article')).toHaveCount(2)
  await expectTab(page, 'projects', '?status=active&division=dev')

  for (const [bad, clean] of [['?status=xxx', ''], ['?division=zzz&status=done', '?status=done'], ['?division=zzz', '']]) {
    await page.goto('about:blank')
    await page.goto(`/#/projects${bad}`)
    await expectTab(page, 'projects', clean)
    await page.goBack()
    expect(page.url()).toBe('about:blank')
  }
})

test('필터를 바꿔도 히스토리가 쌓이지 않고, 뒤로 갔다가 앞으로 와도 남는다', async ({ page }) => {
  await page.goto('/')
  await go(page, 'projects')
  const before = await length(page)
  await chip(page, '상태 필터', '가동 중').click()
  await chip(page, '본부 필터', '개발본부').click()
  await chip(page, '태그 필터', '게임').click()
  await expect(page.getByRole('article')).toHaveAccessibleName('IRONFRONT')
  await chip(page, '태그 필터', '모든 태그').click()
  await expectTab(page, 'projects', '?status=active&division=dev')
  expect(await length(page)).toBe(before)
  await page.goBack()
  await expectTab(page, 'overview')
  await page.goForward()
  await expectTab(page, 'projects', '?status=active&division=dev')
  await go(page, 'projects') // 필터 없는 주소로 가는 같은 탭 링크
  await expectTab(page, 'projects')
  await page.goBack()
  await expectTab(page, 'overview')
})

test('편집기를 연 채 필터를 바꾸면 편집기는 남고, 뒤로가기는 편집기만 닫는다', async ({ page }) => {
  await page.goto('/')
  await go(page, 'projects')
  const editor = page.getByRole('article', { name: 'IRONFRONT' }).locator('details')
  await editor.locator('summary').click()
  await expect.poll(() => page.evaluate(() => history.state?.layer)).toBe(1)
  await chip(page, '상태 필터', '가동 중').click()
  await expect.poll(() => page.evaluate(() => [location.hash, history.state?.layer])).toEqual(['#/projects?status=active', 1])
  await expect(editor).toHaveAttribute('open')
  await page.goBack()
  await expect(editor).not.toHaveAttribute('open')
  await expectTab(page, 'projects', '?status=active')
  await page.goBack()
  await expectTab(page, 'overview')
})
