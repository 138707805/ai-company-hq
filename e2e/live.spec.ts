import { expect } from '@playwright/test'
import { go, test } from './fixtures'

const at = '2026-12-25T06:00:00.000Z'
const TOKEN = 'e2e-only-value'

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
        checks: [{ id: 'vivi', status: 200, at }, { id: 'judo-pulse', status: 0, at }],
      },
    })
  })
  await page.goto('/')
  const live = page.getByRole('region', { name: '실시간 현황' })
  await expect(live).toContainText('연결 전')
  expect(calls).toEqual([])

  await live.getByLabel('CEO 토큰').fill(TOKEN)
  await live.getByRole('button', { name: '연결', exact: true }).click()
  await expect(live).toContainText('마지막으로 받은 시각 2026-12-25 15:00 KST')
  await expect(live.getByRole('heading', { name: '실시간 현황' })).toBeFocused()
  await expect(live.getByRole('list', { name: '받은 소식' }).getByRole('listitem')).toHaveCount(2)
  await expect(live.getByRole('list', { name: '앱 접속' })).toContainText('judo-pulse 응답 없음')
  expect(calls[0]).toEqual({ token: `Bearer ${TOKEN}`, body: { since: 0, changes: [] } })
  for (const box of await live.locator('a, button').evaluateAll((all) => all.map((a) => a.getBoundingClientRect().toJSON()))) expect(box.height).toBeGreaterThanOrEqual(44)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)

  // 다른 기기에서 끝낸 프로젝트가 이 화면에도 반영된다.
  await go(page, 'projects')
  await expect(page.locator('#project-ironfront')).toContainText('100%')

  // 토큰은 저장하지 않으므로 새로고침하면 다시 넣는다. 맞춘 자료는 남는다.
  expect(await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }))).not.toContain(TOKEN)
  await page.reload()
  await expect(page.locator('#project-ironfront')).toContainText('100%')
  await go(page, 'overview')
  await expect(live).toContainText('연결 전')
})
