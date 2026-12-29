import { expect, type Page } from '@playwright/test'
import { TOKEN, expectTab, go, sessionOf, test } from './fixtures'
import { PERSONAL } from '../src/test-personal'

const at = '2026-12-25T06:00:00.000Z'
const HOOK = 'https://ai-company-hq-3y8.pages.dev/api/github'
const GATES = ['rule', 'facts', 'look', 'anti', 'ceo']

/** 지시 셋을 넣어 둔다: 보완 필요(④), 통과 가능에 게이트를 모두 채움(④), 게이트 하나를 남긴 통과 가능(④). */
const orders = [['fix', '다음 주 일정 정리', '보완 필요\n- 근거가 없습니다'], ['pass', '보고서 다듬기', '통과 가능'], ['last', '발표 순서 정리', '통과 가능']] as const
const saved = {
  'ceo-hq.commands.v1': orders.map(([id, text]) => ({ id, at, text, division: 'schedule', done: false })),
  'ai-company-hq:v1:relay': Object.fromEntries(orders.map(([id]) => [id, { stage: 4 }])),
  'ai-company-hq:v1:reports': orders.map(([command, , text]) => ({ command, ai: 'gpt', state: 'done', at, text })),
  'ai-company-hq:v1:qa': {
    requests: orders.map(([id, name]) => ({ id: `command-${id}`, name, division: 'schedule', note: '결과 검수' })),
    marks: { 'command-fix': { gates: ['rule'] }, 'command-pass': { gates: GATES }, 'command-last': { gates: GATES.filter((g) => g !== 'ceo') } },
  },
}

test.beforeEach(({ page }) => page.clock.setFixedTime(new Date('2026-12-25T15:00:00+09:00')))

/** 처음 열 때만 넣는다. 새로고침하면 앱이 저장한 것을 그대로 읽는다. */
const seed = (page: Page, items: object = saved) =>
  page.addInitScript((items) => {
    if (sessionStorage.getItem('seeded')) return
    sessionStorage.setItem('seeded', '1')
    for (const [key, value] of Object.entries(items)) localStorage.setItem(key, JSON.stringify(value))
  }, { 'ai-company-hq:v1:personal': PERSONAL, ...items })
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const relay = (page: Page, text: string) => page.getByRole('group', { name: `‘${text}’ 자동 릴레이` })
const banner = (page: Page) => page.getByRole('region', { name: '긴급 결재' })
/** 상황판의 상세 현황(좁은 폰에서는 접혀 있다)을 편다. */
async function openDetails(page: Page) {
  const details = page.locator('details.board-more')
  if (!(await details.evaluate((el: HTMLDetailsElement) => el.open))) await details.locator('summary').click()
  await expect(details).toHaveAttribute('open', '')
}
/** 가로 넘침과 44px보다 작은 누르는 칸 */
const layout = (page: Page) =>
  page.evaluate(() => ({
    over: document.documentElement.scrollWidth - innerWidth,
    small: [...document.querySelectorAll('main :is(button, summary, input:not([type]), a.live, .urgent a, label.check)')].filter((el) => el.checkVisibility() && Math.round(el.getBoundingClientRect().height) < 44).map((el) => el.outerHTML.slice(0, 100)),
  }))
const fine = { over: 0, small: [] }

test('릴레이: GPT가 보완 필요라 하면 ⑤가 잠기고, 사유를 적어야만 예외로 넘어가며, 기록은 새로고침해도 남는다', async ({ page }) => {
  await seed(page)
  await page.goto('/')
  await go(page, 'qa')
  const bar = relay(page, '다음 주 일정 정리')
  const next = bar.getByRole('button', { name: '‘다음 주 일정 정리’ 다음 단계로' })
  await expect(next).toBeDisabled()
  await expect(next).toHaveAccessibleDescription(/GPT 검수: 보완 필요 — 보완 후 다시 받거나 사유를 적고 예외 통과하세요.*검수 게이트 1\/5만/)
  await expect(bar.locator('.held')).toHaveText('④ 검수·법무 검문 막힘')

  const force = bar.getByRole('button', { name: '‘다음 주 일정 정리’ 사유 입력 후 강제 예외 통과' })
  const reason = bar.getByLabel('예외 통과 사유')
  await expect(force).toBeDisabled()
  await reason.fill(' 가 ')
  await expect(force).toBeDisabled()
  expect(await layout(page)).toEqual(fine)
  const before = await page.evaluate('history.length')
  await reason.fill('마감이 오늘이라 먼저 넘깁니다')
  await force.click()
  for (const _ of [1, 2]) {
    await expect(bar.locator('[aria-current="step"]')).toHaveText('⑤ CEO 결재/완료')
    await expect(bar).toContainText('CEO 결재까지 끝났습니다')
    await expect(bar).toContainText('예외 통과: 마감이 오늘이라 먼저 넘깁니다 · 2026-12-25 15:00 KST')
    await expect(bar).toContainText('예외로 넘긴 것: GPT 검수·검수실')
    expect(await layout(page)).toEqual(fine)
    expect(await page.evaluate('history.length')).toBe(before)
    await page.reload()
  }
})

