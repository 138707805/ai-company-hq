import { expect, type Page } from '@playwright/test'
import { CHIPS, TITLES, chips, expectLayer, expectTab, go, moreButton, openSettings, sheet, test, type Tab } from './fixtures'

const navTop = (page: Page) => page.getByRole('navigation').evaluate((el) => el.getBoundingClientRect().top)

for (const inset of [0, 34])
  test.describe(`safe-area ${inset}px`, () => {
    test.beforeEach(async ({ page }) => {
      const cdp = await page.context().newCDPSession(page)
      await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { bottom: inset } })
      await page.goto('/')
      expect(await page.getByRole('navigation').evaluate((el) => parseFloat(getComputedStyle(el).paddingBottom))).toBe(4 + inset)
    })

    test('초점을 받은 요소와 페이지 끝이 헤더와 탭바에 가리지 않는다', async ({ page }) => {
      for (const tab of Object.keys(TITLES) as Tab[]) {
        await go(page, tab)
        if (tab === 'projects') await page.locator('.card-actions details').last().locator('summary').click()
        if (tab === 'contests') await page.getByRole('button', { name: '새 항목 추가' }).click()
        await openSettings(page)
        const hidden = await page.evaluate(() => {
          const top = document.querySelector('header')!.getBoundingClientRect().bottom
          const bottom = document.querySelector('nav')!.getBoundingClientRect().top
          const covered = (el: Element) => {
            const r = el.getBoundingClientRect()
            return r.top < top || r.bottom > bottom ? [`${el.outerHTML.slice(0, 80)} ${r.top}~${r.bottom} (${top}~${bottom})`] : []
          }
          const all = [...document.querySelectorAll<HTMLElement>('main :is(a, button, input, select, textarea, summary), footer :is(summary, button)')].filter((el) => el.checkVisibility() && !el.matches(':disabled'))
          const result = all.flatMap((el) => {
            scrollTo(0, 0)
            el.focus()
            return covered(el)
          })
          const last = document.querySelector('footer button:last-of-type')!
          for (const block of ['end', 'nearest'] as const) {
            scrollTo(0, 0)
            last.scrollIntoView({ block })
            result.push(...covered(last))
          }
          scrollTo(0, document.documentElement.scrollHeight)
          return [...result, ...covered(last)]
        })
        expect(hidden, tab).toEqual([])
      }
    })

    test('명령 버튼은 헤더 안에 44px 이상으로 놓이고, 명령창은 탭바까지 내려오지 않는다', async ({ page }) => {
      const open = page.getByRole('banner').getByRole('button', { name: '명령창 열기' })
      const bar = (await open.boundingBox())!
      expect([bar.width, bar.height]).toEqual([44, 44])
      const header = (await page.getByRole('banner').boundingBox())!
      expect(bar.y).toBeGreaterThanOrEqual(0)
      expect(bar.y + bar.height).toBeLessThanOrEqual(header.y + header.height)
      expect(header.height).toBeLessThanOrEqual(56) // 헤더는 한 줄이다.
      await open.tap()
      for (let i = 0; i < 8; i++) {
        await page.getByLabel('화면 명령 또는 업무 지시').fill(`제안서 ${i} 써줘`)
        await page.getByRole('button', { name: '실행', exact: true }).tap()
      }
      const panel = (await page.getByRole('dialog').boundingBox())!
      expect(panel.y + panel.height).toBeLessThanOrEqual(await navTop(page))
      const small = await page.getByRole('dialog').evaluate((el) =>
        [...el.querySelectorAll('button, label.check, input:not([type=checkbox])')].filter((x) => x.getBoundingClientRect().height < 44).map((x) => x.outerHTML),
      )
      expect(small).toEqual([])
      expect(await page.getByRole('dialog').evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
    })

    test('알림과 확인창이 탭바에 가리지 않는다', async ({ page }) => {
      await openSettings(page)
      await page.getByRole('button', { name: '전체 데이터 초기화' }).click()
      const dialog = await page.getByRole('dialog').boundingBox()
      expect(dialog!.y + dialog!.height).toBeLessThanOrEqual(await navTop(page))
      await page.getByRole('button', { name: '확인' }).click()
      const notice = await page.locator('.notice p').boundingBox()
      expect(notice!.y + notice!.height).toBeLessThanOrEqual(await navTop(page))
    })
  })

const nav = (page: Page) => page.getByRole('navigation')
const over = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)

