import { expect, type Page } from '@playwright/test'
import { TITLES, expectTab, go, test, type Tab } from './fixtures'

const DIVISIONS = ['개발부', '공모전·전략부', '영상·미디어부', '커리어·학습부', '정보부', '일정관리부', '비용관리부', '실익관리부']
const TEAMS = ['OSINT팀', 'GEOINT·IMINT팀', '재난정보팀', '사이버방어팀']
const region = (page: Page, name: string) => page.getByRole('region', { name, exact: true })
const table = (page: Page) => page.getByRole('table', { name: '전 부서 업무 분배표' })
const over = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
/** 화면 밖으로 나간 요소. 화면 낭독기용 글과 좁은 화면에서 접은 표 머리글은 뺀다. */
const outside = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('main *, nav *, header *')]
      .filter((el) => el.checkVisibility() && !el.closest('.sr, .skip, thead'))
      .filter((el) => el.getBoundingClientRect().width && (el.getBoundingClientRect().left < -0.5 || el.getBoundingClientRect().right > innerWidth + 0.5))
      .map((el) => el.outerHTML.slice(0, 80)),
  )

// 바깥 요청과 콘솔 오류는 fixtures의 clean이 모든 테스트에서 함께 본다.
test.beforeEach(({ page }) => page.clock.setFixedTime(new Date('2026-12-27T04:30:00+09:00')))

test('조직도 아래의 업무 분배표는 네 열 열한 행이고, 폭에 맞춰 표나 카드로 보인다', async ({ page }, info) => {
  await page.goto('/#/org')
  await expect(region(page, '전 부서 업무 분배표')).toBeVisible()
  const rows = table(page).locator('tbody tr')
  await expect(rows).toHaveCount(11)
  await expect(table(page).getByRole('columnheader')).toHaveText(['명령 키워드·유형', '담당 실·부·팀', '기본 자동화 경로', '승인 게이트'])
  for (const [i, name] of [...DIVISIONS, '보안실', '검수실', '법무실'].entries()) await expect(rows.nth(i).getByRole('cell').first()).toContainText(name)
  for (const team of TEAMS) await expect(rows.nth(4)).toContainText(team)
  await expect(rows.nth(8)).toContainText('원격·인프라팀')
  const wide = info.project.name === 'desktop'
  for (const width of wide ? [1280, 1024, 768] : [390, 360]) {
    await page.setViewportSize({ width, height: 800 })
    const tops = await rows.first().locator('th, td').evaluateAll((all) => new Set(all.map((el) => Math.round(el.getBoundingClientRect().top))).size)
    expect(tops, String(width)).toBe(wide ? 1 : 4) // 넓으면 네 칸이 한 줄, 좁으면 차례로 쌓인다.
    expect([await over(page), await outside(page)], String(width)).toEqual([0, []])
  }
})

test('헌법 화면은 제7조, 제8조, 제9조와 업무 분배 매트릭스를 더 보여 준다', async ({ page }) => {
  await page.goto('/#/charter')
  for (const name of [/^제1조 /, /^제5조 /, /^제7조 무료 혜택·만료권 자동 소진/, /^제8조 신규 사이트 Google 로그인 우선/, /^제9조 PC 의존 제거/]) await expect(page.getByRole('heading', { level: 3, name })).toBeVisible()
  await expect(region(page, '권한대행 서열과 자동 복귀')).toContainText('제6조')
  await expect(region(page, '업무 분배 매트릭스').locator('tbody tr')).toHaveCount(11)
  await expect(page.getByRole('region', { name: '오늘의 운영 체크리스트' })).toBeVisible()
})

test('#/constitution은 헌법 화면을 연다', async ({ page }) => {
  await page.goto('/#/constitution')
  await expect(page.locator('main h2').first()).toHaveText('5대 절대 헌법')
  await expect(page.locator('nav [aria-current="page"]')).toHaveAttribute('href', '#/charter')
})

