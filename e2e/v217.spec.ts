import { expect, type Page } from '@playwright/test'
import { go, logIn, openBoardDetails, test } from './fixtures'

const at = '2026-12-27T05:00:00.000Z'
const WIDTHS = { desktop: [768, 1024, 1440], android: [320, 360, 390] }
const over = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
const live = (page: Page) => page.getByRole('region', { name: '실시간 현황' })
const mcpList = (page: Page) => live(page).getByRole('list', { name: 'MCP 비서 AI' })
const KEY = 'a'.repeat(64)

function copyCapture() {
  Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (text: string) => void ((window as unknown as { copied: string[] }).copied.push(text)) } })
  ;(window as unknown as { copied: string[] }).copied = []
}

async function openLive(page: Page, agents: { id: string; seen: string | null }[]) {
  await page.route('**/api/live', (route) =>
    route.fulfill({ json: { rev: 0, at, items: [], events: [], agents, checks: [], acting: null, updatedAt: null, freshness: {} } }),
  )
  await page.route('**/api/agent/key', (route) => route.fulfill({ json: { ok: true, code: KEY } }))
  await page.goto('/#/security')
  await logIn(page)
  await go(page, 'overview')
  await openBoardDetails(page)
  // v2.24.0: 로그인 세션이면 스스로 켜진다.
  await expect(live(page).getByRole('button', { name: '연결 끊기', exact: true })).toBeVisible()
  await expect(mcpList(page)).toBeVisible()
}

test('AI 연결: 서열 3종 아래에 어사이드·GPT 닷츠 카드가 연동 준비됨 (미연결)·MCP URL·복사·연결 절차로 보이고, 키는 한 번만 보인다', async ({ page }, info) => {
  await page.addInitScript(copyCapture)
  await openLive(page, [{ id: 'pickle', seen: at }, { id: 'claude', seen: null }])

  const ranks = live(page).getByRole('list', { name: '연결할 AI' }).locator(':scope > li')
  await expect(ranks).toHaveCount(3)
  const cards = mcpList(page).locator(':scope > li')
  await expect(cards).toHaveCount(2)
  await expect(cards.nth(0)).toContainText('MCP 어사이드 (Aside) 연동 준비됨 (미연결)')
  await expect(cards.nth(1)).toContainText('MCP GPT 닷츠 (ChatGPT Dots) 연동 준비됨 (미연결)')
  const origin = new URL(page.url()).origin
  for (const i of [0, 1]) {
    await expect(cards.nth(i)).toContainText(`MCP URL: ${origin}/mcp`)
    await expect(cards.nth(i)).toContainText('연결 절차:')
    await expect(cards.nth(i)).toContainText('Authorization: Bearer <MCP 키>')
    await expect(cards.nth(i)).not.toContainText('MCP 연결됨')
  }
  await expect(cards.nth(0)).toContainText('Custom MCP')
  await expect(cards.nth(1)).toContainText(/OAuth 2\.1 \+ PKCE 지원/)

  // MCP URL 복사
  await cards.nth(0).getByRole('button', { name: '어사이드 MCP URL 복사' }).click()
  await expect(page.getByText('MCP URL을 복사했습니다.')).toBeVisible()
  expect((await page.evaluate(() => (window as unknown as { copied: string[] }).copied)).at(-1)).toBe(`${origin}/mcp`)

  // MCP 키 만들기: 한 번만 보이고 저장소에 남지 않는다.
  await cards.nth(0).getByRole('button', { name: '어사이드 MCP 키 만들기' }).click()
  const box = live(page).getByRole('textbox', { name: '어사이드 MCP 키' })
  await expect(box).toBeFocused()
  await expect(box).toHaveValue(KEY)
  // 키만 만든 직후에는 아직 접속한 적이 없으므로(seen 없음) 연결됨으로 바꾸지 않는다.
  await expect(cards.nth(0)).toContainText('연동 준비됨 (미연결)')
  await expect(cards.nth(0)).not.toContainText('MCP 연결됨')
  expect(await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }))).not.toContain(KEY)
  await live(page).getByRole('button', { name: '안내문 복사' }).click()
  const guide = (await page.evaluate(() => (window as unknown as { copied: string[] }).copied)).at(-1)!
  expect(guide).toContain(`${origin}/mcp`)
  expect(guide).toContain('어사이드 (Aside)')
  expect(guide).not.toContain(KEY)
  await live(page).getByRole('button', { name: '키 복사' }).click()
  expect((await page.evaluate(() => (window as unknown as { copied: string[] }).copied)).at(-1)).toBe(KEY)
  await live(page).getByRole('button', { name: '닫기' }).click()
  await expect(live(page).getByRole('textbox', { name: '어사이드 MCP 키' })).toHaveCount(0)

  for (const width of WIDTHS[info.project.name as keyof typeof WIDTHS]) {
    await page.setViewportSize({ width, height: 760 })
    expect(await over(page), String(width)).toBeLessThanOrEqual(0)
    const small = await live(page).locator('button, input').evaluateAll((all) => all.filter((el) => (el as HTMLElement).checkVisibility() && el.getBoundingClientRect().height < 44).map((el) => el.outerHTML.slice(0, 80)))
    expect(small, String(width)).toEqual([])
  }
})

