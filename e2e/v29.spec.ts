import { expect, type Page } from '@playwright/test'
import { API, TOKEN, expectLayer, expectTab, go, logIn, sessionOf, test } from './fixtures'

const now = Date.parse('2026-12-26T15:00:00+09:00')
const iso = (minutes: number) => new Date(now + minutes * 60_000).toISOString()
const LONG = '공개 자료를 모두 읽고 근거마다 링크를 붙인 다음 검수실에 넘기려고 표를 정리하는 중입니다. '.repeat(3).trim()

const saved = [['1', '보고서 초안 써 줘'], ['2', '발표 순서 정리해 줘'], ['3', '자막 고쳐 줘'], ['4', '접수처에 확인해 줘']].map(([id, text], i) => ({ id, at: iso(i - 60), text, division: 'dev', done: false, ...(i && { remoteId: `r${id}` }) }))
const server = () => [
  { id: 'far', at: iso(-5), action: 'instruct', status: 'running', text: `폰에서 보낸 지시 https://example.com/${'long'.repeat(30)}`, note: LONG },
  { id: 'r4', at: iso(-57), action: 'instruct', status: 'blocked', text: '접수처에 확인해 줘', note: '대표 승인이 필요합니다' },
  { id: 'r3', at: iso(-58), action: 'instruct', status: 'done', text: '자막 고쳐 줘', updatedAt: iso(-1) },
  { id: 'r2', at: iso(-59), action: 'instruct', status: 'running', text: '발표 순서 정리해 줘', note: LONG },
  { id: 'r1', at: iso(-60), action: 'instruct', status: 'queued', text: '보고서 초안 써 줘' },
  { id: 'ok', at: iso(-61), action: 'approve', status: 'queued', name: 'IRONFRONT' },
]

type Call = { method: string; path: string; token?: string }
/** 가짜 서버에 로그인한 뒤 명령창을 연다. list를 바꾸면 다음 조회부터 그것을 준다. */
async function open(page: Page) {
  const api = { list: server() as object[], calls: [] as Call[] }
  await page.clock.setFixedTime(now)
  await page.addInitScript((commands) => localStorage.setItem('ceo-hq.commands.v1', JSON.stringify(commands)), saved)
  await page.route(API, async (route) => {
    const request = route.request()
    const { pathname, search } = new URL(request.url())
    const token = request.headers().authorization
    if (!['/api/live', '/api/providers'].includes(pathname)) api.calls.push({ method: request.method(), path: pathname + search, token })
    if (!(await sessionOf(page.context()))) return route.fulfill({ status: 401, json: { error: 'unauthorized' } })
    await route.fulfill({ json: pathname === '/api/commands' ? { configured: true, commands: api.list } : { configured: true, ok: true, id: 'new', updatedAt: iso(0) } })
  })
  await page.goto('/#/security')
  await logIn(page)
  await expect.poll(() => api.calls.map((c) => c.path)).toEqual(['/api/push/status']) // 보안실이 스스로 읽는 알림 상태
  api.calls.length = 0
  await page.getByRole('banner').getByRole('button', { name: '명령창 열기' }).click()
  return api
}
const panel = (page: Page) => page.getByRole('dialog', { name: 'CEO 명령창' })
const row = (page: Page, text: string) => panel(page).getByRole('listitem').filter({ hasText: text })
const status = (page: Page, text: string) => row(page, text).getByRole('img')

test('명령창을 열면 지시마다 처리 상태와 메모를 보여 주고, 다른 기기의 지시는 읽기만 한다', async ({ page }) => {
  const api = await open(page)
  for (const [text, label, tone] of [['보고서 초안 써 줘', '대기', 'wait'], ['발표 순서 정리해 줘', '진행 중', 'review'], ['자막 고쳐 줘', '완료', 'on'], ['접수처에 확인해 줘', '보류', 'warn']]) {
    await expect(status(page, text)).toHaveAccessibleName(`처리 상태: ${label}`)
    await expect(status(page, text)).toHaveText(label)
    await expect(status(page, text)).toHaveClass(`badge ${tone}`)
    await expect(row(page, text).getByRole('checkbox')).toBeVisible()
  }
  await expect(row(page, '접수처에 확인해 줘')).toContainText('대표 승인이 필요합니다')
  await expect(panel(page)).toContainText('15분 이내 자동 수거 · 대기/진행/완료 상태가 여기에 반영됩니다')
  await expect(panel(page).getByRole('listitem')).toHaveCount(5)
  const far = panel(page).getByRole('listitem').first()
  await expect(far).toContainText('폰에서 보낸 지시')
  await expect(far).toContainText('서버 기록')
  await expect(far.locator('input')).toHaveCount(0)
  await expect(far.getByRole('button')).toHaveCount(1)
  await expect(far.getByRole('button')).toHaveAccessibleName(/^‘폰에서 보낸 지시.*’ 전체 전문 보기$/)
  expect(api.calls).toEqual([{ method: 'GET', path: '/api/commands?limit=100', token: undefined }]) // 스스로 되풀이해 부르지 않는다.
  expect(await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }, history.state, location.href]) + document.querySelector('dialog')!.outerHTML)).not.toContain(TOKEN)
})