test.describe('하단 탭바와 더보기', () => {
  test.beforeEach(({ page }) => page.clock.setFixedTime(new Date('2026-12-25T17:30:00+09:00')))

  test('탭바는 링크 다섯과 더보기 버튼뿐이고, 360px에서도 칸마다 56px 높이에 이름이 잘리지 않는다', async ({ page }) => {
    for (const width of [390, 360]) {
      await page.setViewportSize({ width, height: 800 })
      await page.goto('/')
      const names = ['채팅', '상황판', '업무', '일정', '검수 대기 6건', '더보기']
      const items = nav(page).locator('a:visible, button:visible')
      await expect(items).toHaveCount(6)
      for (const [i, name] of names.entries()) {
        await expect(items.nth(i)).toHaveAccessibleName(name)
        await expect(items.nth(i)).toHaveRole(i < 5 ? 'link' : 'button')
        const box = (await items.nth(i).boundingBox())!
        expect(box.height, name).toBeGreaterThanOrEqual(56)
        expect(box.width, name).toBeGreaterThanOrEqual(56)
        expect(await items.nth(i).evaluate((el) => el.scrollWidth - el.clientWidth), name).toBeLessThanOrEqual(0)
      }
      expect(await nav(page).locator('svg:visible').evaluateAll((all) => all.map((el) => el.getBoundingClientRect().width))).toEqual([22, 22, 22, 22, 22, 22])
      await expect(moreButton(page)).toHaveAttribute('aria-haspopup', 'dialog')
      expect(await over(page)).toBe(0)
    }
  })

  test('업무와 더보기 탭은 그 안의 화면에서도 짙어진다', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' })
    await page.goto('/')
    const strong = () => nav(page).locator('a:visible, button:visible').evaluateAll((all) => all.flatMap((el, i) => (getComputedStyle(el).fontWeight === '700' && getComputedStyle(el).color === 'rgb(24, 24, 27)' ? [i] : [])))
    const HOME: Record<string, number> = { chat: 0, overview: 1, schedule: 3, qa: 4, org: 5, diagnosis: 5, proposals: 5, security: 5, legal: 5, intel: 5, costs: 5, benefits: 5, charter: 5 }
    for (const tab of Object.keys(TITLES) as Tab[]) {
      await go(page, tab)
      await expect.poll(strong, tab).toEqual([HOME[tab] ?? 2])
    }
    await go(page, 'overview')
    await moreButton(page).tap()
    await expect.poll(strong).toEqual([1, 5])
  })

  test('검수 배지는 검수를 요청하거나 판정하면 바로 바뀐다', async ({ page }) => {
    const badge = page.locator('nav .count')
    await page.goto('/#/projects?division=dev')
    await expect(badge).toBeInViewport({ ratio: 1 })
    await expect(badge).toHaveText('6 대기 6건')
    await page.getByRole('button', { name: 'IRONFRONT 검수 요청' }).click()
    await expect(nav(page).getByRole('link', { name: '검수 대기 7건', exact: true })).toBeVisible()
    await go(page, 'qa')
    await page.getByRole('button', { name: 'IRONFRONT 반려' }).click()
    await page.getByLabel(/^반려 사유/).fill('여백')
    await page.getByRole('button', { name: '반려 확정' }).click()
    await expect(nav(page).getByRole('link', { name: '검수 대기 6건', exact: true })).toBeVisible()
  })

  test('업무 칩으로 네 화면을 오가면 맨 위에서 열리고, 뒤로가기 한 번이면 채팅 첫 화면이다', async ({ page }) => {
    for (const width of [390, 360, 320]) {
      await page.setViewportSize({ width, height: 700 })
      await page.goto('about:blank')
      await page.goto('/')
      await go(page, 'projects')
      const before = await page.evaluate('history.length')
      for (const tab of ['contests', 'media', 'career', 'projects'] as const) {
        await page.evaluate(() => scrollTo(0, 60))
        await chips(page).getByRole('link', { name: CHIPS[tab], exact: true }).tap()
        await expectTab(page, tab)
        expect(await page.evaluate('scrollY')).toBe(0)
        await expect(chips(page).locator('[aria-current="page"]')).toHaveText(CHIPS[tab])
        const boxes = await chips(page).getByRole('link').evaluateAll((all) => all.map((a) => ({ ...(a.getBoundingClientRect().toJSON() as DOMRect), cut: a.scrollWidth > a.clientWidth })))
        expect(boxes).toHaveLength(4)
        for (const box of boxes) {
          expect(box.top).toBe(boxes[0].top)
          expect(box.width).toBeCloseTo(boxes[0].width, 0)
          expect(box.height).toBeGreaterThanOrEqual(44)
          expect(box.cut).toBe(false)
        }
        const title = (await page.locator('main h2').first().boundingBox())!
        expect(title.y).toBeGreaterThanOrEqual(boxes[0].bottom)
        expect(await over(page)).toBe(0)
      }
      expect(await page.evaluate('history.length')).toBe(before)
      await page.goBack()
      await expectTab(page, 'chat')
    }
  })

  test('더보기 시트의 아홉 화면은 누르면 열리면서 시트가 닫히고, 뒤로가기 한 번이면 채팅 첫 화면이다', async ({ page }) => {
    await page.goto('/')
    for (const [tab, name] of [['org', '조직도'], ['diagnosis', '조직진단'], ['proposals', '제안·개선함'], ['security', '보안실'], ['legal', '법무실'], ['intel', '정보부'], ['costs', '비용'], ['benefits', '실익관리부'], ['charter', '헌법·SOP']] as const) {
      await moreButton(page).tap()
      await expectLayer(page, 1)
      const row = sheet(page).getByRole('link', { name, exact: true })
      await expect(row).not.toHaveAttribute('aria-current')
      await row.tap()
      await expect(sheet(page)).toBeHidden()
      await expectTab(page, tab)
      await expectLayer(page, 0)
      await moreButton(page).tap()
      await expect(row).toHaveAttribute('aria-current', 'page')
      await expect(row).toContainText('현재')
      await row.tap() // 지금 화면을 다시 눌러도 시트는 닫힌다.
      await expect(sheet(page)).toBeHidden()
      await expectLayer(page, 0)
      await expectTab(page, tab)
      await page.goBack()
      await expectTab(page, 'chat')
    }
  })

  test('시트는 화면 아래에 붙고, 초점을 안에 두며, 행은 52px 이상이고 탭바보다 위에 뜬다', async ({ page }) => {
    for (const [width, height] of [[390, 700], [320, 480]]) {
      await page.setViewportSize({ width, height })
      await page.goto('/')
      await moreButton(page).tap()
      await sheet(page).evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)))
      const box = (await sheet(page).boundingBox())!
      expect([box.x, box.width, box.y + box.height]).toEqual([0, width, height])
      expect(await sheet(page).evaluate((el) => el.contains(document.activeElement))).toBe(true)
      await expect(moreButton(page)).toHaveAttribute('aria-expanded', 'true')
      const rows = sheet(page).getByRole('listitem').locator('a, button')
      await expect(rows).toHaveCount(10)
      for (const row of await rows.all()) {
        await row.scrollIntoViewIfNeeded()
        await row.click({ trial: true })
        expect((await row.boundingBox())!.height).toBeGreaterThanOrEqual(52)
      }
      const close = (await page.getByRole('button', { name: '더보기 닫기' }).boundingBox())!
      expect(Math.min(close.width, close.height)).toBeGreaterThanOrEqual(44)
      expect(await sheet(page).evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
    }
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await expect(sheet(page)).toHaveCSS('animation-name', 'none')
  })

  test('뒤로가기와 Escape, 닫기, 바깥 누르기는 시트만 닫고, 그다음 뒤로가기가 채팅 첫 화면으로 간다', async ({ page }) => {
    await page.goto('/')
    await go(page, 'contests')
    const ways = [
      () => page.goBack(),
      () => page.keyboard.press('Escape'),
      () => page.getByRole('button', { name: '더보기 닫기' }).tap(),
      () => page.touchscreen.tap(195, 100),
      () => sheet(page).evaluate((el: HTMLDialogElement) => el.close()), // 안드로이드 Chrome의 뒤로가기와 같은 경로
    ]
    for (const close of ways) {
      await moreButton(page).tap()
      await expect(sheet(page)).toBeVisible()
      await expectLayer(page, 1)
      await close()
      await expect(sheet(page)).toBeHidden()
      await expect(moreButton(page)).toBeFocused()
      await expectLayer(page, 0)
      await expectTab(page, 'contests')
    }
    await page.goBack()
    await expectTab(page, 'chat')
  })

  test('저장 안내·설정 행은 시트를 닫고 화면 맨 아래의 설정을 펴서 보여 준다', async ({ page }) => {
    await page.goto('/')
    await go(page, 'schedule')
    for (let i = 0; i < 2; i++) {
      await page.evaluate(() => scrollTo(0, 0))
      await moreButton(page).tap()
      await sheet(page).getByRole('button', { name: '저장 안내·설정' }).tap()
      await expect(sheet(page)).toBeHidden()
      await expect(page.locator('footer details')).toHaveJSProperty('open', true) // 이미 펴져 있어도 접히지 않는다.
      await expectLayer(page, 0)
      for (const name of ['JSON 내보내기', 'JSON 가져오기', '전체 데이터 초기화']) {
        const button = page.getByRole('button', { name })
        await expect(button).toBeInViewport({ ratio: 1 })
        const box = (await button.boundingBox())!
        expect(box.y + box.height).toBeLessThanOrEqual(await navTop(page))
      }
      await expect(page.locator('footer summary')).toBeFocused()
    }
    await expectTab(page, 'schedule')
    await page.goBack()
    await expectTab(page, 'chat')
  })
})

