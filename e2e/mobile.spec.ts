import { expect, type Page } from '@playwright/test'
import { TITLES, go, openSettings, test, type Tab } from './fixtures'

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
      const open = page.getByRole('button', { name: '명령창 열기' })
      const bar = (await open.boundingBox())!
      expect(bar.height).toBeGreaterThanOrEqual(44)
      const header = (await page.getByRole('banner').boundingBox())!
      expect(bar.y).toBeGreaterThanOrEqual(0)
      expect(bar.y + bar.height).toBeLessThanOrEqual(header.y + header.height)
      expect(header.height).toBeLessThanOrEqual(60) // 헤더는 한 줄이다.
      await open.tap()
      for (let i = 0; i < 8; i++) {
        await page.getByLabel('화면 명령 또는 업무 지시').fill(`제안서 ${i} 써줘`)
        await page.getByRole('button', { name: '실행' }).tap()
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
