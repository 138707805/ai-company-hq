import { expect } from '@playwright/test'
import { test } from './fixtures'

test('v2.26.4 #/wall: 배경 상자가 화면보다 짧게 멈춰도 바탕은 밀리지 않고, 밝은 바탕 없이 맨 아래까지 스크롤된다', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 })
  await page.goto('/#/wall')
  await expect(page.getByTestId('wall')).toBeVisible()
  // 폰에서 본 상태: 화면은 780px인데 배경 상자만 가로일 때 높이(360px)에 멈춰 있다.
  await page.addStyleTag({ content: '.wall { bottom: auto !important; height: 360px !important; }' })
  const stuck = await page.evaluate(() => {
    const wall = document.querySelector<HTMLElement>('.wall')!
    wall.scrollTop = 9999
    window.scrollTo(0, 9999)
    return {
      height: wall.getBoundingClientRect().height,
      moved: [wall.scrollTop > 0, window.scrollY], // v2.27.0: 배경 상자 안만 세로로 스크롤된다.
      page: getComputedStyle(document.documentElement).backgroundColor,
      cut: [...document.querySelectorAll('.wall-links a')].filter((el) => {
        const r = el.getBoundingClientRect()
        return r.top < 0 || r.bottom > 360
      }).length,
    }
  })
  expect(stuck).toEqual({ height: 360, moved: [true, 0], page: 'rgb(6, 6, 8)', cut: 0 })
})

test('v2.26.4 #/wall을 나가면 바탕색과 스크롤이 원래대로 돌아온다', async ({ page }) => {
  await page.goto('/#/wall')
  await expect(page.getByTestId('wall')).toBeVisible()
  await page.goto('/#/org') // v2.27.1: 벽의 링크는 새 창으로 열려, 주소로 나간다.
  await expect(page.getByTestId('wall')).toHaveCount(0)
  const root = await page.evaluate(() => {
    window.scrollTo(0, 300)
    return { y: window.scrollY, overflow: getComputedStyle(document.documentElement).overflow, bg: getComputedStyle(document.documentElement).backgroundColor }
  })
  expect(root.y).toBeGreaterThan(0)
  expect(root.overflow).toBe('visible')
  expect(root.bg).not.toBe('rgb(6, 6, 8)')
})

test('v2.26.4 #/wall: 확대된 채로 손가락으로 끌어도 위아래로 움직이지 않는다', async ({ page, context }, info) => {
  test.skip(info.project.name !== 'android', '손가락 끌기는 터치 화면에서만 본다')
  await page.goto('/#/wall')
  await expect(page.getByTestId('wall')).toBeVisible()
  const cdp = await context.newCDPSession(page)
  await cdp.send('Emulation.setPageScaleFactor', { pageScaleFactor: 2 })
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', y?: number) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: y === undefined ? [] : [{ x: 100, y }] })
  await touch('touchStart', 300)
  for (let y = 290; y >= 60; y -= 10) await touch('touchMove', y)
  await touch('touchEnd')
  await page.waitForTimeout(300)
  expect(await page.evaluate(() => [visualViewport!.scale, visualViewport!.offsetTop])).toEqual([2, 0])
})
