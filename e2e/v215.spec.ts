import { expect, type Page } from '@playwright/test'
import { VERSION, expectTab, go, logIn, test } from './fixtures'

const INTEL_TOOL = 'Claude (Opus 5.6 엑스트라 · 심층 공개출처 종합 분석) + RSS · Cloudflare Workers AI · Gemini'
const region = (page: Page, name: string) => page.getByRole('region', { name, exact: true })
const day = (page: Page) => region(page, '비서실 보고')
const push = (page: Page) => region(page, 'BY 알림 (Web Push)')
const jobs = (page: Page) => day(page).getByRole('list', { name: '최근 처리 결과' }).getByRole('listitem')
const over = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
const job = (id: string, more: object) => ({ id, action: 'instruct', at: '2026-12-27T01:23:00.000Z', text: `지시 ${id}`, status: 'done', ...more })
const WIDTHS = { desktop: [768, 1024, 1440], android: [320, 360, 390] }

test('홈을 열면 첫 화면에 비서실 보고가 펼쳐져 있고, 접고 펼치며, 로그인 전에는 서버를 부르지 않고 로그인으로 안내한다', async ({ page }, info) => {
  await page.setViewportSize(info.project.name === 'android' ? { width: 390, height: 700 } : { width: 1440, height: 900 })
  const calls: string[] = []
  page.on('request', (r) => r.url().includes('/api/') && calls.push(new URL(r.url()).pathname))
  await page.goto('/')
  await expect(page.locator('main h2').first()).toHaveText('개요')
  await expect(day(page)).toBeInViewport({ ratio: 1 })
  await expect(day(page).getByRole('heading', { level: 3 })).toHaveText('비서실 보고')
  const [title, card, report] = await Promise.all([page.locator('main h2').first(), day(page), page.locator('.report')].map((l) => l.boundingBox()))
  expect([title!.y < card!.y, card!.y < report!.y]).toEqual([true, true])
  await expect(day(page)).toContainText('로그인하면 비서실이 처리한 결과를 여기에 바로 보여 드려요.')
  await expect(day(page).getByRole('button', { name: '새로고침' })).toHaveCount(0)
  await expect(day(page).getByLabel('오늘의 핵심').locator('dt')).toHaveText(['결재 대기', 'D-7 이내', '가장 급한 마감', '실측 기준'])
  for (const target of await day(page).locator('a, button').all()) expect((await target.boundingBox())!.height).toBeGreaterThanOrEqual(44)

  await day(page).getByRole('button', { name: '접기' }).click()
  const fold = day(page).getByRole('button', { name: '펼치기' })
  await expect(fold).toHaveAttribute('aria-expanded', 'false')
  await expect(day(page)).not.toContainText('결재 대기')
  await fold.click()
  await expect(day(page)).toContainText('결재 대기')
  expect(calls).toEqual(['/api/auth/session'])
  await day(page).getByRole('link', { name: '로그인' }).click()
  await expectTab(page, 'security')
})

