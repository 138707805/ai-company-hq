import { expect, type Page } from '@playwright/test'
import { TOKEN, expectTab, go, test, openBoardDetails } from './fixtures'

const at = '2026-12-25T06:00:00.000Z'
const DISCLAIMER = 'AI 법무 실무 보조이며 변호사 자격이 없습니다. 공식 법적 효력·소송 대리·실제 고소/고발장 제출 대리는 불가합니다.'
const PARTS = ['복무·겸직', 'AI 약관·저작권·초상권', '개인정보·라이선스', '분쟁·고소·고발 초안']
const GATES = ['규정·금지어 0건', '수치·출처·테스트 통과', '화면·워터마크·양식 육안 확인', '탈AI·자연스러움 기준 통과(제10조)', '제출/배포 전 CEO 선승인 확인']
const LIMIT = '금융·결제·외부 최종 제출·소속기관 승인·삭제 권한 없음 — 조사·정리·초안·인수인계·보고 보조 한정'

test.beforeEach(({ page }) => page.clock.setFixedTime(new Date('2026-12-25T15:00:00+09:00')))

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: true })
/** 가로 넘침과 44px보다 작은 누르는 칸 */
const layout = (page: Page) =>
  page.evaluate(() => ({
    over: document.documentElement.scrollWidth - innerWidth,
    small: [...document.querySelectorAll('main :is(button, summary, a.live, label.check)')].filter((el) => el.checkVisibility() && el.getBoundingClientRect().height < 44).map((el) => el.outerHTML.slice(0, 100)),
  }))
async function order(page: Page, text: string) {
  await page.getByRole('banner').getByRole('button', { name: '명령창 열기' }).click()
  const panel = page.getByRole('dialog', { name: 'CEO 명령창' })
  await panel.getByLabel('화면 명령 또는 업무 지시').fill(text)
  await panel.getByRole('button', { name: '실행' }).click()
  await expect(panel.locator('.command-log')).toContainText(text)
  await page.keyboard.press('Escape')
  await expect(panel).toBeHidden()
}

test('법무실: 면책 고지와 3줄 요약 보고, 네 파트의 점검표를 보이고, 체크는 새로고침해도 남으며, 뒤로가기 한 번이면 개요다', async ({ page }) => {
  await page.goto('/#/overview')
  await go(page, 'legal')
  await expectTab(page, 'legal')
  await expect(page.getByRole('note')).toHaveText(DISCLAIMER)
  await expect(page.getByRole('note')).toBeInViewport({ ratio: 1 })
  const report = page.getByRole('region', { name: '법무실장 (직속) 요약 보고' })
  await expect(report.locator('dt')).toHaveText(['핵심 현황', '리스크·대기', 'CEO 결재 요청'])
  await expect(report).toContainText('법무 점검 0/19')

  const before = await page.evaluate('history.length')
  for (const [i, part] of PARTS.entries()) {
    await button(page, part).click()
    await expect(page.getByRole('checkbox')).toHaveCount([4, 6, 4, 5][i])
    expect(await layout(page), part).toEqual({ over: 0, small: [] })
  }
  await button(page, PARTS[0]).click()
  const check = page.getByRole('checkbox', { name: '공모전 출품의 소속기관 승인 확인' })
  await check.check()
  await expect(report).toContainText('법무 점검 1/19 · 복무 1/4')
  expect(await page.evaluate('history.length')).toBe(before)
  await page.goBack()
  await expectTab(page, 'overview')

  await page.goto('/#/legal')
  await page.reload()
  await expect(check).toBeChecked()
  await check.uncheck()
  await expect(report).toContainText('법무 점검 0/19')
})

