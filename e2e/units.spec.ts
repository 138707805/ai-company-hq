import { expect, type Page } from '@playwright/test'
import { API, CHIPS, TITLES, chips, expectLayer, expectTab, fillPersonal, go, logIn, moreButton, openBoardDetails, test, type Tab } from './fixtures'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const kpi = (page: Page) => page.getByRole('link', { name: /^D-7 이내 마감/ })

test.beforeEach(async ({ page }) => {
  await fillPersonal(page)
  await page.clock.setFixedTime(new Date('2026-12-25T15:30:00+09:00'))
})

const SCREENS: [Tab, string[]][] = [
  ['schedule', ['견본 방문', '우산 챙기기', 'D-6', '견본 여행', '야간근무 겹침', '승인 필요', '견본 시험 원서접수', 'D-25', '견본 원본 준비', '14일 교대근무']],
  ['costs', ['2026-12-27 기준', '2026-12-25 실측', '32%', '27%', '$171.78 / $180 (95%)', '$8.22', '$19.84', '무료 2,000분 100% 소진', '월 −725분', 'd74f9fae', '6.52k / 100k (6.5%)', '152 / 1,000 (15.2%)', '현재 0/50', '0원 사수', '0원 방어 체크리스트']],
  ['intel', ['공개 OSINT 4묶음', 'CISA KEV', 'Hugging Face Blog', 'Spaceflight Now 발사 일정', 'BBC World', 'OPCT OS', '설치 비추천', '견본 본문입니다.', '조치 완료 6건']],
  ['media', ['《원이 온다, D-ON!》', '31.875초(956f)', '22.59MB', '−14.6 LUFS', '《물의 전쟁》', '33.000초(990f)', '《둥근 집》', '34.200초(1026f)', '《불을 끄고, 공기를 켜다》', '50.09MB', '최종 QA FAIL 0건', '검수·제출 승인 대기', 'Veo 3.1 Lite', '제작 파이프라인', 'AI 도구 레지스트리']],
  ['career', ['SpeakFlow v11.0', '585/585', 'Orbit Operations Academy', '221/221', '블라인드 점검 경고', '오픽 IH 독학', '견본 회사 가', 'D-12', '견본 회사 나']],
]
for (const [tab, facts] of SCREENS)
  test(`#/${tab}는 개요 카드에서 열리고, 실측 자료를 보여 주며, 뒤로가기로 개요에 돌아온다`, async ({ page }) => {
    await page.goto('/#/overview')
    await openBoardDetails(page)
    await page.getByRole('region', { name: '조직도' }).getByRole('link', { name: new RegExp(`^${TITLES[tab][1]}`) }).click()
    await expectTab(page, tab)
    for (const fact of facts) await expect(page.getByText(fact).first()).toBeVisible()
    await page.goBack()
    await expectTab(page, 'overview')
  })

test('어느 화면에서든 열일곱 화면으로 갈 수 있다. 넓으면 메뉴에서 바로, 좁으면 탭바와 업무 칩, 더보기 시트로 간다', async ({ page }, info) => {
  const wide = info.project.name === 'desktop'
  await page.goto('/#/overview')
  for (const tab of Object.keys(TITLES) as Tab[]) {
    await go(page, tab)
    await expectTab(page, tab)
    await expect(page.getByRole('navigation')).toHaveCount(1)
    await expect(page.getByRole('navigation').getByRole('link')).toHaveCount(wide ? 17 : 5)
    await expect(moreButton(page)).toBeVisible({ visible: !wide })
    await expect(chips(page)).toBeVisible({ visible: !wide && tab in CHIPS })
    await expect(page.locator('.units')).toBeHidden()
  }
})

test('개요의 D-7 이내 마감은 두 건이다', async ({ page }) => {
  await page.goto('/#/overview')
  await expect(kpi(page)).toHaveAccessibleName(/^D-7 이내 마감 2건/)
})

test('일정 지시는 날짜와 이름을 채운 명령창을 열고, 닫으면 버튼으로 돌아온다', async ({ page }) => {
  await page.goto('/#/schedule')
  const opener = button(page, '견본 서류 마감 일정 지시')
  await opener.click()
  await expect(page.getByLabel('화면 명령 또는 업무 지시')).toHaveValue('2026-12-31 견본 서류 마감 준비 ')
  await expect(page.getByRole('dialog')).toContainText('일정관리부')
  await expectLayer(page, 1)
  await page.goBack()
  await expect(opener).toBeFocused()
  await expectTab(page, 'schedule')
})

