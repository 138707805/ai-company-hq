import { expect, type Page } from '@playwright/test'
import { logIn, test } from './fixtures'

const at = '2026-12-29T05:00:00.000Z'
const PHONES = [[390, 844], [412, 915]] as const

async function openWall(page: Page) {
  await page.route('**/api/live', (route) => route.fulfill({ json: { rev: 0, items: [], at, events: [], agents: [], checks: [], acting: 'pickle', auto: true, transitions: [], autonomy: null } }))
  await page.route('**/api/commands?pending=1&limit=20&action=instruct', (route) => route.fulfill({ json: { configured: true, commands: [{ id: 'c1', at, action: 'instruct', status: 'running', text: '자료 정리', ai: ['muse'] }] } }))
  await page.route('**/api/relay?**', (route) => route.fulfill({ json: { configured: true, messages: Array.from({ length: 12 }, (_, i) => ({ id: `m${i}`, from: 'claude', to: 'all', topic: `공지 ${i}`, body: '확인할 내용입니다. '.repeat(8), needsReply: false, status: 'unread', createdAt: at })) } }))
  await page.goto('/#/security')
  await logIn(page)
  await page.goto('/#/wall?wall=1')
  await expect(page.locator('.wall-now')).toHaveText('대행 ON · 피클')
  await expect(page.locator('.wall-ais li')).toHaveText(['피클 총괄', '듀엣 대기', '뮤즈 작업 중', '닷츠 대기'])
}
/** 가로 넘침과 글자가 잘린 요소. 이름이 긴 줄(.c3-name)은 원래 말줄임이다. */
const cut = (page: Page, root: string) =>
  page.evaluate((selector) => {
    const box = document.querySelector<HTMLElement>(selector)!
    return {
      page: document.documentElement.scrollWidth - innerWidth,
      box: box.scrollWidth - box.clientWidth,
      text: [...box.querySelectorAll<HTMLElement>('*')].filter((el) => !el.matches('.c3-name, .sr, textarea, select, svg *') && el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).display !== 'inline').map((el) => el.className || el.tagName),
      wide: [...box.querySelectorAll<HTMLElement>('*')].filter((el) => el.getBoundingClientRect().right > innerWidth + 0.5).length,
    }
  }, root)
const FITS = { page: 0, box: 0, text: [], wide: 0 }

test('v2.27.1 4AI 점등 바: 위 20%를 비우고 시작하며, 폰은 2×2, 넓은 화면은 한 줄이고, 넘침·그림자·애니메이션이 없다', async ({ page }, info) => {
  await openWall(page)
  for (const [width, height] of info.project.name === 'desktop' ? [...PHONES, [480, 900], [1440, 900]] : PHONES) {
    await page.setViewportSize({ width, height })
    const d = await page.evaluate(() => {
      const rect = (el: Element) => el.getBoundingClientRect()
      const chips = [...document.querySelectorAll('.wall-ais li')]
      const lamps = [...document.querySelectorAll('.wall-ais .on > .wall-lamp')]
      return {
        top: rect(document.querySelector('.wall-now')!).top / innerHeight,
        rows: new Set(chips.map((c) => Math.round(rect(c).top))).size,
        chip: Math.min(...chips.map((c) => rect(c).height)),
        name: Math.min(...chips.map((c) => parseFloat(getComputedStyle(c.querySelector('b')!).fontSize))),
        lamp: Math.min(...lamps.map((l) => Math.min(rect(l).width, rect(l).height))),
        green: [...new Set(lamps.map((l) => getComputedStyle(l).backgroundColor))],
        effects: [...document.querySelectorAll('.wall, .wall *')].filter((el) => ['boxShadow', 'filter', 'backdropFilter'].some((k) => !['none', ''].includes(getComputedStyle(el)[k as 'filter']))).length,
        animations: document.getAnimations().length,
      }
    })
    expect(d.top, `${width}px 시계 자리`).toBeGreaterThanOrEqual(0.2)
    expect(d.top, `${width}px 시계 자리`).toBeLessThanOrEqual(0.24)
    expect(d, `${width}px`).toMatchObject({ rows: width < 480 ? 2 : 1, green: ['rgb(79, 212, 149)'], effects: 0, animations: 0 })
    expect(d.chip, `${width}px 칩 높이`).toBeGreaterThanOrEqual(64)
    expect(d.name, `${width}px 이름 크기`).toBeGreaterThanOrEqual(24)
    expect(d.lamp, `${width}px 점 지름`).toBeGreaterThanOrEqual(10)
    expect(await cut(page, '.wall'), `${width}px`).toEqual(FITS)
  }
})

