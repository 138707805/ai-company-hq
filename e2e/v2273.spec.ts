import { expect, type Page } from '@playwright/test'
import { logIn, test } from './fixtures'

const at = '2026-12-29T05:00:00.000Z'
const PHONES = [[390, 844], [412, 915]] as const

async function openWall(page: Page) {
  await page.route('**/api/live', (route) => route.fulfill({ json: { rev: 0, items: [], at, events: [], agents: [], checks: [], acting: 'pickle', auto: true, transitions: [], autonomy: null } }))
  await page.route('**/api/commands?pending=1&limit=20&action=instruct', (route) => route.fulfill({ json: { configured: true, commands: [{ id: 'c1', at, action: 'instruct', status: 'running', text: '자료 정리', ai: ['muse'] }] } }))
  await page.route('**/api/relay?**', (route) => route.fulfill({ json: { configured: true, messages: [] } }))
  await page.route('**/api/command', (route) => route.fulfill({ json: { ok: true, id: 'c9' } }))
  await page.goto('/#/security')
  await logIn(page)
  await page.goto('/#/wall?wall=1')
  await expect(page.locator('.wall-now')).toHaveText('대행 ON · 피클')
}

test('v2.27.3 두 번 탭: 첫 탭은 무장과 하단 안내만, 1.2초 안 두 번째 탭에 승인되고 지나면 풀린다', async ({ page }) => {
  await openWall(page)
  const button = page.getByRole('button', { name: 'Cell-Scientist 승인' })
  await button.scrollIntoViewIfNeeded()
  const hint = page.getByText('한 번 더 누르면 실행됩니다')

  await button.click()
  await expect(button).toHaveClass(/armed/)
  await expect(button).toHaveText('한 번 더')
  await expect(hint).toBeVisible()
  expect(await page.evaluate(() => document.getAnimations().length)).toBe(0)

  await page.waitForTimeout(1300)
  await expect(button).not.toHaveClass(/armed/)
  await expect(button).toHaveText('승인')

  await button.click()
  await expect(button).toHaveClass(/armed/)
  await button.click()
  await expect(button).toHaveCount(0)
  await expect(page.getByText(/‘Cell-Scientist’ 승인 → /)).toBeVisible()
})

test('v2.27.3 갤럭시 여백: 하단 토스트·쪽지함·맨 아래 여백이 56px 위로 비워지고 위 22% 시계 자리는 그대로다', async ({ page }, info) => {
  await openWall(page)
  for (const [width, height] of info.project.name === 'desktop' ? [...PHONES] : PHONES) {
    await page.setViewportSize({ width, height })
    const toggle = page.locator('.wall-switch')
    await toggle.scrollIntoViewIfNeeded()
    await toggle.click()
    await expect(toggle).toHaveClass(/armed/)
    await expect(page.getByText('한 번 더 누르면 실행됩니다')).toBeVisible()
    const d = await page.evaluate(() => {
      const toast = document.querySelector('.notice p')!.getBoundingClientRect()
      const frame = document.querySelector('.wall-frame')!
      const now = document.querySelector('.wall-now')!.getBoundingClientRect()
      return {
        toastGap: Math.round(innerHeight - toast.bottom),
        toastText: document.querySelector('.notice p span')?.textContent,
        frameBottom: parseFloat(getComputedStyle(frame).paddingBottom),
        top: now.top / innerHeight,
      }
    })
    expect(d.toastText, `${width}px 안내 문구`).toBe('한 번 더 누르면 실행됩니다')
    expect(d.toastGap, `${width}px 토스트 아래 여유`).toBeGreaterThanOrEqual(56)
    expect(d.frameBottom, `${width}px 벽 아래 여백`).toBeGreaterThanOrEqual(70)
    expect(d.top, `${width}px 시계 자리`).toBeGreaterThanOrEqual(0.2)
    expect(d.top, `${width}px 시계 자리`).toBeLessThanOrEqual(0.24)
    await page.getByRole('button', { name: '알림 닫기' }).click()

    await page.locator('#c3-mail').click()
    const mail = page.getByRole('dialog', { name: 'AI 쪽지함' })
    await expect(mail).toBeVisible()
    const mailBottom = await mail.evaluate((el) => parseFloat(getComputedStyle(el).paddingBottom))
    expect(mailBottom, `${width}px 쪽지함 아래 여백`).toBeGreaterThanOrEqual(68)
    await page.keyboard.press('Escape')
    await expect(mail).toHaveCount(0)
    // 다음 화면 크기에서 다시 무장되지 않게 1.2초를 넘겨 푼다.
    await page.waitForTimeout(1300)
  }
})