test('상태 새로고침은 히스토리를 쌓지 않고 새 상태를 받으며, 지시를 보낸 뒤에는 스스로 한 번 읽는다', async ({ page }) => {
  const api = await open(page)
  await expect(status(page, '발표 순서 정리해 줘')).toHaveText('진행 중')
  const length = await page.evaluate(() => history.length)
  api.list = server().map((c) => (c.id === 'r2' ? { ...c, status: 'done', note: '정리를 마쳤습니다' } : c))
  const refresh = page.getByRole('button', { name: '상태 새로고침' })
  await refresh.focus()
  await page.keyboard.press('Enter')
  await expect(status(page, '발표 순서 정리해 줘')).toHaveText('완료')
  await expect(row(page, '발표 순서 정리해 줘')).toContainText('정리를 마쳤습니다')
  await expect(refresh).toBeFocused()
  await expectLayer(page, 1)
  expect(await page.evaluate(() => history.length)).toBe(length)

  api.list = [{ id: 'new', at: iso(0), action: 'instruct', status: 'queued', text: '새 지시 하나' }, ...api.list]
  await page.getByLabel('화면 명령 또는 업무 지시').fill('새 지시 하나')
  await page.keyboard.press('Enter')
  await expect(status(page, '새 지시 하나')).toHaveText('대기')
  await expect(row(page, '새 지시 하나')).toHaveCount(1)
  expect(api.calls.map((c) => `${c.method} ${c.path}`)).toEqual(['GET /api/commands?limit=100', 'GET /api/commands?limit=100', 'POST /api/command', 'GET /api/commands?limit=100'])
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('ceo-hq.commands.v1')!).at(-1).remoteId)).toBe('new')

  await page.goBack()
  await expect(panel(page)).toBeHidden()
  await expectTab(page, 'security')
})

test('긴 글과 메모가 있어도 가로로 넘치지 않고, 메모는 한 줄이며, 누르는 칸은 44px 이상이다', async ({ page }) => {
  await open(page)
  await expect(status(page, '폰에서 보낸 지시')).toBeVisible()
  for (const width of [page.viewportSize()!.width, 320]) {
    await page.setViewportSize({ width, height: 844 })
    const layout = await panel(page).evaluate((dialog) => ({
      over: Math.max(document.documentElement.scrollWidth - innerWidth, dialog.scrollWidth - dialog.clientWidth),
      out: [...dialog.querySelectorAll('.command-log li *')].filter((el) => el.getBoundingClientRect().right > dialog.getBoundingClientRect().right).length,
      small: [...dialog.querySelectorAll('button, label.check')].filter((el) => el.checkVisibility() && Math.round(el.getBoundingClientRect().height) < 44).map((el) => el.outerHTML.slice(0, 100)),
      notes: [...dialog.querySelectorAll('.remote-note')].map((el) => el.getClientRects().length === 1 && el.getBoundingClientRect().height < 30),
    }))
    expect(layout).toEqual({ over: 0, out: 0, small: [], notes: [true, true, true] })
  }
})

test('연결하지 않으면 처리 상태를 부르지 않고, 폰에만 저장됐다고 알린다', async ({ page }) => {
  const calls: string[] = []
  await page.route(API, (route) => (calls.push(route.request().url()), route.fulfill({ json: { configured: false } })))
  await page.goto('/#/overview')
  await page.getByRole('banner').getByRole('button', { name: '명령창 열기' }).click()
  await expect(panel(page)).toContainText('로그인하면 서버로 보낼 수 있고, 급하면 ‘비서 채팅용 복사’로 붙여넣어도 돼요')
  await expect(panel(page)).toContainText('폰에만 저장됨 (서버 미전송)')
  await expect(page.getByRole('button', { name: '상태 새로고침' })).toHaveCount(0)
  expect(calls).toEqual([])
})

test('BY 로고와 새 이름이 헤더에서 겹치지 않고, 테마를 따라 뒤집힌다', async ({ page }) => {
  await page.goto('/#/overview')
  await expect(page).toHaveTitle('범용 비서실')
  const { width } = page.viewportSize()!
  for (const w of width < 768 ? [390, 320] : [1440, 1200, 1024, 768]) {
    await page.setViewportSize({ width: w, height: 800 })
    await expect(page.getByRole('heading', { level: 1, name: '범용 비서실', exact: true })).toBeVisible()
    const at = await page.locator('header.top').evaluate((header) => {
      const box = (selector: string) => header.querySelector(selector)!.getBoundingClientRect()
      const [logo, name, mode, theme] = ['.logo', 'h1 strong', '.mode-now', '.theme'].map(box)
      return { square: [logo.width, logo.height], lines: Math.round(name.height), apart: logo.right <= name.left && name.right <= theme.left && mode.right <= theme.left, stacked: name.bottom <= mode.top + 1 || name.right <= mode.left, height: header.getBoundingClientRect().height, over: document.documentElement.scrollWidth - innerWidth }
    })
    expect(at, `${w}px`).toMatchObject({ square: [32, 32], apart: true, stacked: true, over: 0 })
    expect(at.lines, `${w}px 한 줄`).toBeLessThan(30)
    if (w < 768) expect(at.height).toBe(55)
  }
  const fill = (selector: string) => page.locator(selector).first().evaluate((el) => getComputedStyle(el).fill)
  const colors = async (colorScheme: 'light' | 'dark') => (await page.emulateMedia({ colorScheme }), [await fill('.logo rect'), await fill('.logo path')])
  const [light, dark] = [await colors('light'), await colors('dark')]
  expect(light[0]).not.toBe(light[1])
  expect(dark[0]).not.toBe(light[0])
  expect(dark[1]).not.toBe(light[1])
  await go(page, 'projects')
  await expect(page.getByRole('main').getByRole('article', { name: '범용 비서실' })).toBeVisible()
})