for (const [width, height, judged] of [[390, 700], [360, 800], [390, 844], [390, 700, '검수 통과·반려가 쌓인 뒤 ']] as const)
  test(`${judged ?? ''}${width}×${height}의 첫 화면은 채팅이고, 상황판에는 내 결재 대기 칸이 스크롤 없이 다 보이고 숫자 칩 세 개와 최근 보고 3줄이 그 아래에 있다`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await page.clock.setFixedTime(new Date('2026-12-25T17:30:00+09:00'))
    if (judged)
      await page.addInitScript(() => {
        const [pass, at] = [{ gates: ['rule', 'facts', 'look', 'anti', 'ceo'], verdict: 'pass' }, '2026-12-25T08:30:00.000Z']
        const marks = { ...Object.fromEntries(['cell-scientist-v3', 'orbit-scientist', 'sangju-v3', 'lovefruit-ab', 'daesung-ad'].map((id) => [id, { ...pass, at }])), 'yuncho-v2': { gates: [], verdict: 'reject', reason: '여백', at } }
        localStorage.setItem('ai-company-hq:v1:qa', JSON.stringify({ requests: [], marks }))
      })
    await page.goto('/')
    await expectTab(page, 'chat')
    await expect(page.getByRole('link', { name: /— 상황판 열기$/ })).toBeInViewport({ ratio: 1 })
    await go(page, 'overview')
    // 중복 배지·긴급 배너·요약 보고·KPI 없이 3칸 관제판(v2.27.0), 숫자 칩 3개, 최근 보고 3줄 차례이고 상세 현황은 접혀 있다.
    await expect(page.locator('.report, .kpi, .urgent, .mode-on')).toHaveCount(0)
    await expect(page.locator('main a.board-chip')).toHaveCount(3)
    await expect(page.locator('details.board-more')).not.toHaveAttribute('open', '')
    await expect(page.getByRole('region', { name: '최근 보고' }).getByRole('heading', { level: 3 })).toHaveText('최근 보고')
    const safe = await page.evaluate(() => {
      const [top, bottom] = [document.querySelector('header')!.getBoundingClientRect().bottom, document.querySelector('nav')!.getBoundingClientRect().top]
      const rects = [document.querySelector('main .c3-box')!].map((el) => el.getBoundingClientRect())
      const order = [...document.querySelectorAll('main .control3, main a.board-chip, main section.day')].map((el) => el.classList[0] === 'card' ? 'day' : el.classList[0])
      return { order, hidden: rects.filter((r) => r.top < top || r.bottom > bottom || r.left < 0 || r.right > innerWidth).length, scroll: scrollY }
    })
    expect(safe).toEqual({ order: ['control3', 'board-chip', 'board-chip', 'board-chip', 'day'], hidden: 0, scroll: 0 })
    expect(await over(page)).toBe(0)
  })

test('320×640에서도 어느 화면이든 가로로 넘치지 않고, 헤더는 56px 이하 한 줄이다', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 })
  await page.goto('/')
  for (const tab of Object.keys(TITLES) as Tab[]) {
    await go(page, tab)
    expect(await over(page), tab).toBe(0)
  }
  expect((await page.getByRole('banner').boundingBox())!.height).toBeLessThanOrEqual(56)
})
