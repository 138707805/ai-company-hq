import { expect, type Page } from '@playwright/test'
import { expectTab, go, openBoardDetails, test } from './fixtures'

const at = '2026-12-27T05:00:00.000Z'
const messages = Array.from({ length: 24 }, (_, i) => ({
  id: `m${i}`,
  at: new Date(Date.parse(at) + i * 60_000).toISOString(),
  role: i % 3 === 1 ? 'secretary' : 'user',
  kind: i % 3 === 1 ? 'reply' : 'question',
  ...(i % 3 === 1 ? { via: 'rule' } : {}),
  text: i === 23 ? '마지막 대화: 오늘 보고서 정리 다 됐어요' : i === 3 ? '보고서 형식 다시 봐 줘' : `대화 ${i}번째 줄입니다. 지금 상황을 알려 줘 ${i}`,
}))
const commands = [
  { id: 'c-blocked', at: '2026-12-27T04:00:00Z', updatedAt: '2026-12-27T04:30:00Z', action: 'instruct', status: 'blocked', text: '계약서 검토해 줘', division: 'legal', note: '[법무실] 대표 확인이 필요합니다' },
  { id: 'c-done', at: '2026-12-27T03:00:00Z', updatedAt: '2026-12-27T03:30:00Z', action: 'instruct', status: 'done', text: '오늘 우주 브리프 정리해 줘', division: 'intel', note: '[정보부] 세 줄 요약을 마쳤습니다' },
  { id: 'c-run', at: '2026-12-27T02:00:00Z', updatedAt: '2026-12-27T02:30:00Z', action: 'instruct', status: 'running', text: '북한 미사일 영상 만들어 줘', division: 'media' },
  { id: 'c-queued', at: '2026-12-27T01:00:00Z', action: 'instruct', status: 'queued', text: '공모전 제안서 마감 점검해 줘', division: 'contest' },
]
const chatRoutes = async (page: Page) => {
  await page.route('**/api/chat', (route) => route.fulfill({ json: { configured: true, messages } }))
  await page.route('**/api/commands?action=instruct&limit=60', (route) => route.fulfill({ json: { configured: true, commands } }))
  await page.route('**/api/commands?action=instruct&limit=5', (route) => route.fulfill({ json: { configured: true, commands } }))
}
const bubbles = (page: Page) => page.getByRole('list', { name: '비서실 채팅 대화' }).locator(':scope > li.chat-row')
const login = async (page: Page) => {
  await page.goto('/#/security')
  const card = page.getByRole('region', { name: 'KV 직결 현황' })
  await card.getByLabel('CEO 토큰').fill('e2e-only-value')
  await card.getByRole('button', { name: '로그인', exact: true }).click()
  await expect(card).toContainText('KV 연결됨')
}

