import { expect, type Page } from '@playwright/test'
import { go, logIn, test } from './fixtures'

const at = '2026-12-28T00:00:00.000Z'
const messages = Array.from({ length: 24 }, (_, i) => ({
  id: `m${i}`,
  at: new Date(Date.parse(at) + i * 60_000).toISOString(),
  role: i % 3 === 1 ? 'secretary' : 'user',
  kind: i % 3 === 1 ? 'reply' : 'question',
  ...(i % 3 === 1 ? { via: 'rule' } : {}),
  text: i === 23 ? '마지막 대화: 오늘 보고서 정리 다 됐어요' : i === 3 ? '보고서 형식 다시 봐 줘' : `대화 ${i}번째 줄입니다. 지금 상황을 알려 줘 ${i}`,
}))
const commands = [
  { id: 'c-done', at: '2026-12-27T03:00:00Z', updatedAt: '2026-12-27T03:30:00Z', action: 'instruct', status: 'done', text: '오늘 우주 브리프 정리해 줘', division: 'intel', note: '[정보부] 세 줄 요약을 마쳤습니다' },
]
const ALL_ON = { 'workers-ai': true, groq: true, openrouter: true, gemini: true, gamma: true }

async function chatRoutes(page: Page) {
  await page.route('**/api/chat', (route) => route.fulfill({ json: { configured: true, messages } }))
  await page.route('**/api/commands?action=instruct&limit=60', (route) => route.fulfill({ json: { configured: true, commands } }))
  await page.route('**/api/providers', (route) => route.fulfill({ json: { configured: true, providers: ALL_ON } }))
}
const bubbles = (page: Page) => page.getByRole('list', { name: '비서실 채팅 대화' }).locator(':scope > li.chat-row')

