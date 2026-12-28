import { expect, type Page } from '@playwright/test'
import { go, logIn, test } from './fixtures'

const at = '2026-12-28T05:00:00.000Z'
const seen = (offsetMs = 5 * 60_000) => new Date(Date.now() - offsetMs).toISOString()
const LONG = '아주 긴 보고 문장을 여러 번 이어 쓴 본문입니다. '.repeat(14)
const SHORT = '실익관리부가 혜택을 잘 안가져와. 어떻게 된거야?'

async function live(page: Page) {
  await page.route('**/api/live', (route) =>
    route.fulfill({ json: { rev: 0, items: [], at, events: [], agents: [{ id: 'pickle', seen: seen() }], checks: [], acting: 'pickle', auto: true, transitions: [], autonomy: null } }),
  )
}

async function loginTo(page: Page, tab: 'chat' | 'wall') {
  await page.goto('/#/security')
  await logIn(page)
  if (tab === 'wall') await page.goto('/#/wall')
  else await go(page, tab)
}

test.describe('v2.26.2 #/wall 초경량 · 홈 화면 맞춤 압축', () => {
  test('비로그인 #/wall 390×844·412×915: 위 28%·아래 36% 사이에 전체 조직도·범례가 들어오고 넘침 0, 터치 선택·애니메이션·glow 없음', async ({ page }, info) => {
    await page.goto('/#/wall')
    const wall = page.getByTestId('wall')
    await expect(wall).toBeVisible()
    await expect(wall.locator('.wall-login span')).toHaveCount(2)
    for (const [width, height] of info.project.name === 'desktop' ? [[390, 844], [412, 915], [1440, 900]] : [[390, 844], [412, 915]] as [number, number][]) {
      await page.setViewportSize({ width, height })
      const d = await page.evaluate(() => {
        const wallEl = document.querySelector<HTMLElement>('.wall')!
        const frame = document.querySelector<HTMLElement>('.wall-frame')!
        const cs = getComputedStyle(frame)
        const rect = frame.getBoundingClientRect()
        const headTop = document.querySelector<HTMLElement>('.wall-ceo')!.getBoundingClientRect().top
        const legend = document.querySelector<HTMLElement>('.wall-legend')!.getBoundingClientRect()
        const spans = [...document.querySelectorAll<HTMLElement>('.wall-login span')].map((s) => s.getBoundingClientRect())
        const exit = document.querySelector<HTMLElement>('.wall-exit')!.getBoundingClientRect()
        const shadows = [...document.querySelectorAll<HTMLElement>('.wall, .wall *')].map((el) => getComputedStyle(el).boxShadow).filter((s) => s !== 'none')
        const filters = [...document.querySelectorAll<HTMLElement>('.wall, .wall *')].map((el) => getComputedStyle(el).backdropFilter).filter((s) => s && s !== 'none')
        const ev = new MouseEvent('contextmenu', { bubbles: true, cancelable: true })
        const menuAllowed = wallEl.querySelector<HTMLElement>('.wall-card')!.dispatchEvent(ev)
        return {
          padTop: parseFloat(cs.paddingTop) / rect.height,
          padBottom: parseFloat(cs.paddingBottom) / rect.height,
          headTopRatio: headTop / innerHeight,
          legendBottomRatio: legend.bottom / innerHeight,
          frameTall: frame.scrollHeight - frame.clientHeight,
          docOver: document.documentElement.scrollWidth - innerWidth,
          userSelect: getComputedStyle(wallEl).userSelect,
          cardUserSelect: getComputedStyle(wallEl.querySelector<HTMLElement>('.wall-card')!).userSelect,
          animations: document.getAnimations().length,
          shadows,
          filters,
          menuAllowed,
          spanLines: spans.map((s) => ({ top: Math.round(s.top), bottom: Math.round(s.bottom), right: Math.round(s.right), left: Math.round(s.left) })),
          exitRight: Math.round(exit.right),
          exitTop: Math.round(exit.top),
          exitMinHeight: Math.round(exit.height),
          exitMinWidth: Math.round(exit.width),
          legendTop: Math.round(legend.top),
        }
      })
      expect(d.padTop, `${width}px 위 여백`).toBeCloseTo(0.28, 2)
      expect(d.padBottom, `${width}px 아래 여백`).toBeCloseTo(0.36, 2)
      expect(d.headTopRatio, `${width}px 위 여백 침범`).toBeGreaterThanOrEqual(0.279)
      expect(d.legendBottomRatio, `${width}px 아래 여백 침범`).toBeLessThanOrEqual(0.641)
      expect(d.frameTall, `${width}px 내용 넘침`).toBeLessThanOrEqual(0)
      expect(d.docOver, `${width}px 가로 넘침`).toBe(0)
      expect(d.userSelect, `${width}px wall user-select`).toBe('none')
      expect(d.cardUserSelect, `${width}px 카드 user-select`).toBe('none')
      expect(d.animations, `${width}px CSS 애니메이션`).toBe(0)
      expect(d.shadows, `${width}px box-shadow`).toEqual([])
      expect(d.filters, `${width}px backdrop-filter`).toEqual([])
      expect(d.menuAllowed, `${width}px 길게 누르기 메뉴 차단`).toBe(false)
      // 비로그인 안내는 2줄로 나뉘고 화면 오른쪽을 넘지 않는다.
      expect(d.spanLines).toHaveLength(2)
      expect(d.spanLines[1].top).toBeGreaterThanOrEqual(d.spanLines[0].bottom - 1)
      for (const s of d.spanLines) {
        expect(s.left).toBeGreaterThanOrEqual(0)
        expect(s.right, `${width}px 안내 오른쪽 잘림`).toBeLessThanOrEqual(width)
      }
      // 우상단 조직도 링크는 터치 영역을 넓히고 화면 밖으로 나가지 않는다.
      expect(d.exitRight).toBeLessThanOrEqual(width)
      expect(d.exitMinHeight).toBeGreaterThanOrEqual(36)
      expect(d.exitMinWidth).toBeGreaterThanOrEqual(44)
    }
  })

  test('로그인 #/wall: running 부는 선명한 초록 테두리와 정적 초록 점(glow·pulse 없음), 총괄 상태를 적는다', async ({ page }) => {
    await page.route('**/api/commands?pending=1', (route) =>
      route.fulfill({ json: { configured: true, commands: [{ id: 'c1', at, action: 'instruct', status: 'running', text: '개발 작업', division: 'dev' }] } }),
    )
    await live(page)
    await loginTo(page, 'wall')
    await expect(page.getByTestId('wall')).toBeVisible()
    const dev = page.locator('.wall-card[data-unit="dev"]')
    await expect(dev).toHaveClass(/running/)
    await expect(page.locator('.wall-acting')).toContainText('대행 ON · 피클')
    const styles = await dev.evaluate((el) => {
      const cs = getComputedStyle(el)
      const dot = getComputedStyle(el.querySelector('.wall-dot')!)
      return { borderColor: cs.borderTopColor, boxShadow: cs.boxShadow, dotBg: dot.backgroundColor, dotAnim: dot.animationName, dotShadow: dot.boxShadow }
    })
    expect(styles.borderColor).toBe('rgb(79, 212, 149)')
    expect(styles.boxShadow).toBe('none')
    expect(styles.dotBg).toBe('rgb(79, 212, 149)')
    expect(styles.dotAnim).toBe('none')
    expect(styles.dotShadow).toBe('none')
    expect(await page.evaluate(() => document.getAnimations().length)).toBe(0)
  })
})

