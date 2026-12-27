import { expect, type Locator } from '@playwright/test'
import { TITLES, fillPersonal, go, openBoardDetails, openSettings, test, type Tab } from './fixtures'

const HOT = 'rgb(221, 74, 44)'
const OK = 'rgb(93, 135, 118)'

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-25T17:30:00+09:00'))
  await page.emulateMedia({ colorScheme: 'light' })
})

const color = (target: Locator, pseudo?: string) => target.evaluate((el, p) => getComputedStyle(el, p).backgroundColor, pseudo)

test('구성비 막대는 개수만큼의 너비로 나뉘고, 게이지는 값만큼 차며 95%부터만 주홍이다', async ({ page }) => {
  await page.goto('/#/overview')
  await openBoardDetails(page)
  const widths = await page.locator('.segments i').evaluateAll((all) => all.map((el) => el.getBoundingClientRect().width))
  expect(widths).toHaveLength(3)
  expect(widths[0]).toBeCloseTo(widths[1], 0)
  expect(widths[2] / widths[1]).toBeCloseTo(4 / 3, 1)
  const card = page.getByRole('region', { name: /^비용·한도/ })
  for (const [name, value, fill] of [['Claude Console', 95, HOT], ['Claude Code 5시간', 32, OK], ['Claude Code 주간', 27, OK], ['GitHub Actions', 100, HOT], ['Google Flow 오늘', 0, OK]] as const) {
    const bar = card.getByRole('progressbar', { name: `${name} 진행률` })
    expect(await color(bar.locator('i')), name).toBe(fill)
    await expect.poll(() => bar.evaluate((el) => Math.round((el.firstElementChild!.getBoundingClientRect().width / el.getBoundingClientRect().width) * 100)), name).toBe(value)
  }
  await card.getByRole('link').click()
  await expect(page.locator('main h2').first()).toHaveText(TITLES.costs[1])
})

test('상태 배지는 같은 필에 점의 색으로 나뉘고, 승인 대기만 주홍이다', async ({ page }) => {
  await page.goto('/#/projects')
  await page.getByRole('button', { name: '리스트' }).click()
  const [active, review, done] = ['active', 'review', 'done'].map((status) => page.locator(`.list .badge.${status}`).first())
  expect(await color(active, '::before')).toBe(OK)
  expect(await color(review, '::before')).toBe(HOT)
  for (const calm of [OK, HOT]) expect(await color(done, '::before')).not.toBe(calm)
  expect(await color(active)).toBe(await color(done))
  expect(await color(review)).not.toBe(await color(active))
  for (const badge of [active, review, done]) expect(await badge.evaluate((el) => parseFloat(getComputedStyle(el).borderRadius))).toBeGreaterThan(100)
})

test('교대근무는 오늘을 테두리로 짚고, 야간근무와 겹친 일정은 점이 아니라 필로 표시한다', async ({ page }, info) => {
  await fillPersonal(page)
  await page.goto('/#/schedule')
  const table = page.getByRole('table', { name: '날짜별 근무와 일정' })
  const today = table.locator('[aria-current="date"]')
  await expect(today).toHaveCount(1)
  await expect(today).toContainText('오늘')
  expect(await today.evaluate((el) => getComputedStyle(el).boxShadow)).toContain('inset')
  const size = (el: Locator) => el.first().evaluate((x) => [x.getBoundingClientRect().width, x.getBoundingClientRect().height])
  await page.getByRole('button', { name: '다음 2주' }).click()
  const [dot, pill] = [await size(table.locator('.mark:not(.hot)')), await size(table.locator('.mark.hot'))]
  expect(dot[0]).toBe(dot[1])
  expect(pill[0]).toBeGreaterThanOrEqual(pill[1] * 2)
  await expect(table.locator('.marks small').first()).toBeVisible({ visible: info.project.name === 'desktop' }) // 좁은 칸에는 이름 대신 표식만 둔다.
  expect(await table.locator('.marks small').evaluateAll((all) => all.filter((el) => el.getBoundingClientRect().right > el.closest('td')!.getBoundingClientRect().right).length)).toBe(0) // 긴 이름은 칸 안에서 줄인다.
  const night = await color(table.locator('.shift.night').first())
  for (const other of ['.day', '.off']) expect(await color(table.locator(`.shift${other}`).first())).not.toBe(night)
})

test('저장 안내·설정은 모든 화면에서 접혀 있고, 펴면 버튼 세 개가 44px 이상으로 온전히 보인다', async ({ page }) => {
  await page.goto('/')
  const settings = page.locator('footer details')
  for (const tab of Object.keys(TITLES) as Tab[]) {
    await go(page, tab)
    await expect(settings, tab).toHaveJSProperty('open', false)
    await expect(settings.getByRole('button')).toHaveCount(0)
    await openSettings(page)
    for (const name of ['JSON 내보내기', 'JSON 가져오기', '전체 데이터 초기화']) {
      const button = settings.getByRole('button', { name })
      await expect(button).toBeInViewport({ ratio: 1 })
      await button.click({ trial: true }) // 탭바나 다른 요소에 가리면 실패한다.
      expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44)
    }
  }
})