test.describe('v2.25.2 카톡형 채팅방 UI 다이어트', () => {
  test('390×844 기본 화면: 상단 한 줄에 미니 바·검색·안내만, 말풍선이 화면 대부분을 채우고, 하단은 입력창+보내기+지시 한 줄이다', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await chatRoutes(page)
    await page.goto('/#/security')
    await logIn(page)
    await go(page, 'chat')
    await expect(bubbles(page).first()).toBeVisible()

    // 상단: 미니 바 + 검색·안내 아이콘 한 줄(높이 48 이하)
    const top = page.locator('.chat-top')
    await expect(top.getByRole('link', { name: /— 상황판 열기$/ })).toBeVisible()
    await expect(top.getByRole('button', { name: '대화 검색' })).toBeVisible()
    await expect(top.getByRole('button', { name: '채팅 안내' })).toBeVisible()
    const tops = await top.locator('> a, > button').evaluateAll((all) => all.map((el) => Math.round(el.getBoundingClientRect().top + el.getBoundingClientRect().height / 2)))
    expect(new Set(tops).size).toBe(1) // 같은 줄(세로 가운데 정렬)
    expect((await top.boundingBox())!.height).toBeLessThanOrEqual(48)
    expect((await top.boundingBox())!.height).toBeGreaterThanOrEqual(40)

    // 기본 화면에는 검색 바·AI 배지 4개·6줄 기술 설명·긴 라벨이 없다
    await expect(page.getByRole('searchbox', { name: '대화 검색' })).toHaveCount(0)
    await expect(page.getByRole('list', { name: '0원 AI 폴백 순서' })).toHaveCount(0)
    await expect(page.getByText(/대화는 서버 KV\(hq:chat\)에 최근 60건/)).toHaveCount(0)
    await expect(page.getByText('지시로 보내기', { exact: true })).toHaveCount(0)
    await expect(page.getByText('메시지', { exact: true })).toHaveCount(0)
    await expect(page.locator('.chat-form .note, .chat-form .provider-chain, .chat-info')).toHaveCount(0)

    // 말풍선 영역이 헤더·탭바 사이 남는 높이를 다 쓰고(60% 이상), 열자마자 맨 아래가 보인다
    const card = page.getByRole('region', { name: '비서실 채팅 말풍선' })
    const cb = (await card.boundingBox())!
    expect(cb.height).toBeGreaterThan(844 * 0.6)
    const last = bubbles(page).last()
    await expect(last).toContainText('마지막 대화: 오늘 보고서 정리 다 됐어요')
    expect(await last.evaluate((el) => {
      const r = el.getBoundingClientRect()
      return r.top >= 0 && r.bottom <= innerHeight
    })).toBe(true)
    expect(await card.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true) // 안에서 스크롤

    // 하단: 입력창 + 보내기 + 작은 지시 토글 한 줄, 탭바 바로 위에 붙어 있다
    const form = page.getByRole('form', { name: '비서실 채팅 보내기' })
    const fb = (await form.boundingBox())!
    const navTop = await page.getByRole('navigation').evaluate((el) => el.getBoundingClientRect().top)
    const gap = navTop - (fb.y + fb.height)
    expect(gap).toBeGreaterThanOrEqual(6)
    expect(gap).toBeLessThanOrEqual(16)
    const input = form.getByLabel('메시지', { exact: true })
    await expect(input).toHaveAttribute('placeholder', '메시지 입력...')
    const send = form.getByRole('button', { name: '보내기' })
    await expect(send).toBeVisible()
    expect(await send.evaluate((el) => getComputedStyle(el).whiteSpace)).toBe('nowrap')
    expect((await send.boundingBox())!.height).toBeLessThanOrEqual(48) // 두 줄(보내/기)로 접히지 않는다
    await expect(form.getByRole('checkbox', { name: '지시로 보내기' })).toBeVisible()
    await expect(form.getByText('지시', { exact: true })).toBeVisible()
    // v2.26.1 긴급 토글도 같은 줄에 작게 붙는다(기본 OFF).
    await expect(form.getByRole('button', { name: '긴급', exact: true })).toHaveAttribute('aria-pressed', 'false')
    const row = await form.locator('.chat-send-row').evaluate((el) => [...el.children].map((c) => Math.round(c.getBoundingClientRect().top + c.getBoundingClientRect().height / 2)))
    expect(row).toHaveLength(4)
    expect(new Set(row).size).toBe(1) // 입력창·보내기·지시·긴급이 한 줄
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
    expect(await page.evaluate(() => scrollY)).toBe(0)
    // 저장 안내·설정 기본 줄은 탭바 밖(아래)에 있어 기본 화면에 뜨지 않는다
    expect(await page.locator('footer summary').evaluate((el) => el.getBoundingClientRect().top)).toBeGreaterThanOrEqual(844)
  })

  test('검색·안내 펼친 화면: 검색 바와 AI 배지·기술 설명이 펼쳐지고 다시 접힌다(가로 넘침 0)', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await chatRoutes(page)
    await page.goto('/#/security')
    await logIn(page)
    await go(page, 'chat')
    await expect(bubbles(page).first()).toBeVisible()

    const searchToggle = page.getByRole('button', { name: '대화 검색' })
    await searchToggle.click()
    await expect(searchToggle).toHaveAttribute('aria-expanded', 'true')
    const search = page.getByRole('searchbox', { name: '대화 검색' })
    await expect(search).toBeVisible()
    await search.fill('보고서')
    await expect(page.locator('.chat-search-count')).toHaveText(/^\d+\/\d+$/)
    await expect(page.locator('mark.hit').first()).toBeVisible()

    const infoToggle = page.getByRole('button', { name: '채팅 안내' })
    await infoToggle.click()
    await expect(infoToggle).toHaveAttribute('aria-expanded', 'true')
    const info = page.getByRole('region', { name: '채팅 안내' })
    await expect(info).toBeVisible()
    await expect(info.getByRole('list', { name: '0원 AI 폴백 순서' }).locator('li')).toHaveCount(4)
    await expect(info).toContainText('1순위')
    await expect(info).toContainText('Workers AI')
    await expect(info).toContainText('4순위')
    await expect(info).toContainText('Gemini')
    await expect(info).toContainText('대화는 서버 KV(hq:chat)에 최근 60건까지 저장합니다.')
    const infoBox = (await info.boundingBox())!
    expect(infoBox.y + infoBox.height).toBeLessThanOrEqual(844)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
    // 펼친 상태에서도 말풍선 영역이 남아 있다
    expect((await page.getByRole('region', { name: '비서실 채팅 말풍선' }).boundingBox())!.height).toBeGreaterThan(200)

    await searchToggle.click()
    await expect(page.getByRole('searchbox', { name: '대화 검색' })).toHaveCount(0)
    await infoToggle.click()
    await expect(page.locator('.chat-info')).toHaveCount(0)
  })

  test('390px 저장소 카드 새로고침 버튼이 두 줄(새로/고침)로 접히지 않는다', async ({ page }) => {
    const board = {
      configured: true,
      ok: true,
      at,
      owner: '138707805',
      cached: false,
      totals: { total: 2, active: 1, dormant: 1, archived: 0, openPrs: 1 },
      openPrs: [],
      repos: [
        { name: 'ai-company-hq', url: 'https://github.com/138707805/ai-company-hq', description: '', language: 'TypeScript', archived: false, fork: false, pushedAt: at, openIssues: 1, openPrs: 0, stars: 0, state: '활성' },
      ],
    }
    await page.route('**/api/repos**', (route) => route.fulfill({ json: board }))
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/#/security')
    await logIn(page)
    await page.goto('/#/projects?division=dev')
    await page.getByRole('button', { name: '유지보수팀' }).click()
    const card = page.getByRole('region', { name: /GitHub 전체 저장소/ })
    const button = card.getByRole('button', { name: '새로고침' })
    await expect(button).toBeVisible()
    const box = (await button.boundingBox())!
    expect(box.height).toBeLessThanOrEqual(48) // 한 줄
    expect(await button.evaluate((el) => getComputedStyle(el).whiteSpace)).toBe('nowrap')
    expect(await button.evaluate((el) => getComputedStyle(el).flexShrink)).toBe('0')
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
  })
})