test.describe('v2.26.2 채팅: 대기 접수 ETA · 중복 대표 말풍선 제거 · 잘린 글에만 전체 전문 보기', () => {
  test('대기 말풍선 한 줄 ETA, 같은 대표 글은 한 번만, 버튼은 실제로 잘린 긴 글에만 붙는다', async ({ page }) => {
    await page.route('**/api/commands?action=instruct&limit=60', (route) =>
      route.fulfill({
        json: {
          configured: true,
          commands: [
            { id: 'c1', at, action: 'instruct', status: 'queued', text: SHORT, division: 'benefits' },
            { id: 'c2', at: '2026-12-28T05:02:00.000Z', action: 'instruct', status: 'done', text: '긴 보고 정리해 줘', division: 'dev', note: LONG },
          ],
        },
      }),
    )
    await page.route('**/api/chat', (route) => {
      if (route.request().method() !== 'GET') return route.fulfill({ json: { configured: true, ok: true } })
      return route.fulfill({
        json: {
          configured: true,
          messages: [
            // v2.26.2 이전에 저장된 commandId 없는 대표 대화 기록(같은 시각·같은 글)
            { id: 'm1', at, role: 'user', kind: 'question', text: SHORT },
            { id: 'm2', at, role: 'secretary', kind: 'instruct', commandId: 'c1', text: '지시 접수됨 · 실익관리부 · 15분 자동 수거 대기' },
          ],
        },
      })
    })
    await live(page)
    await loginTo(page, 'chat')
    await expect(page.locator('.chat-card')).toBeVisible()

    const rightRows = page.locator('.chat-row.right')
    await expect(rightRows).toHaveCount(2)
    await expect(page.locator('.chat-row.right', { hasText: SHORT })).toHaveCount(1)
    const ack = page.locator('.chat-row', { hasText: '지시 접수됨' })
    await expect(ack).toHaveCount(1)
    await expect(ack).toContainText(/수거 예상 \d{2}:\d{2} \((?:약 \d+분 후|곧 수거)\) · 예상 완료: 단순 질문 1~3분 \/ 개발·제작 15~30분/)
    // 짧은 말풍선에는 전체 전문 보기 버튼이 없다.
    await expect(page.locator('.chat-row.right', { hasText: SHORT }).locator('.bubble-open')).toHaveCount(0)
    await expect(ack.locator('.bubble-open')).toHaveCount(0)
    // 다섯 줄을 넘어 실제로 잘린 완료 보고에만 버튼이 붙는다.
    const longRow = page.locator('.chat-row.left', { hasText: LONG.slice(0, 30) })
    await expect(longRow.locator('.bubble-open')).toHaveCount(1)
    const clipped = await longRow.locator('.bubble-text').evaluate((el) => el.scrollHeight > el.clientHeight + 1)
    expect(clipped).toBe(true)
    await expect(page.locator('.bubble-open')).toHaveCount(1)
    await longRow.locator('.bubble-open').click()
    await expect(page.getByRole('dialog')).toBeVisible()
  })
})

