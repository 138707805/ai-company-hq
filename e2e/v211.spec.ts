import { expect, type Page } from '@playwright/test'
import { API, TITLES, TOKEN, fillPersonal, go, logIn, test, type Tab, openBoardDetails } from './fixtures'

const NAMES = ['개발부', '공모전·전략부', '영상·미디어부', '커리어·학습부', '정보부', '일정관리부', '비용관리부', '실익관리부']
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const region = (page: Page, name: string) => page.getByRole('region', { name, exact: true })
const over = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
const spread = (values: number[]) => Math.max(...values) - Math.min(...values)

test.beforeEach(({ page }) => page.clock.setFixedTime(new Date('2026-12-26T23:40:00+09:00')))

/** 틀린 토큰의 401은 일부러 낸 것이라, 그 응답과 거기 딸린 콘솔 기록만 봐준다. */
const refused = test.extend({
  clean: async ({ page, baseURL }, use) => {
    const problems: string[] = []
    page.on('console', (m) => m.type() === 'error' && !m.text().includes('401 (Unauthorized)') && problems.push(m.text()))
    page.on('pageerror', (e) => problems.push(e.message))
    page.on('response', (r) => r.status() >= 400 && r.status() !== 401 && problems.push(`${r.status()}: ${r.url()}`))
    page.on('request', (r) => /^https?:/.test(r.url()) && !r.url().startsWith(baseURL!) && problems.push(`external: ${r.url()}`))
    await use()
    expect(problems).toEqual([])
  },
})

const SIZES = { desktop: [[1280, 720], [1440, 900], [1024, 768]], android: [[390, 700], [360, 700]] } as const
for (const tab of ['overview', 'org'] as const)
  test(`#/${tab}의 부 여덟 칸은 넓으면 4열 2행, 폰이면 2열 4행이고, 크기가 같고 좌우가 대칭이다`, async ({ page }, info) => {
    const wide = info.project.name === 'desktop'
    const columns = wide ? 4 : 2
    await page.goto(`/#/${tab}`)
    for (const [width, height] of SIZES[wide ? 'desktop' : 'android']) {
      await page.setViewportSize({ width, height })
      const cards = page.locator('.tree .branches .node')
      await expect(cards).toHaveCount(8)
      expect(await cards.locator('b').allTextContents()).toEqual(NAMES)
      const { boxes, office, rows } = await page.evaluate(() => {
        const box = (el: Element) => el.getBoundingClientRect().toJSON() as DOMRect
        const cards = [...document.querySelectorAll('.tree .branches .node')]
        return { boxes: cards.map(box), office: box(document.querySelectorAll('.tree .node')[1]), rows: cards.map((el) => el.scrollHeight - el.clientHeight) }
      })
      const at = String(width)
      expect(spread(boxes.map((b) => b.width)), at).toBeLessThan(1)
      expect(spread(boxes.map((b) => b.height)), at).toBeLessThan(1)
      expect(Math.max(...rows), at).toBeLessThanOrEqual(1) // 칸 밖으로 새는 글이 없다.
      const lines = Array.from({ length: 8 / columns }, (_, i) => boxes.slice(i * columns, (i + 1) * columns))
      for (const [i, line] of lines.entries()) {
        expect(spread(line.map((b) => b.top)), at).toBeLessThan(1)
        expect(Math.abs(line[0].left + line.at(-1)!.right - (office.left + office.right)), at).toBeLessThan(2) // 행의 중심이 총괄 비서실의 중심이다.
        for (const [j, b] of line.entries()) {
          expect(Math.abs(b.left - lines[0][j].left), at).toBeLessThan(1)
          if (j) expect(b.left, at).toBeGreaterThan(line[j - 1].right)
        }
        if (i) expect(line[0].top, at).toBeGreaterThan(lines[i - 1][0].bottom)
      }
      expect(Math.min(...boxes.map((b) => b.left)), at).toBeGreaterThanOrEqual(0)
      expect(Math.max(...boxes.map((b) => b.right)), at).toBeLessThanOrEqual(width)
      expect(await over(page), at).toBe(0)
    }
  })