test('릴레이: 통과 가능에 게이트를 다 채우면 준비됨을 강조하고, 자동 전이를 켜면 스스로 넘기되 막힌 지시는 그대로 둔다', async ({ page }) => {
  await seed(page)
  await page.goto('/')
  await go(page, 'qa')
  const step = (text: string) => relay(page, text).locator('[aria-current="step"]')
  await expect(relay(page, '보고서 다듬기')).toContainText('CEO 결재로 넘길 준비됨')
  await expect(relay(page, '보고서 다듬기').getByRole('button', { name: /다음 단계로$/ })).toHaveClass(/ready/)
  await expect(relay(page, '발표 순서 정리')).not.toContainText('준비됨')

  const auto = page.getByRole('switch', { name: /^릴레이 자동 전이/ })
  await expect(auto).not.toBeChecked()
  expect((await auto.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  const before = await page.evaluate('history.length')
  await auto.click()
  await expect(step('보고서 다듬기')).toHaveText('⑤ CEO 결재/완료')
  await expect(step('발표 순서 정리')).toHaveText('④ 검수·법무 검문 막힘')
  await expect(step('다음 주 일정 정리')).toHaveText('④ 검수·법무 검문 막힘')

  await page.reload()
  await expect(auto).toBeChecked()
  // 마지막 게이트를 채우는 순간 넘어간다.
  await page.getByRole('article', { name: '발표 순서 정리' }).getByRole('checkbox', { name: /CEO 선승인/ }).check()
  await expect(step('발표 순서 정리')).toHaveText('⑤ CEO 결재/완료')
  await expect(step('다음 주 일정 정리')).toHaveText('④ 검수·법무 검문 막힘')
  await auto.click()
  await expect(auto).not.toBeChecked()
  expect(await page.evaluate('history.length')).toBe(before)
  expect(await layout(page)).toEqual(fine)
})

test('연결 진단: 항목마다 상태와 남은 시간을 보이고, 다시 돌리면 읽기만 하며, 웹훅 주소를 복사하고, 채운 설정은 완료로 바뀐다', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (text: string) => void ((window as unknown as { copied: string }).copied = text) } })
  })
  const bodies: { since: number; changes: unknown[] }[] = []
  const reads: string[] = []
  let events: object[] = []
  let agents: object[] = []
  await page.route('**/api/live', async (route) => {
    bodies.push(route.request().postDataJSON())
    await route.fulfill({ json: { rev: 7, at, items: [], events, agents, checks: [], acting: 'pickle', auto: true, transitions: [], updatedAt: null, freshness: {} } })
  })
  await page.route('**/api/state', async (route) => {
    if (!(await sessionOf(page.context()))) return route.fulfill({ status: 401, json: { error: 'unauthorized' } })
    reads.push(route.request().method())
    await route.fulfill({ json: { configured: true, state: null, updatedAt: '2026-12-25T05:00:00.000Z', freshness: {} } })
  })
  await page.goto('/#/overview')
  await openDetails(page)
  const card = page.getByRole('article', { name: '연결 진단' })
  const row = (name: string) => card.locator('.facts > div').filter({ hasText: name })
  await expect(card.getByRole('heading', { name: '연결·하트비트·웹훅 자가 진단' })).toBeVisible()
  await expect(card.getByText('연결 필요')).toHaveCount(8) // 응답·D1·KV·웹훅 + 4각 교대근무 AI 4종
  await expect(button(page, '진단 다시 돌리기')).toBeDisabled()
  expect([bodies, reads]).toEqual([[], []])

  await page.getByLabel('CEO 토큰').fill(TOKEN)
  await button(page, '연결').click()
  await expect(row('D1 저장소')).toContainText('정상')
  await expect(row('실시간 응답')).toContainText(/정상 약 \d+ms\s*마지막 받은 시각 2026-12-25 15:00 KST/)
  await expect(row('KV 저장소')).toContainText('확인 필요')
  await expect(row('GitHub 웹훅')).toContainText('아직 받은 소식 없음 — 웹훅 미등록일 수 있음')
  await expect(row('뮤즈 신호')).toContainText('코드 미발급')
  expect(reads).toEqual([]) // 평소에는 KV를 부르지 않는다.

  const todo = card.getByRole('list', { name: '남은 설정' }).getByRole('listitem')
  await expect(card.getByRole('heading', { name: '아직 설정이 남았어요' })).toBeVisible()
  await expect(todo).toHaveText([/^① 웹훅 등록 남음/, /^② AI 연결 코드 남음/, /^③ 확인/])
  await expect(todo.first()).toContainText(HOOK)
  await button(page, '웹훅 등록 주소 복사').click()
  await expect(page.getByText('웹훅 등록 주소를 복사했습니다.')).toBeVisible()
  expect(await page.evaluate(() => (window as unknown as { copied: string }).copied)).toBe(HOOK)
  expect(await layout(page)).toEqual(fine)

  agents = [{ id: 'pickle', seen: '2026-12-25T05:57:34.000Z' }, { id: 'claude', seen: null }]
  const sent = bodies.length
  await button(page, '진단 다시 돌리기').click()
  await expect(row('피클 신호')).toContainText('12분 34초 남음')
  await expect(row('피클 신호')).toContainText('마지막 하트비트 2026-12-25 14:57 KST')
  await expect(row('듀엣 신호')).toContainText('신호 없음')
  await expect(row('KV 저장소')).toContainText(/정상\s*마지막 동기화 2026-12-25 14:00 KST/)
  await expect(todo).toHaveText([/^① 웹훅 등록 남음/, /^② AI 연결 코드 완료/, /^③ 확인/])
  expect([bodies.length, bodies.at(-1), reads]).toEqual([sent + 1, { since: 7, changes: [] }, ['GET']])

  events = [{ id: '1', at, repo: 'demo', kind: 'pr', title: '변경 요청', state: 'open', url: 'https://github.com/o/demo/pull/1' }]
  await button(page, '진단 다시 돌리기').click()
  await expect(row('GitHub 웹훅')).toContainText('최근 수신 2026-12-25 15:00 KST')
  await expect(card.getByRole('list', { name: '남은 설정' })).toHaveCount(0)
  expect(await page.content()).not.toContain(TOKEN)
  expect(await layout(page)).toEqual(fine)
})