test('조직진단과 명령창의 링크, 화면 명령이 모두 업무 분배표가 있는 조직도로 간다', async ({ page }) => {
  await page.goto('/#/diagnosis')
  const link = page.getByRole('link', { name: '업무 분배표 보기' })
  expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  await link.click()
  await expect(table(page)).toBeVisible()

  await page.goto('/#/overview')
  await go(page, 'costs')
  await page.keyboard.press('Control+k')
  const basis = page.getByRole('dialog').getByRole('link', { name: '전 부서 업무 분배표' })
  await expect(page.getByRole('dialog')).toContainText('분류 기준: 전 부서 업무 분배표')
  expect((await basis.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  await basis.click()
  await expect(page.getByRole('dialog')).toBeHidden()
  await expect(table(page)).toBeVisible()
  await page.goBack() // 닫힌 명령창은 히스토리에 남지 않고, 조직도 아래에는 개요만 있다.
  await expectTab(page, 'overview')

  await page.keyboard.press('Control+k')
  await page.getByLabel('화면 명령 또는 업무 지시').fill('업무 분배표')
  await page.keyboard.press('Enter')
  await expect(table(page)).toBeVisible()
})

test('보안실의 원격·인프라팀은 콘솔 일곱 곳과 Chrome 원격 데스크톱 링크를 둔다', async ({ page }) => {
  await page.goto('/#/security')
  await page.getByRole('button', { name: '원격·인프라', exact: true }).click()
  const hub = region(page, '관리자 콘솔 직행 허브')
  await expect(hub).toBeFocused()
  await expect(hub).toContainText('산하 원격·인프라팀')
  await expect(hub.getByRole('article')).toHaveCount(7)
  const card = hub.getByRole('article', { name: 'Chrome 원격 데스크톱' })
  await expect(card).toContainText('온라인')
  await expect(card).toContainText('본인 Google 계정으로 직접 인증')
  const link = card.getByRole('link')
  await expect(link).toHaveAttribute('href', 'https://remotedesktop.google.com/access')
  await expect(link).toHaveAttribute('target', '_blank')
  await expect(link).toHaveAttribute('rel', 'noopener noreferrer')
  expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44)
})

test('정보부는 네 팀의 공식 출처와 한계를 적고, 피드 네 묶음을 그대로 둔다', async ({ page }) => {
  await page.goto('/#/intel')
  const cards = region(page, '예하 4팀').getByRole('article')
  await expect(cards).toHaveCount(4)
  for (const [i, name] of TEAMS.entries()) {
    await expect(cards.nth(i)).toHaveAccessibleName(name)
    await expect(cards.nth(i)).toContainText('한계')
    for (const link of await cards.nth(i).getByRole('group', { name: `${name} 공식 출처` }).getByRole('link').all()) {
      await expect(link).toHaveAttribute('href', /^https:\/\//)
      await expect(link).toHaveAttribute('target', '_blank')
      await expect(link).toHaveAttribute('rel', 'noopener noreferrer')
      const box = (await link.boundingBox())!
      expect(Math.min(box.height, box.width)).toBeGreaterThanOrEqual(24)
      expect(box.height).toBeGreaterThanOrEqual(44)
    }
  }
  await expect(cards.nth(1)).toContainText('비공개·상업 정찰 영상')
  await expect(page.getByRole('region', { name: /^공개 OSINT/ }).getByRole('heading', { level: 3 })).toHaveText(['보안·CVE', 'AI·빅테크·오픈소스', '공개 우주·항공·기상', '국제안보·외교 보도'])
})

test('조직도는 직속 세 실과 여덟 부이고, 부는 넓으면 네 칸씩 두 줄이다', async ({ page }, info) => {
  await page.goto('/#/org')
  await expect(page.locator('.tree .direct .node > b')).toHaveText(['보안실', '검수실', '법무실'])
  const cards = page.locator('.tree .branches .node')
  await expect(cards.locator('b')).toHaveText(DIVISIONS)
  const boxes = await cards.evaluateAll((all) => all.map((el) => el.getBoundingClientRect().toJSON() as DOMRect))
  const columns = info.project.name === 'desktop' ? 4 : 2
  expect(new Set(boxes.map((b) => Math.round(b.top))).size).toBe(8 / columns)
  expect(new Set(boxes.map((b) => Math.round(b.width))).size).toBe(1)
})

test('열일곱 화면은 오늘이 기준일이고, 넘치거나 밖으로 나간 것과 갱신 필요가 없다', async ({ page }, info) => {
  await page.goto('/#/overview')
  await expect(page.getByRole('group', { name: '상황판 숫자 칩' })).toBeVisible() // 초슬림 상황판: 요약 보고 대신 숫자 칩·최근 보고
  await expect(page.getByTestId('app-version')).toHaveText('v2.26.7')
  await expect(page.locator('footer summary')).toContainText('v2.26.7')
  await go(page, 'schedule')
  await expect(page.locator('main .report').first().getByRole('group', { name: /^데이터 기준 / })).toHaveText('데이터 기준 2026-12-27')
  for (const [width, height] of info.project.name === 'desktop' ? [[1280, 720], [768, 1024]] : [[390, 700], [360, 700]]) {
    await page.setViewportSize({ width, height })
    for (const tab of Object.keys(TITLES) as Tab[]) {
      await go(page, tab)
      await expect(page.locator('main h2').first()).toHaveText(TITLES[tab][1])
      expect([await over(page), await outside(page)], `${tab} ${width}`).toEqual([0, []])
      if (width === 768) expect(new Set(await page.getByRole('navigation').getByRole('link').evaluateAll((all) => all.map((a) => a.getBoundingClientRect().top))).size, tab).toBe(1) // 메뉴 열일곱 개가 한 줄이다.
      await expect(page.getByText('갱신 필요'), tab).toHaveCount(0)
    }
  }
})