test('v2.27.1 길게 누르기: 손가락으로 0.8초를 채워야 승인되고, 밀어서 벗어나거나 먼저 떼면 취소된다', async ({ page, context }, info) => {
  test.skip(info.project.name !== 'android', '손가락 누르기는 터치 화면에서만 본다')
  await page.route('**/api/command', (route) => route.fulfill({ json: { ok: true, id: 'c9' } }))
  await openWall(page)
  const button = page.getByRole('button', { name: 'Cell-Scientist 승인' })
  await button.scrollIntoViewIfNeeded()
  const cdp = await context.newCDPSession(page)
  const spot = async () => {
    const r = (await button.boundingBox())!
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
  }
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', at?: { x: number; y: number }) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: at ? [at] : [] })
  const hint = page.getByText('0.8초 길게 누르면 실행됩니다')

  await button.tap()
  await expect(hint).toBeVisible()
  await page.getByRole('button', { name: '알림 닫기' }).click()

  const at = await spot()
  await touch('touchStart', at)
  await expect(button).toHaveClass(/holding/)
  expect(await page.evaluate(() => document.getAnimations().map((a) => a.effect!.getTiming().duration))).toEqual([800]) // 막대 한 번뿐이다.
  await touch('touchMove', { x: at.x - 120, y: at.y })
  await expect(button).not.toHaveClass(/holding/)
  await page.waitForTimeout(1000)
  await touch('touchEnd')
  await expect(hint).toBeVisible()
  await expect(button).toBeVisible()

  await touch('touchStart', await spot())
  await page.waitForTimeout(1000)
  await touch('touchEnd')
  await expect(button).toHaveCount(0)
  await expect(page.getByText(/‘Cell-Scientist’ 승인 → /)).toBeVisible()
  await expect(page.getByRole('button', { name: / 승인$/ })).toHaveCount(2) // 올라온 다음 줄은 그대로다.
})

test('v2.27.1 벽의 링크는 새 창으로 열리고 벽은 그대로다. 새 창은 30초가 지나도 벽으로 끌려가지 않지만, 벽 창이 벗어나면 돌아온다', async ({ page }, info) => {
  await openWall(page)
  const opened = page.waitForEvent('popup')
  await page.getByRole('link', { name: '초안 Cell-Scientist' }).click()
  const popup = await opened
  await expect(popup.locator('main h2').first()).toHaveText('실시간 프로젝트 보드')
  expect(new URL(popup.url()).hash).toBe('#/projects?status=review')
  await expect(popup.getByRole('button', { name: '벽으로' })).toHaveCount(0)
  await expect(page.getByTestId('wall')).toBeVisible()
  await popup.reload() // 새로고침해도 그 창은 풀려 있다.
  await expect(popup.locator('main h2').first()).toHaveText('실시간 프로젝트 보드')
  await expect(popup.getByRole('button', { name: '벽으로' })).toHaveCount(0)
  await popup.close()

  await page.clock.install()
  await page.goto('/#/qa')
  const back = page.getByRole('button', { name: '벽으로' })
  for (const width of info.project.name === 'desktop' ? [390, 800, 1440] : [390, 412]) {
    await page.setViewportSize({ width, height: 844 })
    await expect(back).toBeInViewport({ ratio: 1 })
    // 헤더의 버튼·링크를 가리지 않는다.
    expect(
      await page.evaluate(() => {
        const b = document.querySelector('.to-wall')!.getBoundingClientRect()
        return [...document.querySelectorAll('header.top :is(a, button)')].filter((el) => {
          const r = el.getBoundingClientRect()
          return r.width && r.left < b.right && r.right > b.left && r.top < b.bottom && r.bottom > b.top
        }).length
      }),
      `${width}px`,
    ).toBe(0)
  }
  await page.clock.runFor(29_000)
  await page.keyboard.press('Tab')
  await page.clock.runFor(29_000)
  await expect(back).toBeVisible()
  await page.clock.runFor(1_500)
  await expect(page.getByTestId('wall')).toBeVisible()
  expect(new URL(page.url()).hash).toBe('#/wall')
})

test('v2.27.1 벽 위의 AI 쪽지함: 검은 창이 화면 안에 들어오고, 4AI 바를 가리지 않으며, 3칸은 넘겨서 모두 볼 수 있다', async ({ page }, info) => {
  await openWall(page)
  for (const [width, height] of info.project.name === 'desktop' ? [...PHONES, [1440, 900]] : PHONES) {
    await page.setViewportSize({ width, height })
    await page.locator('#c3-mail').click()
    const mail = page.getByRole('dialog', { name: 'AI 쪽지함' })
    await expect(mail).toBeVisible()
    const d = await page.evaluate(() => {
      const wall = document.querySelector<HTMLElement>('.wall')!
      const mail = document.querySelector<HTMLElement>('.wall-mail')!
      const top = mail.getBoundingClientRect().top
      const opened = wall.scrollTop
      const bar = document.querySelector('.wall-ais')!.getBoundingClientRect().bottom
      const boxes = [...document.querySelectorAll('.c3-box')].map((el) => {
        el.scrollIntoView({ block: 'end' })
        return el.getBoundingClientRect().bottom <= top + 1
      })
      return { opened, bar: bar <= top, boxes, bottom: mail.getBoundingClientRect().bottom <= innerHeight, scrolls: mail.scrollHeight > mail.clientHeight, bg: getComputedStyle(mail).backgroundColor, select: getComputedStyle(mail.querySelector('.relay-body')!).userSelect }
    })
    expect(d, `${width}px`).toEqual({ opened: 0, bar: true, boxes: [true, true, true], bottom: true, scrolls: true, bg: 'rgb(11, 11, 15)', select: 'text' })
    expect(await cut(page, '.wall-mail'), `${width}px`).toEqual(FITS)
    await mail.getByLabel('쪽지 본문').fill('입력됩니다')
    await expect(mail.getByLabel('쪽지 본문')).toHaveValue('입력됩니다')
    if (width === 390) await page.goBack()
    else await page.keyboard.press('Escape')
    await expect(mail).toHaveCount(0)
    expect(new URL(page.url()).hash).toBe('#/wall')
  }
})
