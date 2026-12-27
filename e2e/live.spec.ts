import { expect } from '@playwright/test'
import { TOKEN, go, test, openBoardDetails } from './fixtures'

const at = '2026-12-25T06:00:00.000Z'

test('실시간 연결: 누르기 전에는 서버를 부르지 않고, 연결하면 다른 기기의 변경과 받은 소식을 받은 시각과 함께 보여 준다', async ({ page }) => {
  const calls: { token?: string; body: { since: number; changes: [string, string | null][] } }[] = []
  /** 서버를 흉내 낸다. SQL과 충돌 처리는 단위 테스트가 실제 함수로 확인한다. */
  const items = new Map<string, string | null>([['project:ironfront', '{"progress":100,"status":"done"}']])
  await page.route('**/api/live', async (route) => {
    const body = route.request().postDataJSON()
    calls.push({ token: route.request().headers().authorization, body })
    for (const [key, value] of body.changes) items.set(key, value)
    await route.fulfill({
      json: {
        rev: calls.length, at, items: [...items],
        events: [
          { id: '1', at, repo: 'demo', kind: 'merge', title: '#7 아주 긴 제목의 변경 요청이 좁은 화면에서도 넘치지 않는지 확인합니다', state: 'merged', url: 'https://github.com/o/demo/pull/7' },
          { id: '2', at, repo: 'demo', kind: 'deploy', title: 'Cloudflare Pages', state: 'failure', url: 'https://github.com/o/demo/runs/1' },
        ],
        agents: [{ id: 'muse', seen: at }],
        checks: [{ id: 'vivi', status: 200, at }, { id: 'judo-pulse', status: 0, at }],
      },
    })
  })
  await page.goto('/#/overview')
  await openBoardDetails(page) // 좁은 폰에서는 상세 현황을 펴야 실시간 현황·권한대행 설정이 보인다
  const live = page.getByRole('region', { name: '실시간 현황' })
  await expect(live).toContainText('연결 전')
  expect(calls).toEqual([])

  await live.getByLabel('CEO 토큰').fill(TOKEN)
  await live.getByRole('button', { name: '연결', exact: true }).click()
  await expect(live).toContainText('마지막으로 받은 시각 2026-12-25 15:00 KST')
  await expect(live.getByRole('heading', { name: '실시간 현황' })).toBeFocused()
  await expect(live.getByRole('list', { name: '받은 소식' }).getByRole('listitem')).toHaveCount(2)
  await expect(live.getByRole('list', { name: '앱 접속' })).toContainText('judo-pulse 응답 없음')
  expect(calls[0]).toEqual({ token: undefined, body: { since: 0, changes: [] } })
  for (const box of await live.locator('a, button').evaluateAll((all) => all.map((a) => a.getBoundingClientRect().toJSON()))) expect(box.height).toBeGreaterThanOrEqual(44)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)

  // 다른 기기에서 끝낸 프로젝트가 이 화면에도 반영된다.
  await go(page, 'projects')
  await expect(page.locator('#project-ironfront')).toContainText('100%')

  // 새로고침해도 로그인한 상태라 토큰을 다시 넣지 않고 켠다. 맞춘 자료도 남는다.
  expect(await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }))).not.toContain(TOKEN)
  await page.reload()
  await expect(page.locator('#project-ironfront')).toContainText('100%')
  await go(page, 'overview')
  await openBoardDetails(page)
  // 켜 뒀던 기기는 로그인 쿠키가 살아 있으면 새로 열어도 스스로 다시 연결한다(2.16).
  await expect(live).toContainText('마지막으로 받은 시각')
  await expect(live.getByLabel('CEO 토큰')).toHaveCount(0)
  await expect(live.getByRole('button', { name: '연결 끊기', exact: true })).toBeVisible()
  await expect(live.getByRole('list', { name: '받은 소식' }).getByRole('listitem')).toHaveCount(2)
})

test('여러 AI: 한 지시를 두 AI에 맡기면 결과를 나란히 보고, 연결 코드는 한 번만 보여 준다', async ({ page }) => {
  const items = new Map<string, string | null>()
  let rev = 0
  await page.route('**/api/live', async (route) => {
    for (const [key, value] of route.request().postDataJSON().changes) items.set(key, value)
    await route.fulfill({ json: { rev: ++rev, at, items: [...items], events: [], agents: [{ id: 'claude', seen: at }], checks: [] } })
  })
  await page.route('**/api/agent/key', (route) => route.fulfill({ json: { ok: true, code: 'f'.repeat(64) } }))
  await page.goto('/#/overview')
  await openBoardDetails(page) // 좁은 폰에서는 상세 현황을 펴야 실시간 현황·권한대행 설정이 보인다
  await page.getByRole('banner').getByRole('button', { name: '명령창 열기' }).click()
  const panel = page.getByRole('dialog', { name: 'CEO 명령창' })
  await panel.getByRole('checkbox', { name: '클로드 듀엣' }).check()
  await panel.getByRole('checkbox', { name: '뮤즈' }).check()
  await panel.getByLabel('화면 명령 또는 업무 지시').fill('무료 온라인 공모전을 찾아 비교표로 정리해 줘')
  await panel.getByRole('button', { name: '실행' }).click()
  await expect(panel.locator('.command-log')).toContainText('뮤즈')
  await page.keyboard.press('Escape')

  const live = page.getByRole('region', { name: '실시간 현황' })
  await live.getByLabel('CEO 토큰').fill(TOKEN)
  await live.getByRole('button', { name: '연결', exact: true }).click()
  const results = live.getByRole('list', { name: /공모전을 찾아.* 결과$/ }).getByRole('listitem')
  await expect(results).toHaveText([/^클로드 듀엣 대기$/, /^뮤즈 대기$/])
  const id = [...items.keys()].find((key) => key.startsWith('command:'))!.slice(8)
  items.set(`report:${id}/claude`, JSON.stringify({ command: id, ai: 'claude', state: 'done', at, text: '공모전 3건을 찾았습니다.\nhttps://example.com/' + 'long-path-'.repeat(20) }))
  items.set(`report:${id}/muse`, JSON.stringify({ command: id, ai: 'muse', state: 'doing', at }))
  await live.getByRole('button', { name: '연결 끊기', exact: true }).click()
  await live.getByRole('button', { name: '실시간 연결 켜기' }).click()
  await expect(results).toHaveText([/보고됨.*공모전 3건/s, /진행 중.*시작한 시각 2026-12-25 15:00 KST/])

  await live.getByRole('button', { name: '뮤즈 연결 코드 만들기' }).click()
  await expect(live.getByRole('textbox', { name: '뮤즈 연결 코드' })).toBeFocused()
  await expect(live.getByRole('textbox', { name: '뮤즈 연결 코드' })).toHaveValue('f'.repeat(64))
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({ width, height: 800 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
    for (const box of await live.locator('a, button, input').evaluateAll((all) => all.map((a) => a.getBoundingClientRect().toJSON()))) expect(box.height).toBeGreaterThanOrEqual(44)
  }
  expect(await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }))).not.toContain('f'.repeat(64))
  await live.getByRole('button', { name: '닫기' }).click()
  await expect(live.getByRole('textbox', { name: '뮤즈 연결 코드' })).toHaveCount(0)
})