test('실익관리부는 만료 임박 혜택, 지원금, 상금 비교, 쉬는 마케팅팀을 보여 주고, 혜택을 지시로 넘긴다', async ({ page }) => {
  await fillPersonal(page)
  await page.goto('/#/org')
  await page.getByRole('link', { name: /^실익관리부,/ }).click()
  await expect(page.locator('main h2').first()).toHaveText('실익관리부')
  const perks = region(page, '만료 임박 무료 혜택·초기화권·크레딧')
  for (const text of ['$19.84', '2027-01-04 19:36 KST', 'D-9', 'Fable 초기화', '2027-03-09 16:59 KST', '04:10']) await expect(perks).toContainText(text)
  for (const text of ['견본 지원금 가', '견본 지원금 나']) await expect(region(page, '지원금·학비감면')).toContainText(text)
  for (const text of ['공식 확률 아님', '확인 필요', '대상 3,000만 원']) await expect(region(page, '무료 공모전 상금·수상 기대값 비교')).toContainText(text)
  await expect(page.getByRole('article', { name: '마케팅팀', exact: true })).toContainText('예비 · 휴면')
  await perks.getByRole('button', { name: /Console 프로모션 크레딧.*지시$/ }).click()
  await expect(page.getByLabel('화면 명령 또는 업무 지시')).toHaveValue(/Console 프로모션 크레딧/)
  await expect(page.getByRole('dialog')).toContainText('실익관리부')
})

test('조직진단은 조직도에서 한 번에 열리고, 열한 조직의 점수와 권고를 같은 높이의 카드로 보여 준다', async ({ page }) => {
  await page.goto('/#/org')
  await page.getByRole('link', { name: '조직진단 보기' }).click()
  await expect(page.locator('main h2').first()).toHaveText('조직진단')
  const cards = page.getByRole('article')
  await expect(cards).toHaveCount(11)
  for (const [i, name] of ['보안실', '검수실', '법무실', ...NAMES].entries()) {
    await expect(cards.nth(i)).toHaveAccessibleName(`${name} 진단`)
    await expect(cards.nth(i)).toContainText(/(실전 가동|반자동|점검 필요|휴면).*권고 (유지|보강|통폐합 후보)/)
    await expect(cards.nth(i)).toContainText(/\d{1,3}점/)
  }
  const texts = await cards.allTextContents()
  const count = (pattern: RegExp) => texts.filter((t) => pattern.test(t)).length
  await expect(page.getByText(`실전 ${count(/실전 가동 권고/)} · 반자동 ${count(/반자동 권고/)} · 보강/주의 ${count(/권고 (보강|통폐합 후보)/)}`, { exact: true })).toBeVisible()
  await expect(cards.filter({ hasText: '예하 마케팅팀 (예비 · 휴면)' })).toHaveCount(1)
  await expect(cards.nth(2)).toContainText('점검 0/19')
  const heights = await cards.evaluateAll((all) => all.map((el) => el.getBoundingClientRect()).reduce<Record<number, number[]>>((rows, r) => ({ ...rows, [Math.round(r.top)]: [...(rows[Math.round(r.top)] ?? []), r.height] }), {}))
  for (const row of Object.values(heights)) expect(spread(row)).toBeLessThan(1)
})