test.describe('v2.22.0 첫 화면 채팅', () => {
  test('앱을 열면 첫 화면이 비서실 채팅이고, 상단 1줄 미니 바를 누르면 상황판으로 간다', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 })
    await page.goto('/')
    await expectTab(page, 'chat')
    expect(await page.evaluate('location.hash')).toBe('#/chat')
    const mini = page.getByRole('link', { name: /^결재 \d+ · D-7 \d+ · 가동 \d+ — 상황판 열기$/ })
    await expect(mini).toBeVisible()
    const box = (await mini.boundingBox())!
    expect(box.height).toBeLessThanOrEqual(48) // 한 줄
    expect(await page.getByRole('navigation').getByRole('link').evaluateAll((all) => all.map((a) => (a as HTMLElement).innerText.trim().split(/\s+/)[0]))).toEqual(['채팅', '상황판', '업무', '일정', '검수'])
    await mini.click()
    await expectTab(page, 'overview')
    expect(await page.evaluate('scrollY')).toBe(0)
  })

  test('열면 맨 아래 대화가 보이고, 대표 말풍선은 언제나 오른쪽 끝에 붙으며, 키워드 검색과 ↓ 맨 아래로가 된다', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 })
    await chatRoutes(page)
    await login(page)
    await go(page, 'chat')
    await expect(bubbles(page).first()).toBeVisible()
    const card = page.getByRole('region', { name: '비서실 채팅 말풍선' })

    // 1) 열자마자 마지막 대화가 보이도록 말풍선 영역이 맨 아래로 내려가 있고, 그 영역이 화면 대부분을 채운다.
    const last = bubbles(page).last()
    await expect(last).toContainText('마지막 대화: 오늘 보고서 정리 다 됐어요')
    const inView = await last.evaluate((el) => {
      const r = el.getBoundingClientRect()
      return r.top >= 0 && r.bottom <= innerHeight
    })
    expect(inView).toBe(true)
    const cardBox = (await card.boundingBox())!
    expect(cardBox.height).toBeGreaterThan(800 * 0.6) // 카톡형: 말풍선 칸이 남는 높이를 다 쓴다
    expect(await card.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true)

    // 2) 대표 말풍선은 모두 오른쪽 끝, 비서실 말풍선은 왼쪽 끝에 붙는다(들쭉날쭉하지 않다).
    const edges = await bubbles(page).evaluateAll((rows) =>
      rows.map((row) => {
        const bubble = row.querySelector('article.bubble')!.getBoundingClientRect()
        const box = row.getBoundingClientRect()
        return { side: row.getAttribute('data-side'), left: Math.round(bubble.left - box.left), right: Math.round(box.right - bubble.right), width: Math.round(box.width) }
      }),
    )
    const rightRows = edges.filter((e) => e.side === 'right')
    const leftRows = edges.filter((e) => e.side === 'left')
    expect(rightRows.length).toBeGreaterThan(5)
    expect(leftRows.length).toBeGreaterThan(5)
    for (const row of rightRows) expect([row.right, row.left > 20]).toEqual([0, true]) // 오른쪽 끝 간격 0, 왼쪽에 빈 공간
    for (const row of leftRows) expect(row.left).toBe(0)
    // 대표 말풍선 길이가 달라도 오른쪽 끝은 같다.
    expect(new Set(rightRows.map((r) => r.right)).size).toBe(1)

    // 3) 말풍선 영역을 위로 올리면 ↓ 맨 아래로 버튼이 뜨고, 누르면 다시 맨 아래로 내려간다.
    await card.evaluate((el) => {
      el.scrollTop = 0
      el.dispatchEvent(new Event('scroll', { bubbles: true }))
    })
    const down = page.getByRole('button', { name: '맨 아래로' })
    await expect(down).toBeVisible()
    await down.click()
    await expect.poll(() => last.evaluate((el) => el.getBoundingClientRect().bottom <= innerHeight + 2)).toBe(true)
    await expect(down).toBeHidden()

    // 4) 키워드 검색: 상단 검색 아이콘을 눌러 펼친 뒤 하이라이트 + 이전/다음 이동
    await expect(page.getByRole('searchbox', { name: '대화 검색' })).toHaveCount(0) // 기본 접힘
    const searchToggle = page.getByRole('button', { name: '대화 검색' })
    await expect(searchToggle).toHaveAttribute('aria-expanded', 'false')
    await searchToggle.click()
    await expect(searchToggle).toHaveAttribute('aria-expanded', 'true')
    const box = page.getByRole('searchbox', { name: '대화 검색' })
    await box.fill('보고서')
    const marks = bubbles(page).locator('mark.hit')
    expect(await marks.count()).toBeGreaterThanOrEqual(2)
    const count = page.locator('.chat-search-count')
    await expect(count).toHaveText(`1/${await marks.count()}`)
    await expect(marks.first()).toHaveClass(/active/)
    await expect(marks.first()).toBeInViewport()
    await page.getByRole('button', { name: '다음 검색 결과' }).click()
    await expect(count).toHaveText(`2/${await marks.count()}`)
    expect(await marks.nth(1).getAttribute('data-hit')).toBe('1')
    await expect(marks.nth(1)).toHaveClass(/active/)
    await page.getByRole('button', { name: '이전 검색 결과' }).click()
    await expect(count).toHaveText(`1/${await marks.count()}`)
    await box.fill('없는단어xyz')
    await expect(count).toHaveText('0건')
    expect(await marks.count()).toBe(0)
    await box.fill('')
    expect(await bubbles(page).locator('mark').count()).toBe(0)
    // 다시 누르면 검색 바를 접는다.
    await searchToggle.click()
    await expect(page.getByRole('searchbox', { name: '대화 검색' })).toHaveCount(0)
  })
})