test('데이터 신선도: 부 화면에 기준 날짜를 적고, 하루가 지나면 갱신 필요로 바뀌며, 실시간 값과 섞지 않는다', async ({ page }) => {
  await page.route('**/api/live', (route) => route.fulfill({ json: { rev: 1, at, items: [], events: [], agents: [], checks: [] } }))
  await page.goto('/#/overview')
  const chips = page.getByRole('group', { name: '상황판 숫자 칩' })
  await expect(chips.getByRole('link')).toHaveCount(3)
  await expect(page.locator('main .report')).toHaveCount(0) // 초슬림 상황판에는 손으로 적은 요약 보고가 없다.
  await expect(page.getByText('갱신 필요')).toHaveCount(0)

  for (const [now, stale] of [['2026-12-27T23:59:59+09:00', false], ['2026-12-28T00:00:00+09:00', true]] as const) {
    await page.clock.setFixedTime(new Date(now))
    await page.goto('/#/schedule')
    await page.reload()
    for (const tab of ['schedule', 'costs', 'contests', 'security', 'intel', 'legal'] as const) {
      await go(page, tab)
      await expectTab(page, tab)
      const snapshot = page.locator('main .report').first().getByRole('group', { name: /^데이터 기준 / })
      await expect(snapshot, tab).toHaveText(`데이터 기준 2026-12-27${stale ? ' 갱신 필요' : ''}`)
      expect((await layout(page)).over, tab).toBe(0)
    }
    await go(page, 'overview')
    await expect(chips).toBeVisible()
    expect((await layout(page)).over, 'overview').toBe(0)
  }

  await go(page, 'contests')
  const report = page.locator('main .report').first()
  await expect(report.getByRole('group', { name: /^데이터 기준 / })).toHaveAccessibleName('데이터 기준 2026-12-27, 손으로 적은 값, 1일 지나 갱신 필요')

  await go(page, 'overview')
  await openDetails(page)
  const live = page.getByRole('region', { name: '실시간 현황' })
  await expect(live.getByText('실시간', { exact: true })).toHaveCount(0)
  await live.getByLabel('CEO 토큰').fill(TOKEN)
  await live.getByRole('button', { name: '연결', exact: true }).click()
  await expect(live.getByText('실시간', { exact: true })).toHaveCount(2) // 실시간 현황과 AI 연결
  await expect(chips.getByText('실시간', { exact: true })).toHaveCount(0)
  await expect(chips).not.toContainText('갱신 필요')
})