test('AI 연결: 실제로 MCP 키로 접속한 기록이 있는 AI만 MCP 연결됨으로 보이고, 나머지는 연동 준비됨 (미연결) 그대로다', async ({ page }) => {
  await openLive(page, [{ id: 'pickle', seen: at }, { id: 'aside', seen: at }])
  const cards = mcpList(page).locator(':scope > li')
  await expect(cards.nth(0)).toContainText('어사이드 (Aside) MCP 연결됨')
  await expect(cards.nth(0)).toContainText(/마지막 접속 2026-12-27 14:00 KST/)
  await expect(cards.nth(0)).not.toContainText('연동 준비됨 (미연결)')
  await expect(cards.nth(1)).toContainText('연동 준비됨 (미연결)')
  await expect(cards.nth(1)).not.toContainText('MCP 연결됨')
})

test('권한대행 설정: 비서 AI 5종 연동 현황을 정직하게 적고, CEO 명령창의 맡길 AI에 어사이드·GPT 닷츠가 있다', async ({ page }, info) => {
  await page.route('**/api/command', (route) => route.fulfill({ json: { configured: true, ok: true, id: '00000000-0000-4000-8000-000000000001' } }))
  await page.goto('/#/security')
  await logIn(page)
  await go(page, 'overview')
  await openBoardDetails(page)
  const group = page.getByRole('group', { name: '비서 AI 5종 연동 현황' })
  const items = group.getByRole('list', { name: '비서 AI 5종' }).locator(':scope > li')
  await expect(items).toHaveCount(5)
  await expect(items.nth(0)).toContainText('1순위 피클 총괄 비서실 실시간 자동 연동')
  await expect(items.nth(1)).toContainText('2순위 클로드 듀엣 (Claude Duet) 수동 연결 코드')
  await expect(items.nth(2)).toContainText('3순위 뮤즈 (Muse) 수동 연결 코드')
  await expect(items.nth(3)).toContainText('4순위 GPT 닷츠 (ChatGPT Dots)')
  await expect(items.nth(3)).toContainText('연동 준비됨 (미연결)')
  await expect(items.nth(4)).toContainText('MCP · 서열 밖 어사이드 (Aside)')
  await expect(items.nth(4)).toContainText('연동 준비됨 (미연결)')
  await expect(group).toContainText(`${new URL(page.url()).origin}/mcp`)
  expect(await group.innerText()).not.toContain('연결됨')
  for (const width of WIDTHS[info.project.name as keyof typeof WIDTHS]) {
    await page.setViewportSize({ width, height: 760 })
    expect(await over(page), String(width)).toBeLessThanOrEqual(0)
  }

  // CEO 명령창: 맡길 AI 6개 선택지와 저장
  await page.setViewportSize({ width: 390, height: 760 })
  await page.getByRole('banner').getByRole('button', { name: '명령창 열기' }).click()
  const panel = page.getByRole('dialog', { name: 'CEO 명령창' })
  const labels = panel.locator('.command-ai label.check')
  await expect(labels).toHaveText(['피클', '클로드 듀엣', '뮤즈', '어사이드', 'GPT 닷츠', 'Gemini'])
  await panel.getByRole('checkbox', { name: '어사이드' }).check()
  await panel.getByRole('checkbox', { name: 'GPT 닷츠' }).check()
  await panel.getByLabel('화면 명령 또는 업무 지시').fill('해외 소식 정리해 줘')
  await panel.getByRole('button', { name: '실행' }).click()
  await expect(panel.locator('.command-log')).toContainText('어사이드')
  await expect(panel.locator('.command-log')).toContainText('GPT 닷츠')
  expect(await over(page)).toBeLessThanOrEqual(0)
})
