import { expect } from '@playwright/test'
import { go, test } from './fixtures'

const SESSION = 'https://claude.ai/code/session_test'

test('클로드로 실행을 누르면 지시를 한 번 보내고 작업 링크를 남긴다', async ({ page }) => {
  const sent: unknown[] = []
  await page.route('**/api/**', async (route) => {
    const run = route.request().url().endsWith('/api/run')
    if (run) sent.push(route.request().postDataJSON())
    await route.fulfill({ json: { configured: true, ok: true, state: null, ...(run && { url: SESSION }) } })
  })
  await page.addInitScript(() => {
    if (localStorage.getItem('ceo-hq.commands.v1')) return
    localStorage.setItem('ai-company-hq:v1:mode', '"claude"')
    localStorage.setItem(
      'ceo-hq.commands.v1',
      JSON.stringify([{ id: '1', at: '2026-12-25T00:00:00.000Z', text: '[IRONFRONT] 조준할 때 화면이 떨리는 버그를 찾아 고치고 테스트까지 더해 주세요', division: 'dev', done: false, projectId: 'ironfront' }]),
    )
  })
  await page.goto('/')
  await go(page, 'security')
  await page.getByRole('button', { name: '연결 확인' }).click()
  await expect(page.getByText('KV 연결됨')).toBeVisible()
  await page.getByRole('button', { name: /명령창 열기/ }).click()

  const panel = page.getByRole('dialog', { name: 'CEO 명령창' })
  const button = panel.getByRole('button', { name: /클로드로 실행$/ })
  expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  await button.focus()
  await page.keyboard.press('Enter')
  const link = panel.getByRole('link', { name: /Claude 작업 열기/ })
  await expect(link).toHaveAttribute('href', SESSION)
  await expect(link).toHaveAttribute('rel', 'noopener noreferrer')
  expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  await expect(page.locator('#run-1')).toBeFocused() // 사라진 버튼의 초점을 이어받는다.
  expect(await panel.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
  expect(sent).toEqual([{ id: '1', text: expect.stringContaining('[IRONFRONT]'), projectId: 'ironfront' }])

  await page.reload()
  await page.getByRole('button', { name: /명령창 열기/ }).click()
  await expect(link).toHaveAttribute('href', SESSION)
})