test.describe('v2.26.2 #/wall 더블탭 권한대행 ON/OFF 스위치', () => {
  test('비로그인은 무시 · 1탭은 안내만(2.5초 리셋) · 2탭에 POST /api/agent/acting 전환과 /api/handover 반영', async ({ page }) => {
    const posted: unknown[] = []
    let manual = false
    let handoverCalls = 0
    await page.route('**/api/live', (route) =>
      route.fulfill({ json: { rev: 0, items: [], at, events: [], agents: [{ id: 'pickle', seen: seen() }], checks: [], acting: 'pickle', auto: !manual, transitions: [], autonomy: null } }),
    )
    await page.route('**/api/commands?pending=1', (route) => route.fulfill({ json: { configured: true, commands: [] } }))
    await page.route('**/api/agent/acting', (route) => {
      const body = route.request().postDataJSON() as { ai: string | null }
      posted.push(body)
      manual = body.ai !== null
      return route.fulfill({ json: { ok: true, acting: body.ai ?? 'pickle', auto: !manual, transitions: [] } })
    })
    await page.route('**/api/handover', (route) => {
      handoverCalls++
      return route.fulfill({ json: { configured: true, packet: { acting: { ai: 'pickle', name: '피클', auto: !manual } } } })
    })

    // 1) 비로그인: 탭을 눌러도 아무 일도 없다.
    await page.goto('/#/wall')
    await expect(page.getByTestId('wall')).toBeVisible()
    const anon = page.locator('.wall-switch')
    await expect(anon).toHaveAttribute('aria-disabled', 'true')
    await anon.dispatchEvent('click')
    await page.waitForTimeout(200)
    await expect(page.locator('.wall-switch-msg')).toHaveCount(0)
    await expect(page.locator('.wall-acting')).toContainText('총괄 미확인')
    expect(posted).toHaveLength(0)

    // 2) 로그인: 1탭 안내만 → 2.5초 지나면 안내가 사라지고 리셋
    await loginTo(page, 'wall')
    const sw = page.locator('.wall-switch')
    await expect(page.locator('.wall-acting')).toContainText('대행 ON · 피클')
    await sw.click()
    await expect(page.locator('.wall-switch-msg')).toHaveText('한 번 더 누르면 대행 OFF 전환 (2.5초)')
    await expect(page.locator('.wall-acting')).toContainText('대행 ON · 피클')
    expect(posted).toHaveLength(0)
    await page.waitForTimeout(2700)
    await expect(page.locator('.wall-switch-msg')).toHaveCount(0)
    // 리셋 뒤 첫 탭은 다시 안내만
    await sw.click()
    expect(posted).toHaveLength(0)
    await expect(page.locator('.wall-switch-msg')).toHaveText('한 번 더 누르면 대행 OFF 전환 (2.5초)')
    // 2.5초 안 두 번째 탭 → auto OFF(지금 총괄 피클 유지)
    await sw.click()
    await expect.poll(() => posted.length).toBe(1)
    expect(posted[0]).toEqual({ ai: 'pickle' })
    await expect(page.locator('.wall-acting')).toContainText('대행 OFF · 피클')
    await expect(page.locator('.wall-acting')).toHaveClass(/tone-off/)
    await expect(page.locator('.wall-switch-msg')).toHaveText('대행 OFF · 총괄 피클')
    expect(handoverCalls).toBeGreaterThanOrEqual(1)
    // 3) 다시 두 번 탭 → auto ON(고정 해제)
    await sw.click()
    await expect(page.locator('.wall-switch-msg')).toHaveText('한 번 더 누르면 대행 ON 전환 (2.5초)')
    await sw.click()
    await expect.poll(() => posted.length).toBe(2)
    expect(posted[1]).toEqual({ ai: null })
    await expect(page.locator('.wall-acting')).toContainText('대행 ON · 피클')
    await expect(page.locator('.wall-acting')).toHaveClass(/tone-on/)
    // 초경량 유지: wall 안에 애니메이션·그림자 없음
    expect(await page.evaluate(() => document.getAnimations().length)).toBe(0)
    expect(await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.wall, .wall *')].map((el) => getComputedStyle(el).boxShadow).filter((s) => s !== 'none'))).toEqual([])
    // 1탭 안내가 떠 있는 동안에도 390·412에서 아래 36%를 넘지 않는다.
    await sw.click()
    await expect(page.locator('.wall-switch-msg')).toBeVisible()
    for (const [w, h] of [[390, 844], [412, 915]] as const) {
      await page.setViewportSize({ width: w, height: h })
      const tall = await page.evaluate(() => {
        const f = document.querySelector<HTMLElement>('.wall-frame')!
        const legend = document.querySelector<HTMLElement>('.wall-legend')!.getBoundingClientRect()
        return { over: f.scrollHeight - f.clientHeight, bottom: legend.bottom / innerHeight }
      })
      expect(tall.over, `${w}px`).toBeLessThanOrEqual(0)
      expect(tall.bottom, `${w}px`).toBeLessThanOrEqual(0.641)
    }
  })
})