test('법무실: 초안 두 가지를 자리표시자와 면책 문구까지 그대로 복사하고, 제출하는 버튼은 없다', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (text: string) => void ((window as unknown as { copied: string }).copied = text) } })
  })
  await page.goto('/#/legal')
  await button(page, PARTS[3]).click()
  for (const name of ['내용증명 기본 초안', '고소장 기본 초안']) {
    const copy = button(page, `${name} 복사`)
    if (!(await copy.isVisible())) await page.locator('details.draft summary').filter({ hasText: name }).click()
    await copy.click()
    await expect(page.getByText(`‘${name}’을 복사했습니다`)).toBeVisible()
    const text = await page.evaluate(() => (window as unknown as { copied: string }).copied)
    for (const part of [name, DISCLAIMER, '변호사 확인 전 초안', '[상대방]', '[날짜]', '[사실관계]']) expect(text).toContain(part)
  }
  expect(await layout(page)).toEqual({ over: 0, small: [] })
  await expect(page.getByRole('main').getByRole('button', { name: /제출|전송|보내기/ })).toHaveCount(0)
})

test('조직도: 직속 세 팀과 권한대행 서열이 보이고, 카드가 길어지면 스크롤해 아래 부까지 볼 수 있으며, 법무실 칸은 법무실로 간다', async ({ page }) => {
  await page.goto('/#/overview')
  await go(page, 'org')
  const tree = page.getByRole('list', { name: '전사 조직도' })
  await expect(tree.getByText('직속', { exact: true })).toHaveCount(3)
  const line = tree.locator('.acting-line')
  await expect(line).toBeInViewport({ ratio: 1 })
  await expect(line).toContainText('지금 총괄: 확인 전')
  await expect(line).toContainText('1순위 피클 → 2순위 클로드 듀엣 → 3순위 뮤즈')
  // 카드마다 산하 팀 칩과 담당 AI 배지가 붙어 높이가 자연스럽게 늘어난다. 아래 부는 스크롤해서 본다.
  expect(await page.evaluate('scrollY')).toBe(0)
  await tree.locator('.node').last().scrollIntoViewIfNeeded()
  await expect(tree.locator('.node').last()).toBeInViewport({ ratio: 1 })
  await tree.getByRole('link', { name: /^법무실,/ }).scrollIntoViewIfNeeded()
  await tree.getByRole('link', { name: /^법무실,/ }).click({ position: { x: 12, y: 12 } })
  await expectTab(page, 'legal')
  await page.goBack()
  await expectTab(page, 'org')
})

