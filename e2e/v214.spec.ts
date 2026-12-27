import { expect, type Page } from '@playwright/test'
import { API, TOKEN, VERSION, go, logIn, openBoardDetails, sessionOf, test } from './fixtures'

const LOCAL = '폰에만 저장됨 (서버 미전송)'
const ON = '로그인됨 (30일 유지)'
const NOTE = '한 번 로그인하면 이 브라우저에서 30일 동안 유지돼요. 토큰은 저장하지 않아요'
const region = (page: Page, name: string) => page.getByRole('region', { name, exact: true })
const panel = (page: Page) => page.getByRole('dialog', { name: 'CEO 명령창' })
const link = (page: Page) => panel(page).getByRole('group', { name: '서버 연결' })
const press = (page: Page, name: string) => link(page).getByRole('button', { name, exact: true }).click()
const openPanel = (page: Page) => page.getByRole('banner').getByRole('button', { name: '명령창 열기' }).click()
/** 토큰이 남으면 안 되는 곳을 모두 이은 글 */
const traces = (page: Page) => page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }, document.cookie, history.state, location.href, document.documentElement.outerHTML]))
const over = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)

/** KV가 연결된 가짜 서버. 로그인과 나머지 요청을 차례대로 적는다. */
async function serve(page: Page) {
  const calls: string[] = []
  page.on('request', (r) => {
    const { pathname, search } = new URL(r.url())
    if (pathname.startsWith('/api/') && !['/api/live', '/api/providers'].includes(pathname)) calls.push(`${r.method()} ${pathname}${search}${r.headers().authorization ? ' Authorization' : ''}`)
  })
  const commands: object[] = []
  await page.route(API, async (route) => {
    if (!(await sessionOf(page.context()))) return route.fulfill({ status: 401, json: { error: 'unauthorized' } })
    if (route.request().url().endsWith('/api/command')) commands.unshift({ ...route.request().postDataJSON(), id: `r${commands.length + 1}`, at: new Date().toISOString(), status: 'queued' })
    await route.fulfill({ json: { configured: true, ok: true, id: 'r1', commands: [], state: null, updatedAt: null } })
  })
  return calls
}
const save = (page: Page) =>
  page.addInitScript(() => localStorage.getItem('ceo-hq.commands.v1') ?? localStorage.setItem('ceo-hq.commands.v1', JSON.stringify([{ id: '1', at: '2026-12-27T00:00:00.000Z', text: '아직 안 보낸 일', division: 'dev', done: false }])))

