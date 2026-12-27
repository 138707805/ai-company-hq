import { expect, type Page } from '@playwright/test'
import { API, TOKEN, expectLayer, expectTab, go, sessionOf, test } from './fixtures'

const LOCAL = '폰에만 저장됨 (서버 미전송)'
const now = Date.parse('2026-12-27T06:00:00+09:00')
const iso = (minutes: number) => new Date(now + minutes * 60_000).toISOString()
const command = (id: string, text: string, minutes: number, more = {}) => ({ id, at: iso(minutes), text, division: 'dev', done: false, ...more })

const region = (page: Page, name: string) => page.getByRole('region', { name, exact: true })
const panel = (page: Page) => page.getByRole('dialog', { name: 'CEO 명령창' })
const row = (page: Page, text: string) => panel(page).getByRole('listitem').filter({ hasText: text })
const press = (page: Page, name: string) => panel(page).getByRole('button', { name, exact: true }).click()
const stored = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('ceo-hq.commands.v1')!) as { text: string; remoteId?: string }[])

/** 저장된 지시를 두고 개요에서 명령창을 연다. */
async function open(page: Page, saved: object[]) {
  await page.addInitScript((commands) => localStorage.getItem('ceo-hq.commands.v1') ?? localStorage.setItem('ceo-hq.commands.v1', JSON.stringify(commands)), saved)
  await page.goto('/#/overview')
  await page.getByRole('banner').getByRole('button', { name: '명령창 열기' }).click()
  await expect(panel(page)).toBeVisible()
}
/** 메모리에만 쌓는 가짜 서버. deny에 든 글은 거절한다. 화면은 토큰 없이 로그인 쿠키로만 부른다. */
async function serve(page: Page) {
  const api = { calls: [] as string[], bodies: [] as Record<string, unknown>[], commands: [] as object[], deny: new Set<string>() }
  await page.route(API, async (route) => {
    const request = route.request()
    const { pathname, search } = new URL(request.url())
    if (!['/api/live', '/api/providers'].includes(pathname)) api.calls.push(`${request.method()} ${pathname}${search}`)
    expect([request.headers().authorization, Boolean(await sessionOf(page.context()))]).toEqual([undefined, true])
    if (pathname === '/api/commands') return route.fulfill({ json: { configured: true, commands: api.commands } })
    if (pathname !== '/api/command') return route.fulfill({ json: { configured: true, state: null, updatedAt: null } })
    const body = request.postDataJSON()
    api.bodies.push(body)
    if (api.deny.has(body.text)) return route.fulfill({ json: { configured: false } })
    const id = `r${api.commands.length + 1}`
    api.commands.unshift({ ...body, id, at: iso(0), status: 'queued' })
    await route.fulfill({ json: { configured: true, ok: true, id } })
  })
  return api
}

// 바깥 요청과 콘솔 오류는 fixtures의 clean이 모든 테스트에서 함께 본다.
test.beforeEach(({ page }) => page.clock.setFixedTime(now))