test('정보부는 네 팀과 다루지 않는 것을, 보안실은 콘솔 일곱 곳과 침해 대응 순서를 보여 준다', async ({ page }) => {
  await page.goto('/#/intel')
  const teams = region(page, '예하 4팀')
  for (const text of ['OSINT팀', '사이버방어팀', '100% 공개 출처만', '방어 한정', '다루지 않습니다']) await expect(teams).toContainText(text)

  await page.goto('/#/security')
  const hub = region(page, '관리자 콘솔 직행 허브')
  await expect(hub.getByRole('article')).toHaveCount(7)
  const links = hub.getByRole('link')
  await expect(links).toHaveCount(9)
  for (const link of await links.all()) {
    await expect(link).toHaveAttribute('target', '_blank')
    await expect(link).toHaveAttribute('rel', 'noopener noreferrer')
    await expect(link).toHaveAttribute('href', /^https:\/\//)
    expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  }
  const heights = await hub.getByRole('article').evaluateAll((all) => all.map((el) => el.getBoundingClientRect().height))
  expect(spread(heights)).toBeLessThan(1)
  const incident = region(page, '침해 징후 대응 보조')
  for (const text of ['증거 로그 보존', '차단·키 교체', '타임라인 초안', '118', '182', '선제 공격·역공격']) await expect(incident).toContainText(text)
  expect((await button(page, '타임라인 초안 복사').boundingBox())!.height).toBeGreaterThanOrEqual(44)
  await incident.getByRole('link', { name: '법무실 화면 열기' }).click()
  await expect(page.locator('main h2').first()).toHaveText('법무실')
})

refused('서버 자동 대행은 로그인하지 않으면 잠겨 있고, 로그인하면 누를 때만 부르며, 401이면 이유를 알리고 푼다', async ({ page }) => {
  const calls: { path: string; body: unknown; token?: string }[] = []
  let ok = true
  await page.route(API, async (route) => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    // v2.24.0: 로그인 세션이면 스스로 도는 자동 호출(실시간 연결·0원 AI 등록 확인)은 명시 요청 기록에서 뺀다.
    if (path === '/api/live') return route.fulfill({ json: { rev: 0, at: '2026-12-25T00:00:00.000Z', items: [], events: [], agents: [], checks: [], acting: null, auto: true, transitions: [] } })
    if (path === '/api/providers') return route.fulfill({ json: { configured: true, providers: { 'workers-ai': true, groq: true, openrouter: true, gemini: true, gamma: true } } })
    calls.push({ path, body: request.postDataJSON(), token: request.headers().authorization })
    if (!ok) return route.fulfill({ status: 401, json: { error: 'unauthorized' } })
    await route.fulfill({
      json: path.endsWith('auto-triage')
        ? { configured: true, ok: true, pickle: 'stale', forced: true, pending: 3, triaged: [], counts: { blocked: 1, drafted: 2, failed: 0 } }
        : { configured: true, state: {}, updatedAt: null, freshness: {} },
    })
  })
  await page.goto('/#/overview')
  await openBoardDetails(page)
  const triage = region(page, '권한대행 설정').getByRole('group', { name: '서버 자동 대행' })
  const run = triage.getByRole('button', { name: '서버 자동 대행 1회 실행' })
  await expect(page.getByRole('group', { name: '서버 자동 대행' })).toHaveCount(3)
  await expect(triage.locator('.badge')).toHaveText('대기')
  await expect(run).toBeDisabled()
  expect((await run.boundingBox())!.height).toBeGreaterThanOrEqual(44)

  await go(page, 'security')
  await logIn(page)
  await button(page, '연결 확인').click()
  await expect(region(page, 'KV 직결 현황').getByRole('status')).toContainText('아직 동기화한 현황이 없습니다')
  await go(page, 'overview')
  await openBoardDetails(page)
  await expect(triage.locator('.badge')).toHaveText('준비')
  expect(calls.map((c) => c.path)).toEqual(['/api/push/status', '/api/state', '/api/commands', '/api/handover', '/api/kakao/callback', '/api/push/status']) // 화면을 여는 것만으로는 처리 결과·인수인계 패킷·카카오 상태·알림 상태만 읽는다.
  await run.click()
  await expect(page.locator('.notice')).toContainText('서버 자동 대행: 대기 3건 · 차단 1 · 초안 2')
  expect(calls.at(-1)).toEqual({ path: '/api/agent/auto-triage', body: { force: true }, token: undefined })

  ok = false
  await run.click()
  await expect(page.locator('.notice')).toContainText('로그인이 필요합니다')
  await expect(triage.locator('.badge')).toHaveText('대기')
  expect(calls).toHaveLength(8)
  // 대표가 직접 넣는 비밀번호 칸 말고는 어디에도 남지 않는다.
  const traces = await page.evaluate(() => {
    const body = document.body.cloneNode(true) as HTMLElement
    for (const input of body.querySelectorAll('input[type=password]')) input.remove()
    return JSON.stringify([{ ...localStorage }, { ...sessionStorage }, location.href, body.innerHTML])
  })
  expect(traces).not.toContain(TOKEN)
})

test('열일곱 화면 모두 가로로 넘치지 않고, 화면 밖으로 나간 것이 없다', async ({ page }, info) => {
  expect(Object.keys(TITLES)).toHaveLength(17)
  await page.goto('/#/overview')
  for (const [width, height] of info.project.name === 'desktop' ? [[1280, 720], [1440, 900]] : [[390, 700]]) {
    await page.setViewportSize({ width, height })
    for (const tab of Object.keys(TITLES) as Tab[]) {
      await go(page, tab)
      await expect(page.locator('main h2').first()).toHaveText(TITLES[tab][1])
      const out = await page.evaluate(() =>
        [...document.querySelectorAll('main *, nav *, header *')]
          .filter((el) => el.checkVisibility() && !el.closest('.sr, .skip, thead'))
          .filter((el) => el.getBoundingClientRect().width && (el.getBoundingClientRect().left < -0.5 || el.getBoundingClientRect().right > innerWidth + 0.5))
          .map((el) => el.outerHTML.slice(0, 80)),
      )
      expect([await over(page), out], `${tab} ${width}`).toEqual([0, []])
    }
  }
})