test('완료 체크는 새로고침해도 남고, 개요 집계와 공모전 화면에 이어진다', async ({ page }) => {
  await page.goto('/#/schedule')
  const team = page.getByRole('checkbox', { name: '견본 방문 완료 체크' })
  await team.check()
  await page.getByRole('checkbox', { name: '상주시 대표축제 HWPX 마감 완료 체크' }).check()
  await expect(page.locator('.notice')).toContainText('일정을 완료로 표시했습니다')
  await page.reload()
  await expect(team).toBeChecked()
  await go(page, 'overview')
  await expect(kpi(page)).toHaveAccessibleName(/^D-7 이내 마감 1건/)
  await go(page, 'contests')
  await expect(page.getByText('완료한 항목 2개')).toBeVisible()
  await go(page, 'schedule')
  await team.uncheck()
  await page.reload()
  await expect(team).not.toBeChecked()
})

test('교대근무 달력은 오늘과 근무, 일정 점을 보여 주고 한 주기씩 옮긴다', async ({ page }) => {
  await page.goto('/#/schedule')
  const cell = (date: string) => page.locator('.shifts td').filter({ has: page.locator(`time[datetime="${date}"]`) })
  await expect(page.locator('.shifts td')).toHaveCount(14)
  await expect(page.locator('.shifts [aria-current="date"]')).toHaveText(/25\s*오늘 야간/)
  await expect(cell('2026-12-24')).toContainText('야간')
  await expect(cell('2026-12-26')).toContainText('비번')
  await expect(cell('2026-12-26').locator('.mark:not(.hot)')).toHaveCount(1)
  await button(page, '다음 2주').click()
  await expect(cell('2026-12-28')).toContainText('주간')
  await expect(cell('2027-01-01')).toContainText('야간')
  await expect(cell('2027-01-05').locator('.mark.hot')).toHaveCount(1)
  await expect(page.locator('.shifts [aria-current="date"]')).toHaveCount(0)
  await button(page, '이번 2주').click()
  await expect(page.locator('.shifts [aria-current="date"]')).toHaveCount(1)
})

test('즉시 요약은 로그인 전에는 안내만 하고, 로그인하면 눌렀을 때만 답을 받아 온다', async ({ page }) => {
  const calls: { path: string; body: unknown; token?: string }[] = []
  let assist: object = { ok: true, model: '@cf/test', text: '첫째 요약\n둘째 요약\n셋째 요약' }
  await page.route(API, async (route) => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    if (!['/api/live', '/api/providers'].includes(path)) calls.push({ path, body: request.postDataJSON(), token: request.headers().authorization })
    await route.fulfill({ json: { configured: true, assist } })
  })
  await page.goto('/#/intel')
  const view = page.getByRole('region', { name: '즉시 요약' })
  await button(page, '즉시 요약 요청').click()
  await expect(view.getByRole('status')).toContainText('KV에 연결하지 않아 요약을 요청하지 않았습니다')
  await view.getByRole('link', { name: '보안실 열기' }).click()
  await logIn(page)
  await go(page, 'intel')
  const own = { path: '/api/push/status', body: null, token: undefined } // 보안실이 로그인한 뒤 스스로 읽는 알림 상태
  expect(calls).toEqual([own])
  await button(page, '즉시 요약 요청').click()
  await expect(view.getByRole('status')).toContainText('셋째 요약')
  expect(calls).toEqual([own, { path: '/api/ask', body: { text: '오늘 공개 OSINT 4묶음 핵심을 3줄로 요약해 주세요.' }, token: undefined }])
  assist = { ok: false, fallback: true, text: '진행 중 7건입니다' }
  await button(page, '즉시 요약 요청').click()
  await expect(view.getByRole('status')).toContainText('진행 중 7건입니다')
  await expect(view.getByRole('status')).toContainText('규칙 기반 요약')
})

test('보안실은 1차 방어 조치 현황을 보여 주고, 남은 조치를 지시로 넘긴다', async ({ page }) => {
  await page.goto('/#/security')
  const view = page.getByRole('region', { name: '1차 방어 조치 현황' })
  await expect(view.getByRole('list', { name: '조치 완료' }).getByRole('listitem')).toHaveCount(6)
  await expect(view.getByRole('list', { name: '남은 조치' }).getByRole('listitem')).toHaveCount(2)
  await button(page, 'NCP STS 임시 키 확인 지시').click()
  await expect(page.getByLabel('화면 명령 또는 업무 지시')).toHaveValue('NCP STS 임시 키 확인 ')
})