test('로그인하면 처리 결과를 스스로 불러와 발신자와 함께 보여 주고, 새로고침과 명령창 열기가 되며, 어느 너비에서도 넘치지 않는다', async ({ page }, info) => {
  const long = '아주 긴 메모가 와도 두 줄에서 잘라 보여 줍니다. '.repeat(6).trim()
  let commands = [
    job('1', { note: '[정보본부] 오늘 날씨는 맑음', division: 'dev' }),
    job('2', { status: 'running', division: 'security', text: '띄어쓰기없이이어지는아주긴지시'.repeat(8) }),
    job('3', { status: 'queued' }),
    job('4', { status: 'blocked', note: '[정보본부 × 개발본부] 확인이 필요해요' }),
    job('5', { note: `[개발본부·유지보수팀] ${long}` }),
  ]
  const calls: string[] = []
  await page.route('**/api/commands?*', (route) => {
    calls.push(new URL(route.request().url()).search)
    return route.fulfill({ json: { configured: true, commands } })
  })
  await page.goto('/#/security')
  await logIn(page)
  await go(page, 'overview')
  await expect(jobs(page)).toHaveCount(5)
  await expect(jobs(page).locator('p:first-child')).toHaveText([/^\[정보본부\] 완료 2026-12-27 10:23$/, /^\[보안실\] 처리 중/, /^\[총괄 비서실\] 대기/, /^\[총괄 비서실 · 협업: 정보본부 × 개발본부\] 보류/, /^\[개발본부·유지보수팀\] 완료/])
  await expect(jobs(page).first()).toBeInViewport({ ratio: 1 }) // 넘기지 않아도 가장 최근 결과가 보인다.
  await expect(jobs(page).first()).toContainText('오늘 날씨는 맑음')
  const memo = day(page).getByTitle(long)
  expect(await memo.evaluate((el) => [el.clientHeight < parseFloat(getComputedStyle(el).lineHeight) * 2.1, el.textContent!.length > 150])).toEqual([true, true])
  expect(calls).toEqual(['?action=instruct&limit=5'])
  for (const width of WIDTHS[info.project.name as keyof typeof WIDTHS]) {
    await page.setViewportSize({ width, height: 700 })
    expect(await over(page), String(width)).toBeLessThanOrEqual(0)
    expect(await page.locator('.day, .push').evaluateAll((all) => all.flatMap((card) => [...card.querySelectorAll('*')].filter((el) => el.getBoundingClientRect().right > card.getBoundingClientRect().right + 0.5).map((el) => el.outerHTML.slice(0, 80)))), String(width)).toEqual([])
  }

  commands = [job('9', { note: '새 결과' })]
  await day(page).getByRole('button', { name: '새로고침' }).click()
  await expect(jobs(page)).toHaveCount(1)
  await expect(jobs(page)).toContainText('새 결과')
  expect(calls).toEqual(['?action=instruct&limit=5', '?action=instruct&limit=5'])
  await day(page).getByRole('button', { name: '명령창 열기' }).click()
  await expect(page.getByRole('dialog', { name: 'CEO 명령창' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(day(page).getByRole('button', { name: '명령창 열기' })).toBeFocused()
})

test('BY 알림 카드는 로그인과 서버 설정에 따라 상태를 바꾸고, 홈과 보안실에 하나씩 있다', async ({ page }) => {
  await page.goto('/')
  const badge = push(page).locator('.badge').first()
  await expect(badge).toHaveText('알림 꺼짐')
  await expect(push(page)).toContainText('로그인하면 이 기기의 알림을 켜고 상태를 볼 수 있어요.')
  await expect(push(page)).toContainText('Android Chrome은 바로 켤 수 있어요. iPhone·iPad는 Safari 공유 → 홈 화면에 추가로 설치한 뒤')
  for (const name of ['알림 켜기', '알림 끄기', '테스트 알림 보내기']) expect((await push(page).getByRole('button', { name }).boundingBox())!.height).toBeGreaterThanOrEqual(44)
  await push(page).getByRole('button', { name: '알림 켜기' }).click()
  await expect(push(page).getByRole('status')).toHaveText('로그인한 뒤에 켜고 끌 수 있어요.')
  expect(await over(page)).toBeLessThanOrEqual(0)

  await go(page, 'security')
  await expect(push(page)).toHaveCount(1)
  await logIn(page)
  await expect(badge).toHaveText('VAPID 키 설정 필요') // 기본 가짜 서버에는 키가 없다.
  await expect(push(page)).toContainText('구독 기기 0대')
  await push(page).getByRole('button', { name: '테스트 알림 보내기' }).click()
  await expect(push(page).getByRole('status')).toContainText('VAPID 키를 아직 넣지 않아')
  expect(await over(page)).toBeLessThanOrEqual(0)

  await page.route('**/api/push/status', (route) => route.fulfill({ json: { configured: true, count: 2 } }))
  await go(page, 'overview')
  await expect(push(page)).toContainText('구독 기기 2대')
  await expect(badge).toHaveText('알림 꺼짐') // 다른 기기에서만 켰다.
  await expect(day(page)).toContainText('BY 알림 꺼짐')
})

test('게시판의 새로고침은 30초를 기다리지 않고 서버의 단계와 보고를 받아 온다', async ({ page }) => {
  await page.addInitScript(() => localStorage.getItem('ceo-hq.commands.v1') ?? localStorage.setItem('ceo-hq.commands.v1', JSON.stringify([{ id: 'c1', at: '2026-12-27T01:00:00.000Z', text: '배포된 앱들 점검해 줘', division: 'dev', done: false }])))
  const items = new Map<string, string | null>()
  const calls = { live: 0, commands: 0 }
  let rev = 0
  await page.route('**/api/live', async (route) => {
    calls.live++
    for (const [key, value] of route.request().postDataJSON().changes) items.set(key, value)
    await route.fulfill({ json: { rev: ++rev, at: '2026-12-27T01:30:00.000Z', items: [...items], events: [], agents: [], checks: [] } })
  })
  await page.route('**/api/commands?*', (route) => (calls.commands++, route.fulfill({ json: { configured: true, commands: [] } })))
  await page.goto('/#/security')
  await logIn(page)
  await go(page, 'overview')
  await region(page, '실시간 현황').getByRole('button', { name: '실시간 연결 켜기' }).click()
  const board = page.getByRole('article', { name: 'AI 업무 게시판' })
  await expect(board).toContainText('마지막 동기화 2026-12-27 10:30 KST')
  await expect(board).toContainText('AI 보고 아직 없음')
  await expect.poll(() => items.has('command:c1')).toBe(true)

  // 서버가 처리 상태를 받아 게시판의 단계와 보고를 고쳤다.
  const at = '2026-12-27T01:29:00.000Z'
  items.set('relay:c1', JSON.stringify({ stage: 5, at }))
  items.set('report:c1/pickle', JSON.stringify({ command: 'c1', ai: 'pickle', state: 'done', at, text: '[개발본부·유지보수팀] 앱 여덟 곳 모두 정상' }))
  const refresh = board.getByRole('button', { name: 'AI 업무 게시판 새로고침' })
  const box = (await refresh.boundingBox())!
  expect([box.width >= 44, box.height >= 44]).toEqual([true, true])
  await refresh.click()
  await expect(board).toContainText('[개발본부·유지보수팀] 앱 여덟 곳 모두 정상')
  await expect(board).not.toContainText('AI 보고 아직 없음')
  expect(await over(page)).toBeLessThanOrEqual(0)
  expect(await board.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0)

  const before = { ...calls }
  await day(page).getByRole('button', { name: '새로고침' }).click()
  await expect.poll(() => [calls.commands, calls.live > before.live]).toEqual([before.commands + 1, true])
})

test('정보본부는 담당 AI·도구로 Claude를 적고, 헤더의 버전은 새 버전이다', async ({ page }) => {
  await page.goto('/#/intel')
  await expect(page.getByRole('main')).toContainText(`담당 AI·도구 ${INTEL_TOOL}`)
  await expect(page.getByTestId('app-version')).toHaveText(`v${VERSION}`)
  expect(VERSION).toBe('2.16.0')
  expect(await over(page)).toBeLessThanOrEqual(0)
})

test('서비스 워커는 실제 푸시를 받아 알림을 띄운다', async ({ playwright, baseURL }) => {
  // 화면 없는 셸은 알림 권한을 늘 거절하므로 전체 Chromium을 따로 띄운다.
  const browser = await playwright.chromium.launch({ channel: 'chromium' })
  try {
    const context = await browser.newContext({ baseURL, serviceWorkers: 'allow' })
    await context.grantPermissions(['notifications'], { origin: baseURL })
    await context.route('**/api/auth/session', (route) => route.fulfill({ json: { authenticated: false, version: VERSION } }))
    const page = await context.newPage()
    const code = await (await page.request.get('/sw.js')).text()
    for (const part of [`const VERSION = '${VERSION}'`, "addEventListener('push'", "addEventListener('notificationclick'"]) expect(code).toContain(part)
    await page.goto('/')
    await page.evaluate(() => navigator.serviceWorker.ready)
    const cdp = await context.newCDPSession(page)
    const registered = new Promise<string>((resolve) => cdp.on('ServiceWorker.workerRegistrationUpdated', ({ registrations }) => registrations[0] && resolve(registrations[0].registrationId)))
    await cdp.send('ServiceWorker.enable')
    const registrationId = await registered
    for (const [tag, url] of [['in', '/#/intel'], ['out', 'https://evil.example/']]) await cdp.send('ServiceWorker.deliverPushMessage', { origin: baseURL!, registrationId, data: JSON.stringify({ title: '[정보본부] 오늘 날씨', body: '맑음', url, tag }) })
    const shown = () => page.evaluate(async () => (await (await navigator.serviceWorker.ready).getNotifications()).map((n) => [n.tag, n.title, n.body, n.data.url]).sort())
    await expect.poll(shown).toEqual([['in', '[정보본부] 오늘 날씨', '맑음', '/#/intel'], ['out', '[정보본부] 오늘 날씨', '맑음', '/']])
  } finally {
    await browser.close()
  }
})