test('명령창은 한 줄기로 한 번만 그리고, 스크롤해도 헤더와 닫기 버튼이 남으며, 어느 블록도 잘리거나 겹치지 않는다', async ({ page }, info) => {
  await open(page, [command('1', '남아 있는 지시', -2), command('2', '지울 지시', -1)])
  await press(page, '‘지울 지시’ 삭제')
  await page.getByRole('dialog', { name: /삭제할까요/ }).getByRole('button', { name: '확인' }).click()
  const dialog = panel(page)
  await expect(dialog.getByRole('status')).toHaveText('지시를 삭제했어요.')
  for (const [width, height] of info.project.name === 'desktop' ? [[1280, 720], [768, 700]] : [[390, 700], [360, 640], [390, 844]]) {
    await page.setViewportSize({ width, height })
    const size = `${width}×${height}`
    await expect(page.getByRole('dialog')).toHaveCount(1)
    for (const one of [dialog.getByText('분류 기준:'), dialog.getByRole('group', { name: '맡길 AI' }), dialog.locator('fieldset'), dialog.getByText('고르지 않으면 총괄 비서실이 맡고'), dialog.getByText('지시를 삭제했어요.'), dialog.locator('.command-body')]) await expect(one, size).toHaveCount(1)

    const frame = () =>
      dialog.evaluate((el) => {
        const rect = el.getBoundingClientRect()
        const nav = document.querySelector('nav')!.getBoundingClientRect()
        const body = el.querySelector('.command-body')!
        return {
          scrolls: el.scrollHeight - el.clientHeight > 1 || el.scrollTop > 0,
          bodyScrolls: body.scrollHeight > body.clientHeight,
          over: Math.max(el.scrollWidth - el.clientWidth, body.scrollWidth - body.clientWidth, document.documentElement.scrollWidth - innerWidth),
          inside: rect.top >= 0 && rect.left >= 0 && rect.right <= innerWidth && rect.bottom <= (innerWidth < 768 ? nav.top : innerHeight),
          rules: [getComputedStyle(el).overflowY, getComputedStyle(el).overscrollBehaviorY, getComputedStyle(body).overflowY, getComputedStyle(body).overscrollBehaviorY],
        }
      })
    const body = dialog.locator('.command-body')
    const close = dialog.getByRole('button', { name: '명령창 닫기' })
    for (const end of [false, true]) {
      await body.evaluate((el, end) => (el.scrollTop = end ? el.scrollHeight : 0), end)
      expect(await frame(), `${size} ${end}`).toEqual({ scrolls: false, bodyScrolls: true, over: 0, inside: true, rules: ['hidden', 'contain', 'auto', 'contain'] })
      await expect(close, size).toBeInViewport({ ratio: 1 })
      expect(await close.evaluate((el) => el.contains(document.elementFromPoint(el.getBoundingClientRect().x + 22, el.getBoundingClientRect().y + 22)))).toBe(true)
    }
    // 끝까지 내리면 마지막 지시가 다 보이고, 그 아래에 여백이 남는다.
    expect(await body.evaluate((el) => el.getBoundingClientRect().bottom - el.querySelector('.command-log li:last-child')!.getBoundingClientRect().bottom)).toBeGreaterThanOrEqual(19)

    // 적힌 순서대로 아래로 이어지고, 저마다 헤더 아래에서 온전히 보인다.
    const blocks = ['.command-link', '.mic', '.command-form', '#command-assign', '.assign-basis', 'fieldset', '.command-status', '#command-log', '.copy', '.command-log li']
    const seen = await body.evaluate((el, blocks) => {
      const at = (selector: string) => el.querySelector(selector)!.getBoundingClientRect()
      const rects = blocks.map(at).map(({ top, bottom }) => ({ top: top + el.scrollTop, bottom: bottom + el.scrollTop }))
      return {
        overlap: blocks.filter((_, i) => i > 0 && rects[i].top < rects[i - 1].bottom - 0.5),
        cut: blocks.filter((selector) => {
          el.querySelector(selector)!.scrollIntoView({ block: 'nearest' })
          const [box, view] = [at(selector), el.getBoundingClientRect()]
          return box.top < view.top - 0.5 || box.bottom > view.bottom + 0.5
        }),
      }
    }, blocks)
    expect(seen, size).toEqual({ overlap: [], cut: [] })
  }
  // 배경을 눌러도 닫히지 않고, 닫으면 display:flex가 남지 않는다.
  await page.mouse.click(5, 5)
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: '명령창 닫기' }).click()
  await expect(page.locator('dialog')).toHaveCount(0)
  await expectTab(page, 'overview')
})

