import { expect, type Page } from '@playwright/test'
import { go, logIn, openBoardDetails, test } from './fixtures'

const at = '2026-12-28T05:00:00.000Z'
const seen = (offsetMs = 5 * 60_000) => new Date(Date.now() - offsetMs).toISOString()
type Duty = { acting: 'pickle' | 'claude' | 'muse' | 'dots'; auto: boolean; transitions: object[] }

async function live(page: Page, duty: Duty, agents = [{ id: 'pickle', seen: seen() }]) {
  let current: Duty & { agents: { id: string; seen: string }[] } = { ...duty, agents }
  await page.route('**/api/live', (route) => route.fulfill({ json: { rev: 0, items: [], at, events: [], checks: [], ...current } }))
  return { set: (next: Duty, nextAgents = agents) => (current = { ...next, agents: nextAgents }) }
}

async function loginAndWall(page: Page) {
  await page.goto('/#/security')
  await logIn(page)
  await page.goto('/#/wall')
  await expect(page.getByTestId('wall')).toBeVisible()
}

test.describe('v2.26.1 #/wall 실시간 블랙 조직도 배경화면 모드', () => {
  test('비로그인 #/wall: 크롬 없이 AMOLED 검정 전체화면 · 실제 조직도 · 3색 범례 · 로그인 필요, 390·412(19.5:9)·1440에서 넘침 0', async ({ page }, info) => {
    const asked: string[] = []
    page.on('request', (r) => {
      if (r.url().includes('/api/')) asked.push(new URL(r.url()).pathname + new URL(r.url()).search)
    })
    await page.goto('/#/wall')
    await expect(page.getByTestId('wall')).toBeVisible()
    await expect(page.locator('header.top')).toHaveCount(0)
    await expect(page.locator('nav')).toHaveCount(0)
    await expect(page.locator('footer')).toHaveCount(0)
    await expect(page.getByRole('heading', { level: 1, name: '총괄 비서실' })).toBeVisible()
    const wall = page.getByTestId('wall')
    await expect(wall).toContainText('CEO (범용)')
    await expect(wall.locator('.wall-ranks')).toHaveText('피클 → 듀엣 → 뮤즈 → GPT 닷츠')
    for (const name of ['보안실', '검수실', '법무실', '개발부', '공모전·전략부', '영상·미디어부', '커리어·학습부', '정보부', '일정관리부', '비용관리부', '실익관리부']) await expect(wall).toContainText(name)
    expect(await wall.textContent()).not.toContain('BY')
    await expect(wall.locator('.wall-card')).toHaveCount(11)
    await expect(wall.locator('.wall-card.running')).toHaveCount(0)
    await expect(wall).toContainText('로그인 필요')
    const legend = page.getByRole('list', { name: '3색 자율 판단 범례' })
    await expect(legend.locator('li')).toHaveText(['자동 실행', '1탭 대기', '무조건 보류'])
    // 배경은 순수 AMOLED 매트 블랙 #060608
    expect(await wall.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe('rgb(6, 6, 8)')
    // 비로그인은 상태를 읽지 않는다(로그인 확인만).
    expect(asked).not.toContain('/api/commands?pending=1')
    for (const width of info.project.name === 'desktop' ? [390, 412, 1440] : [390, 412]) {
      const height = width === 1440 ? 900 : width === 412 ? 915 : 844
      await page.setViewportSize({ width, height })
      const geo = await page.evaluate(() => {
        const frame = document.querySelector<HTMLElement>('.wall-frame')!
        const cs = getComputedStyle(frame)
        const rect = frame.getBoundingClientRect()
        const cards = [...frame.querySelectorAll<HTMLElement>('.wall-card')].map((el) => el.getBoundingClientRect())
        const legendBox = frame.querySelector<HTMLElement>('.wall-legend')!.getBoundingClientRect()
        return {
          over: document.documentElement.scrollWidth - innerWidth,
          frameOver: frame.scrollWidth - frame.clientWidth,
          frameTall: frame.scrollHeight - frame.clientHeight,
          padTop: parseFloat(cs.paddingTop) / rect.height,
          padBottom: parseFloat(cs.paddingBottom) / rect.height,
          padSide: parseFloat(cs.paddingLeft),
          minCard: Math.min(...cards.map((c) => Math.min(c.width, c.height))),
          firstTop: Math.min(...cards.map((c) => c.top)),
          lastBottom: legendBox.bottom,
          top: rect.top,
          bottom: rect.bottom,
        }
      })
      expect(geo, `${width}px`).toMatchObject({ over: 0, frameOver: 0 })
      expect(geo.frameTall, `${width}px 내용 넘침`).toBeLessThanOrEqual(0)
      expect(geo.padTop).toBeCloseTo(0.28, 2)
      expect(geo.padBottom).toBeCloseTo(0.36, 2)
      expect(geo.padSide, `${width}px 좌우 여백`).toBeGreaterThanOrEqual(14)
      expect(geo.firstTop, `${width}px 위 여백 침범`).toBeGreaterThanOrEqual(geo.top + geo.padTop * 100 - 1) // padTop 비율 × rect.height 대략 확인
      expect(geo.lastBottom, `${width}px 아래 여백 침범`).toBeLessThanOrEqual(geo.bottom - 0.36 * (geo.bottom - geo.top) + 1)
      expect(geo.minCard, `${width}px 카드 최소 크기`).toBeGreaterThanOrEqual(30)
    }
  })

  test('로그인 #/wall: /api/live · /api/commands?pending=1을 읽어 running 부 카드만 초록 점등하고 총괄·대행 상태를 적는다', async ({ page }) => {
    await page.route('**/api/commands?pending=1', (route) =>
      route.fulfill({
        json: {
          configured: true,
          commands: [
            { id: 'c1', at, action: 'instruct', status: 'running', text: '개발 작업', division: 'dev' },
            { id: 'c2', at, action: 'instruct', status: 'done', text: '끝난 작업', division: 'media' },
            { id: 'c3', at, action: 'instruct', status: 'running', text: '분류 없음', division: '' },
          ],
        },
      }),
    )
    await live(page, { acting: 'pickle', auto: true, transitions: [] })
    await loginAndWall(page)
    const dev = page.locator('.wall-card[data-unit="dev"]')
    await expect(dev).toHaveClass(/running/)
    await expect(page.locator('.wall-card.running')).toHaveCount(1)
    await expect(page.locator('.wall-card[data-unit="media"]')).not.toHaveClass(/running/)
    await expect(page.locator('.wall-acting')).toContainText('대행 ON · 피클')
    await expect(page.locator('.wall-ranks .now')).toHaveText('피클')
    await expect(page.locator('header.top')).toHaveCount(0)
    await expect(page).not.toHaveTitle('')
    // v2.26.2 랙 방지: 초록 점은 정적(animation: none), 유휴 카드 점도 애니메이션 없음
    expect(await dev.locator('.wall-dot').evaluate((el) => getComputedStyle(el).animationName)).toBe('none')
    expect(await page.locator('.wall-card[data-unit="cost"] .wall-dot').evaluate((el) => getComputedStyle(el).animationName)).toBe('none')
    expect(await dev.evaluate((el) => getComputedStyle(el).boxShadow)).toBe('none')
    for (const [width, height] of [[412, 915], [390, 844]] as const) {
      await page.setViewportSize({ width, height })
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
      expect(await page.evaluate(() => { const f = document.querySelector<HTMLElement>('.wall-frame')!; return f.scrollHeight - f.clientHeight })).toBeLessThanOrEqual(0)
    }
  })

  test('수동 고정이면 ‘수동 · 뮤즈’, 조직도의 ‘배경화면 모드 열기’로 들어오고 돌아가기 링크로 조직도에 돌아온다', async ({ page }) => {
    await live(page, { acting: 'muse', auto: false, transitions: [] }, [{ id: 'muse', seen: at }])
    await page.goto('/#/security')
    await logIn(page)
    await go(page, 'org')
    const opener = page.getByRole('link', { name: '조직도 배경화면 모드 열기' })
    await expect(opener).toHaveAttribute('href', '#/wall')
    await opener.click()
    await expect(page.getByTestId('wall')).toBeVisible()
    await expect(page.locator('header.top')).toHaveCount(0)
    await expect(page.locator('.wall-acting')).toContainText('수동 · 뮤즈')
    await expect(page.locator('.wall-ranks .now')).toHaveText('뮤즈')
    await page.getByRole('link', { name: '조직도로 돌아가기' }).click()
    await expect(page.getByRole('heading', { level: 2, name: '조직도' })).toBeVisible()
    await expect(page.locator('header.top')).toHaveCount(1)
    expect(new URL(page.url()).hash).toBe('#/org')
  })
})

test.describe('v2.26.1 헤더 권한대행 배지 · 다음 수거 · 긴급 명령', () => {
  test('헤더 배지: 390·1440에서 한 줄 유지·넘침 0, 누르면 상황판 권한대행 현황으로 내려간다', async ({ page }, info) => {
    await live(page, { acting: 'pickle', auto: true, transitions: [] })
    await page.goto('/#/security')
    await logIn(page)
    await go(page, 'org')
    const badge = page.locator('.mode-now')
    await expect(badge).toContainText('대행 ON · 피클')
    await expect(badge).toHaveClass(/tone-on/)
    await expect(badge).toHaveAttribute('href', '#/overview')
    for (const width of info.project.name === 'desktop' ? [390, 1440] : [390, 320]) {
      await page.setViewportSize({ width, height: width === 1440 ? 900 : 844 })
      const found = await page.locator('header.top').evaluate((header) => {
        const box = (s: string) => header.querySelector(s)!.getBoundingClientRect()
        const [logo, name, mode, version, theme] = ['.logo', 'h1 strong', '.mode-now', '[data-testid=app-version]', '.theme'].map(box)
        const overlap = (a: DOMRect, b: DOMRect) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5
        return {
          over: document.documentElement.scrollWidth - innerWidth,
          badgeHeight: mode.height,
          overlap: [overlap(logo, name), overlap(mode, version), overlap(mode, theme), overlap(name, mode) && width >= 768].filter(Boolean).length,
          headerHeight: header.getBoundingClientRect().height,
        }
      })
      expect(found.over, `${width}px`).toBe(0)
      expect(found.badgeHeight, `${width}px 배지 높이`).toBeLessThanOrEqual(26)
      expect(found.overlap, `${width}px 겹침`).toBe(0)
      if (width < 768) expect(found.headerHeight, `${width}px 헤더 높이`).toBe(55)
    }
    // 누르면 상황판으로 가고 좁은 화면에서 상세 현황을 펼쳐 권한대행 현황 카드로 내려간다.
    await page.setViewportSize({ width: 390, height: 844 })
    await badge.click()
    await expect(page.getByRole('heading', { level: 2, name: '상황판' })).toBeVisible()
    expect(new URL(page.url()).hash).toBe('#/overview')
    await expect(page.locator('details.board-more')).toHaveAttribute('open', '')
    await expect(page.getByRole('article', { name: '권한대행 현황' })).toBeVisible()
  })

  test('채팅: 다음 수거 예상 표시 · 긴급 토글(기본 OFF→켜면 주홍 테두리·안내) · 보내면 priority: urgent와 긴급 배지, 보낸 뒤 OFF', async ({ page }) => {
    const posts: unknown[] = []
    let sent = false
    await page.route('**/api/commands?action=instruct&limit=60', (route) =>
      route.fulfill({ json: { configured: true, commands: sent ? [{ id: 'c9', at, action: 'instruct', status: 'queued', text: '안양 날씨 요약해 줘', division: 'intel', priority: 'urgent', note: '[긴급] [자동 실행] 왜 요약·정리(요약) 규칙' }] : [] } }),
    )
    await page.route('**/api/chat', (route) => {
      if (route.request().method() !== 'POST') return route.fulfill({ json: { configured: true, messages: [] } })
      posts.push(route.request().postDataJSON())
      sent = true
      return route.fulfill({
        json: {
          configured: true, ok: true, instruction: true, commandId: 'c9', status: 'queued', priority: 'urgent',
          triage: { tier: 'green', label: '자동 실행', reason: '요약·정리(요약) 규칙', provider: 'rule' },
          reply: { id: 'r9', at, role: 'secretary', kind: 'instruct', commandId: 'c9', text: '[긴급] 접수됨 · 1차 분류 자동 실행' },
        },
      })
    })
    await live(page, { acting: 'pickle', auto: true, transitions: [] })
    await loginAndWallOrChat(page, 'chat')
    const eta = page.locator('.chat-eta')
    await expect(eta).toHaveText(/다음 수거 (?:약 \d+분 후 \(\d{2}:\d{2} 예상\)|곧 수거)/)
    const urgent = page.locator('.chat-form').getByRole('button', { name: '긴급', exact: true })
    await expect(urgent).toHaveAttribute('aria-pressed', 'false')
    await expect(page.locator('.urgent-note')).toHaveCount(0)
    await urgent.click()
    await expect(urgent).toHaveAttribute('aria-pressed', 'true')
    const ring = await urgent.evaluate((el) => getComputedStyle(el).boxShadow)
    expect(ring).toContain('inset') // 주홍 테두리(켜면 주홍, 끄면 투명)
    expect(ring).not.toContain('rgba(0, 0, 0, 0)')
    await expect(page.locator('.urgent-note')).toHaveText('피클 본체 수거는 15분 주기 · 긴급은 즉시 1차 접수·상단 우선 정렬됩니다.')
    await page.getByLabel('메시지', { exact: true }).fill('안양 날씨 요약해 줘')
    await page.getByRole('button', { name: '보내기' }).click()
    await expect.poll(() => posts.length).toBe(1)
    expect(posts[0]).toMatchObject({ text: '안양 날씨 요약해 줘', priority: 'urgent' })
    await expect(page.locator('.notice')).toContainText('긴급 접수 · 1차 분류 자동 실행 · 요약·정리(요약) 규칙')
    await expect(page.locator('.chat-form').getByRole('button', { name: '긴급', exact: true })).toHaveAttribute('aria-pressed', 'false')
    await expect(page.locator('.urgent-note')).toHaveCount(0)
    await expect(page.locator('.bubble .badge.urgent').first()).toHaveText('긴급')
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
  })

  test('명령창: 긴급 토글 켜고 보내면 priority: urgent · 1차 분류 · 긴급 배지 · 대기열 맨 앞 정렬', async ({ page }) => {
    const posts: unknown[] = []
    await page.route('**/api/commands?limit=100', (route) =>
      route.fulfill({
        json: {
          configured: true,
          commands: [
            { id: 'n1', at: '2026-12-28T04:50:00.000Z', action: 'instruct', status: 'queued', text: '보통 지시 하나', division: 'dev' },
            { id: 'n2', at: '2026-12-28T04:55:00.000Z', action: 'instruct', status: 'queued', text: '보통 지시 둘', division: 'dev' },
            { id: 'u1', at: '2026-12-28T04:40:00.000Z', action: 'instruct', status: 'queued', text: '긴급 지시 옛것', division: 'dev', priority: 'urgent' },
          ],
        },
      }),
    )
    await page.route('**/api/command', (route) => {
      posts.push(route.request().postDataJSON())
      return route.fulfill({ json: { configured: true, ok: true, id: 'new1', priority: 'urgent', status: 'queued', triage: { tier: 'green', label: '자동 실행', reason: '요약·정리(요약) 규칙', provider: 'rule' } } })
    })
    await live(page, { acting: 'pickle', auto: true, transitions: [] })
    await loginAndWallOrChat(page, 'overview')
    await page.getByRole('button', { name: '명령창 열기' }).first().click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible()
    await expect(dialog.locator('.command-eta')).toHaveText(/다음 수거 (?:약 \d+분 후 \(\d{2}:\d{2} 예상\)|곧 수거)/)
    // 긴급 지시가 대기열 맨 앞
    await expect(dialog.locator('.command-log > li')).toHaveCount(3)
    await expect(dialog.locator('.command-log > li').first()).toContainText('긴급 지시 옛것')
    await expect(dialog.locator('.command-log > li').first().locator('.badge.urgent')).toHaveText('긴급')
    const toggle = dialog.getByRole('button', { name: '긴급', exact: true })
    await expect(toggle).toHaveAttribute('aria-pressed', 'false')
    await expect(dialog.locator('.urgent-note')).toHaveCount(0)
    await toggle.click()
    await expect(toggle).toHaveAttribute('aria-pressed', 'true')
    await expect(dialog.locator('.urgent-note')).toHaveText('피클 본체 수거는 15분 주기 · 긴급은 즉시 1차 접수·상단 우선 정렬됩니다.')
    await dialog.getByLabel('화면 명령 또는 업무 지시').fill('안양 날씨 요약해 줘')
    await dialog.getByRole('button', { name: '실행' }).click()
    await expect.poll(() => posts.length).toBe(1)
    expect(posts[0]).toMatchObject({ action: 'instruct', text: '안양 날씨 요약해 줘', priority: 'urgent' })
    await expect(dialog.getByRole('status')).toContainText('1차 분류 자동 실행 (요약·정리(요약) 규칙)')
    await expect(dialog.getByRole('button', { name: '긴급', exact: true })).toHaveAttribute('aria-pressed', 'false')
    await expect(dialog.locator('.command-log > li').first()).toContainText('긴급')
    await expect.poll(() => dialog.locator('.badge.urgent').count()).toBeGreaterThanOrEqual(2)
  })
})

async function loginAndWallOrChat(page: Page, tab: 'chat' | 'overview') {
  await page.goto('/#/security')
  await logIn(page)
  await go(page, tab)
  if (tab === 'overview') await openBoardDetails(page)
}
