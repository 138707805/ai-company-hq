import { expect, type Page } from '@playwright/test'
import { API, TITLES, go, logIn, sessionOf, test, type Tab } from './fixtures'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

test.beforeEach(({ page }) => page.clock.setFixedTime(new Date('2026-12-26T21:40:00+09:00')))

/** 틀린 토큰의 401은 일부러 낸 것이라, 그 응답과 거기 딸린 콘솔 기록만 봐준다. */
const refused = test.extend({
  clean: async ({ page, baseURL }, use) => {
    const problems: string[] = []
    page.on('console', (m) => m.type() === 'error' && !m.text().includes('401 (Unauthorized)') && problems.push(m.text()))
    page.on('pageerror', (e) => problems.push(e.message))
    page.on('response', (r) => r.status() >= 400 && r.status() !== 401 && problems.push(`${r.status()}: ${r.url()}`))
    page.on('request', (r) => /^https?:/.test(r.url()) && !r.url().startsWith(baseURL!) && problems.push(`external: ${r.url()}`))
    await use()
    expect(problems).toEqual([])
  },
})

refused('연결 확인은 로그인했을 때만 KV 연결됨으로 바뀌고, 토큰이 틀리거나 로그인이 풀리면 이유를 알리며 연결 표시를 푼다', async ({ page }) => {
  const calls: { path: string; token?: string }[] = []
  await page.route(API, async (route) => {
    const path = new URL(route.request().url()).pathname
    if (!['/api/live', '/api/providers'].includes(path)) calls.push({ path, token: route.request().headers().authorization })
    await route.fulfill(
      (await sessionOf(page.context()))
        ? { json: { configured: true, state: { updatedAt: '2026-12-26T12:30:00.000Z' }, updatedAt: '2026-12-26T12:30:00.000Z', freshness: {} } }
        : { status: 401, json: { error: 'unauthorized' } },
    )
  })
  await page.goto('/#/security')
  const card = page.getByRole('region', { name: 'KV 직결 현황' })
  const rejected = async () => {
    await expect(card.getByRole('status')).toContainText('로그인이 필요합니다. CEO 토큰으로 로그인해 주세요')
    await expect(card).toContainText('KV 미연결')
    await expect(card).not.toContainText('KV 연결됨')
    await expect(card).not.toContainText('마지막 동기화')
  }
  await button(page, '연결 확인').click()
  await rejected()
  expect(calls).toEqual([{ path: '/api/state', token: undefined }])
  await page.getByLabel('CEO 토큰').fill('wrong-value')
  await button(page, '로그인').click()
  await expect(card.getByRole('alert')).toHaveText('CEO 토큰이 맞지 않습니다. 다시 확인해 주세요')
  await rejected()

  await logIn(page)
  await button(page, '연결 확인').click()
  await expect(card).toContainText('KV 연결됨')
  await expect(card).toContainText('마지막 동기화 2026-12-26 21:30 KST')

  await page.context().clearCookies() // 연결됐던 뒤에도 로그인이 풀리면 푼다.
  await button(page, '연결 확인').click()
  await rejected()
  expect(calls.map((c) => c.path)).toEqual(['/api/state', '/api/push/status', '/api/state', '/api/state']) // 한 번 누르면 한 번만 부르고, 로그인하면 알림 상태를 한 번 읽는다.
  expect(await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }, location.href]))).not.toMatch(/e2e-only-value|wrong-value/)
})

// 1280·1024는 100%, 1152·819는 각각 1440·1024 화면을 브라우저에서 125%로 키운 너비다.
const WIDTHS = { desktop: [819, 1024, 1152, 1280, 1440, 1920], android: [360, 390] }
const widths = (project: string) => WIDTHS[project as keyof typeof WIDTHS]
const height = (width: number) => (width < 768 ? 700 : 900)