test.describe('v2.22.0 초슬림 상황판·조직·법무', () => {
  test('390px 상황판은 숫자 칩 3개와 최근 보고 3줄만 먼저 보이고, 상세 현황을 펴면 명령 버튼·인수인계 패킷·카카오 상태가 있다', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 })
    await chatRoutes(page)
    await login(page)
    await go(page, 'overview')
    await expect(page.getByRole('group', { name: '상황판 숫자 칩' }).getByRole('link')).toHaveCount(3)
    await expect(page.locator('.mode-on, .urgent, .report, .kpi, .mode-badge')).toHaveCount(0)
    const details = page.locator('details.board-more')
    await expect(details).not.toHaveAttribute('open', '')
    await expect(page.getByRole('region', { name: '최근 보고' }).getByRole('listitem')).toHaveCount(3)
    await details.locator('summary').click()
    await expect(details).toHaveAttribute('open', '')
    await expect(details.getByRole('button', { name: '명령창 열기' })).toBeVisible()
    const packet = details.getByRole('region', { name: /인수인계 패킷/ })
    await expect(packet).toContainText('1순위 피클')
    await expect(packet).toContainText('4순위 GPT 닷츠')
    await expect(packet.getByRole('list', { name: '절대 금지선' })).toContainText('0원 모드')
    await expect(details.getByRole('region', { name: "카카오톡 ‘나에게 보내기’ 백업" })).toContainText('연동 준비됨 (미연결)')
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
  })

  test('조직도는 CEO → 총괄 비서실 → 직속 3실 → 실무 8부 → 팀이고, 일정관리부 산하에 건강관리팀이 있다', async ({ page }) => {
    await page.goto('/#/org')
    const tree = page.getByRole('list', { name: '전사 조직도' })
    await expect(tree.locator('.org-group')).toHaveCount(2)
    await expect(tree.getByRole('group', { name: '실무 8부 (총괄 비서실 직속)' }).locator('.node > b')).toHaveText(['개발부', '공모전·전략부', '영상·미디어부', '커리어·학습부', '정보부', '일정관리부', '비용관리부', '실익관리부'])
    for (const team of ['캘린더 통합팀', '대외협력·예약팀', '건강관리팀']) await expect(tree).toContainText(team)
    await expect(tree).not.toContainText('본부')
    await page.locator('.node', { hasText: '일정관리부' }).getByRole('link').first().click()
    await expectTab(page, 'schedule')
    await page.getByRole('button', { name: '건강관리팀' }).click()
    await expect(page.getByText('삼성 헬스·웨어러블 API 미연결 · 캘린더·수동 체크 기반')).toBeVisible()
    await expect(page.getByRole('button', { name: '건강 일정 지시' })).toBeVisible()
  })

  test('권한대행 설정에는 4순위 GPT 닷츠와 인수인계 패킷 미리보기가 있고, 법무실에는 0원 법률 허브가 있다', async ({ page }) => {
    await page.goto('/#/overview')
    await openBoardDetails(page) // 넓은 화면은 이미 펼쳐져 있고, 좁은 폰에서는 상세 현황을 편다.
    const settings = page.getByRole('region', { name: '권한대행 설정' })
    await expect(settings).toBeVisible()
    await expect(settings).toContainText('권한대행 서열 피클 → 클로드 듀엣 → 뮤즈 → GPT 닷츠.')
    const five = settings.getByRole('list', { name: '비서 AI 5종' }).locator(':scope > li')
    await expect(five).toHaveCount(5)
    await expect(five.nth(3)).toContainText('4순위 GPT 닷츠 (ChatGPT Dots)')
    await expect(five.nth(4)).toContainText('MCP · 서열 밖 어사이드 (Aside)')
    const packet = settings.getByRole('region', { name: /인수인계 패킷/ })
    await expect(packet).toContainText('화면 미리보기')
    await expect(packet).toContainText('개인 현황·비밀값은 패킷에 담지 않습니다')

    await go(page, 'legal')
    const hub = page.getByRole('region', { name: '0원 법률 허브' })
    await expect(hub).toContainText('법제처 국가법령정보센터 무료 오픈 API')
    await expect(hub).toContainText('연동 준비됨 (미연결)')
    await expect(hub.getByRole('link', { name: '로톡 무료 공개 검색·상담 열기(새 탭)' })).toHaveAttribute('href', 'https://www.lawtalk.co.kr/')
    await expect(hub).toContainText('슈퍼로이어 MCP는 유료 구독 전용이라 0원 모드에서 제외했습니다')
  })
})