test('명령창에서 한 번 로그인하면 새로고침해도 그대로고, 로그아웃하면 다시 폰에만 저장한다', async ({ page, context }, info) => {
  if (info.project.name === 'android') await page.setViewportSize({ width: 390, height: 700 })
  const calls = await serve(page)
  await save(page)
  await page.goto('/#/overview')
  await openPanel(page)
  await expect(link(page)).toContainText(LOCAL)
  await expect(link(page)).toContainText(NOTE)
  await press(page, '로그인')
  const field = link(page).getByLabel('CEO 토큰')
  await expect(field).toBeFocused()
  await field.fill(TOKEN)
  await press(page, '로그인')

  await expect(link(page)).toContainText(ON)
  await expect(link(page)).toContainText('서버 연결됨 · 새 지시 바로 전송')
  await expect(field).toHaveCount(0)
  for (const target of await link(page).getByRole('button').all()) expect((await target.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  const session = (await sessionOf(context))!
  expect([session.httpOnly, session.secure, session.sameSite]).toEqual([true, true, 'Strict'])
  // 뒤에 깔린 홈의 보고와 알림 카드도 함께 읽는다.
  expect(calls).toEqual(['GET /api/auth/session', 'POST /api/auth/login', 'GET /api/commands?action=instruct&limit=5', 'GET /api/handover', 'GET /api/kakao/callback', 'GET /api/push/status', 'GET /api/commands?limit=100'])
  await press(page, '미전송 지시 서버로 보내기')
  await expect(panel(page).getByRole('listitem').filter({ hasText: '아직 안 보낸 일' })).toContainText('서버 전송됨 · KV 대기')
  expect(await traces(page)).not.toMatch(new RegExp(`${TOKEN}|hq_session`))

  // 새로 열어도 토큰을 묻지 않는다.
  calls.length = 0
  await page.reload()
  await openPanel(page)
  await expect(link(page)).toContainText(ON)
  await expect(link(page)).toContainText('서버 연결됨 · 새 지시 바로 전송')
  await expect(page.getByLabel('CEO 토큰')).toHaveCount(0)
  expect(calls).toEqual(['GET /api/auth/session', 'GET /api/commands?action=instruct&limit=5', 'GET /api/handover', 'GET /api/kakao/callback', 'GET /api/push/status', 'GET /api/commands?limit=100'])

  await press(page, '로그아웃')
  await expect(link(page)).toContainText(LOCAL)
  await expect(link(page).getByRole('button', { name: '로그인', exact: true })).toBeVisible()
  await expect(link(page)).toBeFocused()
  expect(calls.at(-1)).toBe('POST /api/auth/logout')
  expect(await sessionOf(context)).toBeUndefined()
  await page.reload()
  await openPanel(page)
  await expect(link(page)).toContainText(LOCAL)
  expect(await traces(page)).not.toContain(TOKEN)
})

test('보안실에서 로그인하고 로그아웃하며, 남은 날을 적고, 버튼은 토큰 없이 동작한다', async ({ page, context, baseURL }) => {
  const calls = await serve(page)
  await page.goto('/#/security')
  const card = region(page, 'KV 직결 현황')
  await expect(card).toContainText(NOTE)
  await logIn(page)
  await expect(card).toContainText(ON)
  await expect(card.getByLabel('CEO 토큰')).toHaveCount(0)
  await card.getByRole('button', { name: '연결 확인' }).click()
  await expect(card.getByRole('status')).toContainText('아직 동기화한 현황이 없습니다')
  expect(calls).toEqual(['GET /api/auth/session', 'POST /api/auth/login', 'GET /api/push/status', 'GET /api/state'])
  expect(await over(page)).toBeLessThanOrEqual(0)

  for (const [days, text] of [[12.5, '로그인됨 (13일 남음)'], [0.5, '로그인됨 (1일 미만 남음)']] as const) {
    await context.addCookies([{ name: 'hq_session', value: String(Math.floor(Date.now() / 1000 + days * 86_400)), url: baseURL, httpOnly: true, sameSite: 'Strict' }])
    await page.reload()
    await expect(card).toContainText(text)
  }

  await card.getByRole('button', { name: '로그아웃' }).click()
  await expect(card).toContainText('KV 미연결 · 로컬 모드')
  await expect(card.getByLabel('CEO 토큰')).toHaveValue('')
  await expect(card.getByRole('button', { name: '로그인', exact: true })).toBeVisible()
})

test('개요는 로그인한 상태에서 토큰 칸 없이 실시간 연결을 스스로 켜고(v2.24.0 기본 ON · 안내 없음), 로그아웃하면 연결도 끊는다', async ({ page }) => {
  await serve(page)
  await page.route('**/api/live', (route) => route.fulfill({ json: { rev: 1, at: new Date().toISOString(), items: [], events: [], agents: [], checks: [], acting: null, auto: true, transitions: [] } }))
  await page.goto('/#/security')
  await logIn(page)
  await go(page, 'overview')
  await openBoardDetails(page)
  const live = region(page, '실시간 현황')
  await expect(live).toContainText(ON)
  // v2.24.0: ‘실시간 연결 켜기’를 누르지 않아도 로그인 세션이면 바로 켜지고 /api/live를 부른다. 자동 복구라 안내 배너는 뜨지 않는다.
  await expect(live).toContainText('마지막으로 받은 시각')
  await expect(live.getByRole('button', { name: '실시간 연결 켜기' })).toHaveCount(0)
  await expect(page.locator('.notice')).not.toContainText('실시간 연결을 켰습니다')
  await expect(live.getByLabel('CEO 토큰')).toHaveCount(0)
  await expect(region(page, '권한대행 설정').getByRole('button', { name: '서버 자동 대행 1회 실행' })).toBeEnabled()
  for (const target of await live.locator('.login-state button').all()) expect((await target.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  expect(await over(page)).toBeLessThanOrEqual(0)
  await live.getByRole('button', { name: '로그아웃' }).click()
  await expect(live.getByLabel('CEO 토큰')).toBeVisible()
  await expect(live).toContainText('연결 전')
})

test('버전은 헤더와 명령창, 저장 안내에 보이고, 폰의 헤더는 55px를 지킨다', async ({ page }, info) => {
  await page.goto('/#/overview')
  await expect(page.locator('.mode-now')).toContainText('총괄 미확인') // 배지에 들어가는 가장 긴 글
  const chip = page.getByTestId('app-version')
  for (const width of info.project.name === 'desktop' ? [768, 1024, 1200, 1440] : [320, 360, 390]) {
    await page.setViewportSize({ width, height: 700 })
    await expect(chip).toBeInViewport({ ratio: 1 })
    await expect(chip).toHaveText(`v${VERSION}`)
    await expect(chip).toHaveAccessibleName(`앱 버전 v${VERSION}`)
    const found = await page.locator('header.top').evaluate((header) => {
      const parts = ['.logo', 'h1 strong', '.mode-now', '[data-testid=app-version]', '.theme', '.command-open'].map((s) => header.querySelector(s)!.getBoundingClientRect())
      const meet = parts.flatMap((a, i) => parts.slice(i + 1).filter((b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5))
      return { meet: meet.length, over: document.documentElement.scrollWidth - innerWidth, height: header.getBoundingClientRect().height }
    })
    expect(found, `${width}px`).toMatchObject({ meet: 0, over: 0, ...(width < 768 && { height: 55 }) })
  }
  await openPanel(page)
  await expect(panel(page).getByRole('img', { name: `앱 버전 v${VERSION}` })).toBeInViewport({ ratio: 1 })
  await expect(page.locator('footer summary')).toContainText(`v${VERSION}`)
})

test('서버의 버전이 다르면 알리고, 새로고침 버튼으로 다시 연다', async ({ page }) => {
  let version = '9.9.9'
  await page.route('**/api/auth/session', (route) => route.fulfill({ json: { authenticated: false, version } }))
  await page.goto('/#/overview')
  const notice = page.locator('.notice')
  await expect(notice).toContainText('새 버전 v9.9.9가 있어요')
  expect(await over(page)).toBeLessThanOrEqual(0)
  version = VERSION
  await Promise.all([page.waitForEvent('load'), notice.getByRole('button', { name: '새로고침' }).click()])
  await expect(page.getByTestId('app-version')).toBeVisible()
  await expect(notice).toBeEmpty()
})

test.describe('서비스 워커', () => {
  test.use({ serviceWorkers: 'allow' })

  test('처음에는 새로고침 없이 화면을 맡고, 옛 캐시를 지우며, 화면은 늘 서버에서 먼저 받고 오프라인에서만 저장한 것을 연다', async ({ page, context }) => {
    let loads = 0
    page.on('load', () => loads++)
    await page.route('**/robots.txt', (route) => route.fulfill({ body: '' }))
    await page.goto('/robots.txt') // 앱을 열기 전에 옛 버전의 캐시를 심는다.
    await page.evaluate(() => Promise.all(['hq-shell-2.13.0', 'other'].map((name) => caches.open(name))))
    loads = 0
    await page.goto('/#/overview')
    await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller?.scriptURL)).toMatch(/\/sw\.js$/)
    expect(await page.evaluate(() => new Promise((resolve) => {
      const { port1, port2 } = new MessageChannel()
      port1.onmessage = ({ data }) => resolve(data)
      navigator.serviceWorker.controller!.postMessage({ type: 'VERSION' }, [port2])
    }))).toEqual({ type: 'VERSION', version: VERSION })
    expect(await page.evaluate(() => caches.keys())).not.toContain('hq-shell-2.13.0')
    expect(await page.evaluate(() => caches.keys())).toContain('other')
    expect(loads).toBe(1)

    await page.reload()
    const stored = () => page.evaluate(async (name) => (await (await caches.open(name)).keys()).map((r) => new URL(r.url).pathname), `hq-shell-${VERSION}`)
    await expect.poll(stored).toEqual(expect.arrayContaining(['/index.html', expect.stringMatching(/^\/assets\/.+\.js$/), expect.stringMatching(/^\/assets\/.+\.css$/)]))
    expect((await stored()).filter((path) => path.startsWith('/api/'))).toEqual([])

    // 저장한 화면이 낡았어도 서버의 새 화면이 나온다.
    const age = () => page.evaluate(async (name) => {
      const cache = await caches.open(name)
      await cache.put('/index.html', new Response('<title>낡은 화면</title>', { headers: { 'Content-Type': 'text/html' } }))
    }, `hq-shell-${VERSION}`)
    await age()
    await page.reload()
    await expect(page).toHaveTitle('범용 비서실')
    await expect.poll(() => page.evaluate(async () => (await (await caches.match('/index.html'))!.text()).includes('범용 비서실'))).toBe(true)

    await context.setOffline(true)
    await page.reload()
    await expect(page.getByRole('heading', { level: 1, name: '범용 비서실' })).toBeVisible()
    await context.setOffline(false)
  })
})