for (const tab of ['overview', 'org'] as const)
  test(`#/${tab}의 조직도는 어느 너비에서도 잘리지 않고, 직속은 비서실 아래 가운데에 균등하며, 부 칸은 높이가 같다`, async ({ page }, info) => {
    const phone = info.project.name === 'android'
    await page.goto(`/#/${tab}`)
    // 2.22.0 상황판의 조직도는 상세 현황 안에 있어, 좁은 폰에서는 상세 현황을 먼저 편다.
    if (tab === 'overview' && !(await page.locator('details.board-more').evaluate((el: HTMLDetailsElement) => el.open))) await page.locator('details.board-more > summary').click()
    const tree = page.getByRole('list', { name: '전사 조직도' })
    await expect(tree.locator('.node').last()).toContainText('만료 혜택 2·지원금 0')
    await expect(tree).toContainText('$171.78 · −725분')
    await expect(tree).toContainText('완료 자산 4편')
    for (const width of widths(info.project.name)) {
      await page.setViewportSize({ width, height: height(width) })
      const { over, texts, nodes, links } = await page.evaluate(() => {
        const box = (el: Element) => el.getBoundingClientRect().toJSON() as DOMRect
        const section = document.querySelector('.tree')!.closest('section, main')!
        return {
          over: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          texts: [...section.querySelectorAll('.head :is(h2, p)')].map(box),
          nodes: [...document.querySelectorAll('.tree .node')].map(box),
          links: [...document.querySelectorAll('.tree a')].map(box),
        }
      })
      expect(over, String(width)).toBe(0)
      expect(texts.length).toBeGreaterThanOrEqual(1) // 제목(상황판은 초슬림이라 붉은 선 안내 글이 없다)
      for (const box of [...texts, ...nodes]) {
        expect(box.left, String(width)).toBeGreaterThanOrEqual(0)
        expect(box.right, String(width)).toBeLessThanOrEqual(width)
      }
      for (const box of links) expect(box.height, String(width)).toBeGreaterThanOrEqual(44)

      const [ceo, secretariat, ...rest] = nodes
      const [direct, divisions] = [rest.slice(0, 3), rest.slice(3)]
      const middle = (box: DOMRect) => box.left + box.width / 2
      const spread = (values: number[]) => Math.max(...values) - Math.min(...values)
      expect(spread([ceo, secretariat, direct[1]].map(middle)), String(width)).toBeLessThan(1)
      expect(Math.abs(middle(direct[0]) + middle(direct[2]) - 2 * middle(secretariat)), String(width)).toBeLessThan(1)
      expect(spread(direct.map((box) => box.width)), String(width)).toBeLessThan(1)
      expect(spread(direct.map((box) => box.height)), String(width)).toBeLessThan(1)
      expect(Math.min(...direct.map((box) => box.top)), String(width)).toBeGreaterThan(secretariat.bottom)
      expect(Math.min(...divisions.map((box) => box.top)), String(width)).toBeGreaterThan(direct[0].bottom)
      expect(spread(divisions.map((box) => box.height)), String(width)).toBeLessThan(1)
      expect(spread(divisions.map((box) => box.width)), String(width)).toBeLessThan(1)
      const columns = phone || width < 1000 ? 2 : 4
      expect(new Set(divisions.map((box) => Math.round(box.left))).size, String(width)).toBe(columns)
      expect(Math.abs(middle(divisions[0]) + middle(divisions[columns - 1]) - 2 * middle(secretariat)), String(width)).toBeLessThan(1)
    }
  })

test('모든 화면이 어느 너비에서도 좌우로 잘리거나 넘치지 않고, 카드 밖으로 글이 새지 않으며, 본문이 가운데에 놓인다', async ({ page }, info) => {
  await page.goto('/#/overview')
  for (const tab of Object.keys(TITLES) as Tab[]) {
    await page.setViewportSize({ width: widths(info.project.name).at(-1)!, height: 900 })
    await go(page, tab)
    await expect(page.locator('main h2').first()).toHaveText(TITLES[tab][1])
    for (const width of widths(info.project.name)) {
      await page.setViewportSize({ width, height: height(width) })
      const found = await page.evaluate(() => {
        const main = document.querySelector('main')!.getBoundingClientRect()
        const header = document.querySelector('header')!.getBoundingClientRect()
        const start = header.height >= innerHeight ? header.right : 0 // 넓은 화면의 헤더는 왼쪽 사이드바다.
        const shown = (el: Element) => el.checkVisibility() && !el.closest('.sr, .skip, thead')
        const name = (el: Element) => `${el.tagName}.${el.getAttribute('class')} ${el.textContent.slice(0, 30)}`
        return {
          over: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          out: [...document.querySelectorAll('body *')].filter((el) => shown(el) && el.getBoundingClientRect().width && (el.getBoundingClientRect().left < -0.5 || el.getBoundingClientRect().right > innerWidth + 0.5)).map(name),
          spill: [...document.querySelectorAll('main :is(.card, .orders, .plans > li, .report, .node)')].filter((el) => shown(el) && el.scrollWidth > el.clientWidth + 1).map(name),
          center: Math.round(main.left - start - (innerWidth - main.right)),
        }
      })
      expect(found, `${tab} ${width}`).toEqual({ over: 0, out: [], spill: [], center: 0 })
    }
  }
})

test('글자만 크게 확대해도 메뉴가 화면을 옆으로 밀어 조직도 제목을 자르지 않는다', async ({ page }, info) => {
  await page.goto('/#/org')
  await page.evaluate(() => (document.documentElement.style.fontSize = '150%'))
  for (const width of widths(info.project.name)) {
    await page.setViewportSize({ width, height: height(width) })
    const found = await page.evaluate(() => ({ over: document.documentElement.scrollWidth - document.documentElement.clientWidth, left: document.querySelector('main h2')!.getBoundingClientRect().left >= 0 }))
    expect(found, String(width)).toEqual({ over: 0, left: true })
  }
})

test('기준일에는 갱신 필요가 어디에도 없고, 끝난 GenRank는 마감에 세지 않는다', async ({ page }) => {
  await page.goto('/#/overview')
  for (const tab of ['overview', 'schedule', 'costs', 'contests', 'security', 'intel', 'legal'] as const) {
    await go(page, tab)
    if (tab === 'overview') await expect(page.getByRole('group', { name: '상황판 숫자 칩' })).toBeVisible() // 초슬림 상황판에는 요약 보고 카드가 없다.
    else await expect(page.locator('main .report').first().getByRole('group', { name: /^데이터 기준 2026-12-27/ })).toBeVisible()
    await expect(page.getByText('갱신 필요')).toHaveCount(0)
  }
  await go(page, 'contests')
  await expect(page.getByRole('button', { name: 'GenRank 동네 호명부 수정' })).toBeHidden()
  await page.getByText('완료한 항목 1개').click()
  await expect(page.getByRole('button', { name: 'GenRank 동네 호명부 수정' })).toBeVisible()
})