test('로그인하기 전에는 폰에만 저장됐다고 알리고, 토큰 칸을 펴도 서버를 부르지 않는다', async ({ page }, info) => {
  if (info.project.name === 'android') await page.setViewportSize({ width: 390, height: 700 })
  const api = await serve(page)
  await open(page, [command('1', '아직 안 보낸 일', -2)])
  const dialog = panel(page)
  await expect(dialog.getByRole('group', { name: '서버 연결' })).toContainText(LOCAL)
  await expect(dialog.getByRole('group', { name: '서버 연결' })).toContainText('한 번 로그인하면 이 브라우저에서 30일 동안 유지돼요. 토큰은 저장하지 않아요')
  await expect(row(page, '아직 안 보낸 일')).toContainText(LOCAL)
  await expect(page.getByText('정적 웹앱이라')).toHaveCount(0)
  await expect(dialog.getByRole('button', { name: '비서 채팅용 복사' })).toBeEnabled()
  await expect(dialog.getByLabel('화면 명령 또는 업무 지시')).toBeInViewport({ ratio: 1 })
  await press(page, '로그인')
  const field = dialog.getByLabel('CEO 토큰')
  await expect(field).toBeFocused()
  await expect(field).toHaveAttribute('type', 'password')
  await expect(field).toHaveAttribute('autocomplete', 'off')
  for (const target of await dialog.getByRole('group', { name: '서버 연결' }).locator('button, input').all()) expect((await target.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  await press(page, '로그인') // 비워 두면 브라우저가 막는다.
  expect(api.calls).toEqual([])
})

test('창을 닫지 않고 로그인해, 미전송 지시를 오래된 순으로 올리고 실패한 것은 재전송한다', async ({ page }, info) => {
  if (info.project.name === 'android') await page.setViewportSize({ width: 390, height: 700 })
  const api = await serve(page)
  api.deny.add('막히는 일')
  await open(page, [command('1', '먼저 할 일', -30, { projectId: 'ironfront', tool: '도구', ai: ['muse'] }), command('2', '막히는 일', -20), command('3', '끝낸 일', -10, { done: true })])
  const dialog = panel(page)
  const link = dialog.getByRole('group', { name: '서버 연결' })
  const length = await page.evaluate(() => history.length)
  await press(page, '로그인')
  await dialog.getByLabel('CEO 토큰').fill(TOKEN)
  await page.keyboard.press('Enter')
  await expect(link).toContainText('서버 연결됨 · 새 지시 바로 전송')
  await expect(link).toBeFocused()
  await expect(dialog.getByLabel('CEO 토큰')).toHaveCount(0)
  const send = dialog.getByRole('button', { name: '미전송 지시 서버로 보내기' })
  await expect(send).toBeInViewport({ ratio: 1 })
  expect((await send.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  expect(api.calls).toEqual(['GET /api/commands?action=instruct&limit=5', 'GET /api/handover', 'GET /api/kakao/callback', 'GET /api/push/status', 'GET /api/commands?limit=100']) // 로그인만으로는 읽기만 하고 아무것도 보내지 않는다.
  // 토큰은 뒤에 깔린 개요의 입력칸까지 포함해 어디에도 속성으로 남지 않는다.
  expect(await page.evaluate(() => JSON.stringify([document.documentElement.outerHTML, { ...localStorage }, { ...sessionStorage }, history.state, location.href]))).not.toContain(TOKEN)

  await send.click()
  const status = dialog.getByRole('status')
  await expect(status).toHaveText('서버로 보냈어요 · 성공 1건·실패 1건 · KV가 연결되지 않아 로컬 모드로 동작합니다')
  await expect(status).toBeInViewport({ ratio: 1 })
  expect(api.bodies).toEqual([
    { action: 'instruct', projectId: 'ironfront', name: 'IRONFRONT', text: '먼저 할 일', division: 'dev', tool: '도구', ai: ['muse'] },
    { action: 'instruct', text: '막히는 일', division: 'dev' },
  ])
  // 끊긴 것을 위의 배지에도 적고, 보낸 것과 보내지 못한 것을 섞지 않는다.
  await expect(link).toContainText(LOCAL)
  await expect(row(page, '먼저 할 일')).toContainText('서버 전송됨')
  await expect(row(page, '막히는 일')).toContainText(`서버로 보내지 못했어요. KV가 연결되지 않아 로컬 모드로 동작합니다`)
  const retry = dialog.getByRole('button', { name: '‘막히는 일’ 재전송' })
  expect((await retry.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  expect(await dialog.evaluate((el) => [el.scrollWidth - el.clientWidth, el.querySelector('.command-body')!.scrollWidth - el.querySelector('.command-body')!.clientWidth])).toEqual([0, 0])

  api.deny.clear()
  await retry.click()
  await expect(row(page, '막히는 일').getByRole('img')).toHaveAccessibleName('처리 상태: 대기')
  await expect(row(page, '먼저 할 일').getByRole('img')).toHaveAccessibleName('처리 상태: 대기')
  await expect(link).toContainText('서버 연결됨')
  await expect(send).toHaveCount(0) // 끝낸 일만 남아 더 보낼 것이 없다.
  expect(api.bodies.at(-1)).toEqual(api.bodies.at(-2))
  expect((await stored(page)).map((c) => c.remoteId)).toEqual(['r1', 'r2', undefined])
  await expect(dialog.getByRole('button', { name: '비서 채팅용 복사' })).toBeVisible()

  // 이어서 쓴 지시는 바로 올라간다. 서버의 목록에 아직 없으면 KV 대기로 적는다.
  await page.route('**/api/commands?*', (route) => route.fulfill({ json: { configured: true, commands: [] } }))
  await dialog.getByLabel('화면 명령 또는 업무 지시').fill('바로 올라갈 일')
  await page.keyboard.press('Enter')
  await expect(row(page, '바로 올라갈 일')).toContainText('서버 전송됨 · KV 대기')
  await expectLayer(page, 1)
  expect(await page.evaluate(() => history.length)).toBe(length)

  // 새로 열어도 로그인과 지시, id가 남는다.
  await page.reload()
  await page.getByRole('banner').getByRole('button', { name: '명령창 열기' }).click()
  await expect(link).toContainText('서버 연결됨 · 새 지시 바로 전송')
  await expect(row(page, '바로 올라갈 일')).toContainText('서버 전송됨 · KV 대기')
})

test('유지보수팀: 조직도와 업무 분배표에 있고, 개발부에서 누르면 역할과 분리 원칙, 앱 여덟 곳을 보여 준다', async ({ page }, info) => {
  await page.goto('/#/overview')
  await go(page, 'org')
  const cards = page.getByRole('list', { name: '전사 조직도' }).locator('.branches .node')
  await expect(cards).toHaveCount(8)
  await expect(cards.first()).toContainText('개발부')
  await expect(cards.first()).toContainText('유지보수팀')
  const boxes = await cards.evaluateAll((all) => all.map((el) => el.getBoundingClientRect().toJSON() as DOMRect))
  expect([new Set(boxes.map((b) => Math.round(b.left))).size, new Set(boxes.map((b) => Math.round(b.width))).size, new Set(boxes.map((b) => Math.round(b.height))).size]).toEqual([info.project.name === 'desktop' ? 4 : 2, 1, 1])
  const rows = page.getByRole('table', { name: '전 부서 업무 분배표' }).locator('tbody tr')
  await expect(rows).toHaveCount(11)
  await expect(rows.first()).toContainText('개발부 · 개발부장(Claude Code) · 유지보수팀')
  await expect(rows.first()).toContainText('개발/게임/PR/테스트/유지보수/장애/버그/패치/에러/Render')

  await cards.first().getByRole('link').click({ position: { x: 12, y: 12 } })
  await expectTab(page, 'projects', '?division=dev')
  await page.getByRole('button', { name: '유지보수팀', exact: true }).click()
  const team = region(page, '유지보수팀 실무 패널')
  await expect(team.getByRole('list', { name: '유지보수팀 역할' }).getByRole('heading')).toHaveText(['라이브 상태·헬스 점검', '서버·CI 장애 대응', '라이브러리·패치 업데이트', '깨진 링크·회귀 버그 수정'])
  await expect(region(page, '보안실 원격·인프라팀과의 분리')).toContainText('PC·계정·콘솔의 접근 권한은 보안실 원격·인프라팀이 관리합니다')
  const apps = team.getByRole('list', { name: '배포 앱 헬스' }).getByRole('listitem')
  await expect(apps).toHaveCount(8)
  for (const app of await apps.all()) {
    await expect(app).toContainText('응답 200 · 2026-12-27')
    await expect(app).toContainText('실시간 미확인') // 받지 않은 것을 지금 상태로 꾸미지 않는다.
  }
  const links = team.getByRole('link')
  await expect(links).toHaveCount(12)
  for (const link of await links.all()) {
    await expect(link).toHaveAttribute('href', /^https:\/\//)
    await expect(link).toHaveAttribute('target', '_blank')
    await expect(link).toHaveAttribute('rel', 'noopener noreferrer')
    expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  }
  for (const width of info.project.name === 'desktop' ? [1280, 768] : [390, 320]) {
    await page.setViewportSize({ width, height: 800 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), String(width)).toBe(0)
  }
  await page.goBack()
  await expectTab(page, 'org')
})