test('첫 화면에서 겹치거나 잘리는 글이 없다', async ({ page }, info) => {
  await page.goto('/')
  for (const theme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: theme })
    for (const tab of ['overview', 'org', 'costs'] as const) {
      await go(page, tab)
      const found = await page.evaluate(() => {
        const hidden = (el: Element | null): boolean => Boolean(el) && (getComputedStyle(el!).clipPath !== 'none' || hidden(el!.parentElement)) // 화면 읽기 프로그램에만 들리는 글
        const shown = [...document.querySelectorAll<HTMLElement>('header *, main *, footer *')].filter((el) => el.checkVisibility() && !hidden(el))
        const texts = shown.flatMap((el) => [...el.childNodes].filter((n) => n.nodeType === 3 && n.textContent!.trim()).flatMap((n) => {
          const range = document.createRange()
          range.selectNodeContents(n)
          return [...range.getClientRects()].map((r) => ({ el, r, text: n.textContent!.trim() }))
        }))
        const chrome = (el: Element) => Boolean(el.closest('header'))
        const meet = (a: DOMRect, b: DOMRect) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 4 // 줄 간격이 좁은 두 줄의 글상자는 조금 겹친다.
        return {
          over: document.documentElement.scrollWidth - innerWidth,
          outside: texts.filter(({ r }) => r.left < 0 || r.right > innerWidth + 1).map(({ text }) => text),
          clipped: shown.filter((el) => el.matches('.node, .badge, button, nav a, h2, h3, dd, dt') && getComputedStyle(el).display !== 'inline' && el.scrollWidth > el.clientWidth + 1).map((el) => el.textContent),
          // 고정된 헤더와 탭바는 화면 아래의 본문 위에 떠 있으니 서로 다른 층끼리는 견주지 않는다.
          overlap: texts.flatMap((a, i) => texts.slice(i + 1).filter((b) => a.el !== b.el && chrome(a.el) === chrome(b.el) && meet(a.r, b.r)).map((b) => `${a.text} / ${b.text}`)),
          fixed: [...document.querySelectorAll('body *')].filter((el) => getComputedStyle(el).position === 'fixed').map((el) => el.tagName),
        }
      })
      expect(found, `${tab} ${theme}`).toEqual({ over: 0, outside: [], clipped: [], overlap: [], fixed: [info.project.name === 'desktop' ? 'HEADER' : 'NAV'] })
    }
  }
})

test('넓은 화면은 왼쪽 사이드바에 17개 화면이 다 보이고, 모바일은 탭바에 링크 다섯과 더보기만 둔다', async ({ page }, info) => {
  await page.goto('/')
  const links = page.getByRole('navigation').getByRole('link')
  const [nav, main] = [(await page.getByRole('navigation').boundingBox())!, (await page.getByRole('main').boundingBox())!]
  if (info.project.name === 'desktop') {
    await expect(links).toHaveCount(17)
    for (const [i, [name]] of Object.values(TITLES).entries()) await expect(links.nth(i)).toHaveAccessibleName(name)
    for (const link of await links.all()) await expect(link).toBeInViewport({ ratio: 1 })
    expect(nav.x + nav.width).toBeLessThanOrEqual(main.x)
  } else {
    await expect(links).toHaveCount(5)
    await expect(page.getByRole('navigation').getByRole('button')).toHaveCount(1)
    expect(nav.y + nav.height).toBe(844)
  }
})

test('768px부터는 17개 탭과 글자가 있는 명령 버튼을 두고, 하단 탭바의 것은 하나도 나오지 않는다', async ({ page }) => {
  await page.goto('/#/contests')
  for (const width of [768, 1199, 1200, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    const nav = page.getByRole('navigation')
    const links = nav.getByRole('link')
    await expect(links).toHaveText(Object.values(TITLES).map(([name]) => name), { useInnerText: true })
    for (const link of await links.all()) await expect(link).toBeInViewport({ ratio: 1 })
    const tops = await links.evaluateAll((all) => new Set(all.map((a) => a.getBoundingClientRect().top)).size)
    expect(tops, String(width)).toBe(width < 1200 ? 1 : 17)
    await expect(nav.getByRole('button')).toHaveCount(0)
    for (const mobile of ['.narrow', '.count', '.work']) for (const el of await page.locator(mobile).all()) await expect(el).toBeHidden()
    const command = page.getByRole('banner').getByRole('button', { name: '명령창 열기', exact: true })
    await expect(command).toHaveText(/명령창 열기\s*Ctrl\/⌘ K/, { useInnerText: true })
    expect((await command.boundingBox())!.width).toBeGreaterThan(120)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), String(width)).toBe(0)
  }
})
