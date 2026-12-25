import { expect, type Page } from '@playwright/test'
import { TITLES, go, test, type Tab } from './fixtures'

const navTop = (page: Page) => page.getByRole('navigation').evaluate((el) => el.getBoundingClientRect().top)

for (const inset of [0, 34])
  test.describe(`safe-area ${inset}px`, () => {
    test.beforeEach(async ({ page }) => {
      const cdp = await page.context().newCDPSession(page)
      await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { bottom: inset } })
      await page.goto('/')
      expect(await page.getByRole('navigation').evaluate((el) => parseFloat(getComputedStyle(el).paddingBottom))).toBe(4 + inset)
    })

    test('초점을 받은 요소와 페이지 끝이 헤더나 탭바에 가리지 않는다', async ({ page }) => {
      for (const tab of Object.keys(TITLES) as Tab[]) {
        await go(page, tab)
        if (tab === 'projects') await page.locator('.card-actions details').last().locator('summary').click()
        if (tab === 'contests') await page.getByRole('button', { name: '새 항목 추가' }).click()
        const hidden = await page.evaluate(() => {
          const top = document.querySelector('header')!.getBoundingClientRect().bottom
          const bottom = document.querySelector('nav')!.getBoundingClientRect().top
          const covered = (el: Element) => {
            const r = el.getBoundingClientRect()
            return r.top < top || r.bottom > bottom ? [`${el.outerHTML.slice(0, 80)} ${r.top}~${r.bottom} (${top}~${bottom})`] : []
          }
          const all = [...document.querySelectorAll<HTMLElement>('main :is(a, button, input, select, textarea, summary), footer button')].filter((el) => el.checkVisibility() && !el.matches(':disabled'))
          const result = all.flatMap((el) => {
            scrollTo(0, 0)
            el.focus()
            return covered(el)
          })
          const last = document.querySelector('footer span')!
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

    test('알림과 확인창이 탭바에 가리지 않는다', async ({ page }) => {
      await page.getByRole('button', { name: '전체 데이터 초기화' }).click()
      const dialog = await page.getByRole('dialog').boundingBox()
      expect(dialog!.y + dialog!.height).toBeLessThanOrEqual(await navTop(page))
      await page.getByRole('button', { name: '확인' }).click()
      const notice = await page.locator('.notice p').boundingBox()
      expect(notice!.y + notice!.height).toBeLessThanOrEqual(await navTop(page))
    })
  })