test('자동 릴레이: 게이트·반려·법무가 남으면 결재로 넘어가지 못하고, 모두 마치면 결재까지 간다', async ({ page }) => {
  const text = '공모전 제안서 초안을 다듬어 줘'
  await page.goto('/#/overview')
  await go(page, 'qa')
  await expect(page.getByRole('region', { name: '자동 릴레이' })).toContainText('맡긴 지시가 없습니다')
  await order(page, text)
  const bar = page.getByRole('group', { name: `‘${text}’ 자동 릴레이` })
  const now = bar.locator('[aria-current="step"]')
  const next = bar.getByRole('button', { name: `‘${text}’ 다음 단계로` })
  const why = bar.getByRole('list', { name: '결재로 넘기지 못하는 까닭' })
  const before = await page.evaluate('history.length')
  await expect(bar.locator('ol > li')).toHaveCount(5)
  for (const name of ['① CEO 지시', '② 비서실 배정', '③ 담당 AI 실행']) {
    await expect(now).toHaveText(name)
    await expect(bar.locator('.held')).toHaveCount(0)
    await next.click()
  }
  await expect(now).toHaveText('④ 검수·법무 검문 막힘')
  await expect(now).toHaveClass(/held/)
  await expect(next).toBeDisabled()
  await expect(why).toContainText('연결된 검수 항목이 없습니다')
  await expect(why).toContainText('법무 체크 0/2')
  expect(await layout(page)).toEqual({ over: 0, small: [] })

  // 게이트를 다 채워도 반려면 막는다.
  await button(page, `${text} 검수 요청`).click()
  const card = page.getByRole('article', { name: text, exact: true })
  await expect(card).toContainText('릴레이 ④ 검수·법무 검문')
  await expect(why).toContainText('검수 게이트 0/5만')
  for (const gate of GATES) await page.getByRole('checkbox', { name: `${text} ${gate}` }).check()
  await expect(why).not.toContainText('게이트')
  await button(page, `${text} 반려`).click()
  await page.getByLabel(/^반려 사유/).fill('출처 누락')
  await button(page, '반려 확정').click()
  await expect(why).toContainText('검수실이 반려했습니다: 출처 누락')
  await expect(next).toBeDisabled()
  await button(page, /^전체/).click()
  await button(page, `${text} 재검수`).click()
  for (const gate of GATES) await page.getByRole('checkbox', { name: `${text} ${gate}` }).check()
  await button(page, `${text} 검수 통과`).click()
  await expect(why.getByRole('listitem')).toHaveCount(1)
  expect(await page.evaluate('history.length')).toBeLessThanOrEqual((before as number) + 1) // 반려 양식의 엔트리 하나뿐이고, 단계는 쌓지 않는다.

  await why.getByRole('link', { name: '법무실 열기' }).click()
  await expectTab(page, 'legal')
  for (const name of ['공모전 출품의 소속기관 승인 확인', '상업 이용 약관 확인']) await page.getByRole('checkbox', { name }).check()
  await go(page, 'qa')
  await expect(bar.locator('.held')).toHaveCount(0)
  await next.click()
  await expect(now).toHaveText('⑤ CEO 결재/완료')
  await expect(bar.locator('ol')).toBeFocused()
  await expect(next).toHaveCount(0)
  await page.reload()
  await expect(now).toHaveText('⑤ CEO 결재/완료')
})

test('권한대행: 개요와 헌법·SOP에 서열과 자동 복귀 규칙, 뮤즈의 제한, 권한 매트릭스를 보인다', async ({ page }) => {
  await page.goto('/#/overview')
  await openBoardDetails(page)
  const board = page.getByRole('group', { name: '권한대행 서열과 자동 복귀' })
  for (const box of [board, null]) {
    if (!box) await go(page, 'charter')
    const rules = (box ?? page.getByRole('region', { name: '권한대행 서열과 자동 복귀' })).getByRole('list', { name: '권한대행 서열과 자동 복귀 규칙' }).getByRole('listitem')
    for (const [i, text] of ['1순위 피클 총괄 비서실', '2순위 클로드 듀엣 (Claude Duet)', '3순위 뮤즈 (Muse)', '4순위 GPT 닷츠 (ChatGPT Dots)'].entries()) await expect(rules.nth(i)).toContainText(text)
    await expect(rules.nth(2)).toContainText(LIMIT)
    for (const text of ['자동 승격', '15분 넘게', '한 번만 보내면', '수동 고정', 'CEO 최종 승인 필수']) await expect(rules.filter({ hasText: text })).toHaveCount(1)
  }
  await go(page, 'overview')
  await openBoardDetails(page)
  const rows = board.getByRole('table', { name: '권한대행 AI 공통 브릿지 권한 매트릭스' }).getByRole('row')
  await expect(rows).toHaveCount(12) // 머리글 1 + 다리 7 + 봉인 4 (열은 네 AI: 피클·듀엣·뮤즈·닷츠)
  for (const [i, name] of ['지시 큐 읽기/업데이트', '인수인계 메모 공유', '일정·마감 읽기', '검수 큐 읽기', '법무 체크 읽기', '결과 보고', 'GPT 검수 요청'].entries()) {
    await expect(rows.nth(i + 1).getByRole('rowheader')).toHaveText(name)
    await expect(rows.nth(i + 1).getByRole('cell')).toHaveText(['허용', '허용', '허용', '허용'])
  }
  for (const [i, name] of ['금융·결제', '외부 최종 제출', '소속기관 승인', '삭제'].entries()) {
    await expect(rows.nth(i + 8).getByRole('rowheader')).toHaveText(name)
    await expect(rows.nth(i + 8).getByRole('cell')).toHaveText(['CEO 승인 필수', 'CEO 승인 필수', '불가', 'CEO 승인 필수'])
  }
  for (const width of [320, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 800 })
    expect(await layout(page), String(width)).toEqual({ over: 0, small: [] })
  }
})