test('상황판 숫자 칩: 세 수를 보이고 그 화면으로 가며, 수치가 바뀌면 칩 숫자도 바로 바뀐다', async ({ page }) => {
  await seed(page)
  await page.goto('/#/overview')
  const chips = page.getByRole('group', { name: '상황판 숫자 칩' }).getByRole('link')
  await expect(chips).toHaveCount(3)
  await expect(banner(page)).toHaveCount(0) // 초슬림 상황판: 중복 긴급 결재 배너를 두지 않는다.
  const names = await chips.evaluateAll((all) => all.map((a) => a.getAttribute('aria-label')))
  expect(names).toEqual(['결재 대기 6건, 검수실 열기', expect.stringMatching(/^D-7 이내 마감 [1-9]\d*건, 일정 열기$/), expect.stringMatching(/^가동 중 프로젝트 \d+개, 프로젝트 보드 열기$/)])
  expect(await layout(page)).toEqual(fine)

  for (const [i, tab, query] of [[0, 'qa', ''], [1, 'schedule', ''], [2, 'projects', '?status=active']] as const) {
    await chips.nth(i).click()
    await expectTab(page, tab, query)
    await page.goBack()
    await expectTab(page, 'overview')
    await expect(page.locator('main .c3-box').first()).toBeInViewport({ ratio: 1 }) // 돌아오면 맨 위부터 보인다(v2.27.0: 맨 위는 3칸 관제판).
  }

  // 준비된 지시를 결재로 넘기면 승인 대기가 줄어 숫자 칩이 바로 따라간다.
  await go(page, 'qa')
  await page.getByRole('button', { name: '‘보고서 다듬기’ 다음 단계로' }).click()
  await go(page, 'overview')
  await expect(chips.nth(0)).toHaveAttribute('aria-label', '결재 대기 5건, 검수실 열기')
})

for (const now of ['2026-12-27T15:00:00+09:00'])
  test(`390×700의 첫 화면(${now.slice(0, 10)})은 채팅이고, 상황판은 내 결재 대기 칸이 스크롤 없이 보이고 상세 현황이 접혀 있으며, 320px에서도 넘치지 않는다`, async ({ page }) => {
    await seed(page)
    await page.clock.setFixedTime(new Date(now))
    await page.setViewportSize({ width: 390, height: 700 })
    await page.goto('/')
    await expectTab(page, 'chat')
    await expect(page.getByRole('link', { name: /— 상황판 열기$/ })).toBeInViewport({ ratio: 1 })

    await go(page, 'overview')
    const details = page.locator('details.board-more')
    await expect(details).not.toHaveAttribute('open', '') // 좁은 폰에서는 상세 현황을 접어 둔다.
    await expect(page.locator('.report, .kpi, .urgent, .mode-on')).toHaveCount(0)
    const hidden = (selector: string) =>
      page.evaluate((selector) => {
        const [top, bottom] = [document.querySelector('header')!.getBoundingClientRect().bottom, document.querySelector('nav')!.getBoundingClientRect().top]
        return [...document.querySelectorAll(selector)].filter((el) => {
          const r = el.getBoundingClientRect()
          return r.top < top || r.bottom > bottom || r.left < 0 || r.right > innerWidth
        }).map((el) => el.className || el.textContent)
      }, selector)
    expect(await hidden('main .c3-box:first-child, main .c3-box:first-child :is(a, button)')).toEqual([]) // v2.27.0: 맨 위는 3칸 관제판이고, 넘기지 않아도 내 결재 대기가 다 보인다.
    for (const width of [390, 360, 320]) {
      await page.setViewportSize({ width, height: 700 })
      expect(await layout(page), `${width}px`).toEqual(fine)
      await page.goto('/#/qa')
      await expectTab(page, 'qa')
      expect(await layout(page), `검수실 ${width}px`).toEqual(fine)
      await page.goto('/#/overview')
      await expectTab(page, 'overview')
    }
  })