test('실시간 현황: 지금 총괄과 전환 기록, 인수인계 메모를 보이고, 고정과 해제를 서버로 보낸다', async ({ page }) => {
  let duty = {
    acting: 'claude', auto: true,
    transitions: [
      { from: 'muse', to: 'claude', at: '2026-12-25T05:58:00.000Z', reason: 'failback' },
      { from: 'pickle', to: 'muse', at: '2026-12-24T22:42:00.000Z', reason: 'timeout' },
    ],
  }
  const pins: unknown[] = []
  await page.route('**/api/live', (route) =>
    route.fulfill({
      json: {
        rev: 1, at, events: [], checks: [], ...duty,
        agents: [{ id: 'pickle', seen: '2026-12-25T05:30:00.000Z' }, { id: 'claude', seen: '2026-12-25T05:58:00.000Z' }, { id: 'muse', seen: null }],
        items: [['handoff:now', JSON.stringify({ ai: 'muse', at, text: '하던 일: 비교표\n남은 일: 링크 확인' })]],
      },
    }),
  )
  await page.route('**/api/agent/acting', (route) => {
    const { ai } = route.request().postDataJSON()
    pins.push(ai)
    const to = ai ?? 'claude'
    duty = { acting: to, auto: ai === null, transitions: [{ from: duty.acting, to, at, reason: ai ? 'manual_override' : 'failback' }, ...duty.transitions] }
    return route.fulfill({ json: { ok: true, ...duty } })
  })
  await page.goto('/#/overview')
  await openBoardDetails(page)
  const live = page.getByRole('region', { name: '실시간 현황' })
  await live.getByLabel('CEO 토큰').fill(TOKEN)
  await live.getByRole('button', { name: '연결', exact: true }).click()
  const panel = live.getByRole('article', { name: '권한대행 현황' })
  const log = panel.getByRole('list', { name: '최근 전환' }).getByRole('listitem')
  await expect(panel).toContainText('지금 총괄: 클로드 듀엣 (2순위) · 자동 복귀 ON')
  await expect(log).toHaveText(['뮤즈 → 듀엣 · 자동 복귀 · 14:58 KST', '피클 → 뮤즈 · 신호 끊김 · 07:42 KST'])
  await expect(panel.getByRole('group', { name: '인수인계 메모' })).toContainText('남은 일: 링크 확인')
  const ais = live.getByRole('list', { name: '연결할 AI' }).locator(':scope > li')
  await expect(ais.nth(0)).toContainText(/1순위.*신호 끊김/)
  await expect(ais.nth(1)).toContainText(/2순위 · 지금 총괄.*신호 유효 13분 남음/)
  await expect(ais.nth(2)).toContainText(LIMIT)

  await panel.getByRole('button', { name: '뮤즈 수동 고정' }).click()
  await page.getByRole('dialog').getByRole('button', { name: '확인' }).click()
  await expect(panel).toContainText('지금 총괄: 뮤즈 (3순위) · 자동 복귀 OFF')
  await expect(log.first()).toHaveText('듀엣 → 뮤즈 · 수동 고정 · 15:00 KST')
  await panel.getByRole('button', { name: '고정 해제' }).click()
  await expect(panel).toContainText('지금 총괄: 클로드 듀엣 (2순위) · 자동 복귀 ON')
  expect(pins).toEqual(['muse', null])
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({ width, height: 800 })
    expect(await layout(page), String(width)).toEqual({ over: 0, small: [] })
  }
})
