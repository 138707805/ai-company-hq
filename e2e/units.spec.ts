import { expect, type Page } from '@playwright/test'
import { TITLES, expectLayer, expectTab, go, test, type Tab } from './fixtures'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const kpi = (page: Page) => page.getByRole('link', { name: /^D-7 이내 마감/ })

test.beforeEach(({ page }) => page.clock.setFixedTime(new Date('2026-12-25T15:30:00+09:00')))

const SCREENS: [Tab, string[]][] = [
  ['schedule', ['팀 모임', '강추위 주의', 'D-5', '전날 야간근무 주의', '대학원 등록 기간', '야간근무 겹침', '승인 필요', '정보처리기사 필기 원서접수', 'D-24', 'KRISS 60초 숏폼 마감', '28일 교대근무']],
  ['costs', ['2026-12-25 실측', '32%', '14%', '$171.78 / $180 (95%)', '$8.22', '$19.84', '무료 2,000분 100% 소진', '월 −725분', 'd74f9fae', '6.52k / 100k (6.5%)', '152 / 1,000 (15.2%)', '현재 0/50', '0원 사수', '0원 방어 체크리스트']],
  ['intel', ['공개 OSINT 4묶음', 'CISA KEV', 'Hugging Face Blog', 'Spaceflight Now 발사 일정', 'BBC World', 'OPCT OS', '설치 비추천', '담당자 확인 필요', '조치 완료 4건']],
  ['media', ['《둥근 집》', '34.2초', '26.39MB', '−15.2 LUFS', '33.8초', '48.13MB', '−14.4 LUFS', 'B-09 실영상 교체 완료', '검수·제출 승인 대기', '실사 촬영 대기', 'D-35', 'Veo 3.1 Lite', '제작 파이프라인', 'AI 도구 레지스트리']],
  ['career', ['SpeakFlow v11.0', '585/585', 'Orbit Operations Academy', '221/221', '블라인드 점검 경고', '오픽 IH 독학', '아이옵스', '나라스페이스', '한화시스템/ICT AI 인재Pool', 'D-6', '루미르', 'AP Satellite', 'D-35']],
]
for (const [tab, facts] of SCREENS)
  test(`#/${tab}는 개요 카드에서 열리고, 실측 자료를 보여 주며, 뒤로가기로 개요에 돌아온다`, async ({ page }) => {
    await page.goto('/')
    await page.getByRole('region', { name: '조직도' }).getByRole('link', { name: new RegExp(`^${TITLES[tab][1]}`) }).click()
    await expectTab(page, tab)
    for (const fact of facts) await expect(page.getByText(fact).first()).toBeVisible()
    await page.goBack()
    await expectTab(page, 'overview')
  })

test('어느 화면에서든 일곱 본부와 보안센터로 바로 갈 수 있다', async ({ page }, info) => {
  await page.goto('/')
  for (const tab of Object.keys(TITLES) as Tab[]) {
    await go(page, tab)
    if (tab === 'overview' || tab === 'org') continue // 조직도에는 여덟 칸이 이미 있다.
    const wide = info.project.name === 'desktop'
    await expect(page.getByRole('navigation').getByRole('link')).toHaveCount(wide ? 11 : 6)
    const units = page.getByRole('list', { name: '본부 이동' })
    if (wide) await expect(units).toBeHidden()
    else await expect(units.getByRole('link')).toHaveCount(8)
  }
})

test('개요의 여덟 카드에는 0이 아닌 지표가 있고, D-7 이내 마감은 두 건이다', async ({ page }) => {
  await page.goto('/')
  await expect(kpi(page)).toHaveAccessibleName(/^D-7 이내 마감 2건/)
  const counts = page.getByRole('region', { name: '조직도' }).locator('.counts')
  await expect(counts).toHaveText([/조치 완료 4남은 조치 2/, /활성 프로젝트 2IRONFRONT·CEO HQ/, /공모전 마감 4건승인 대기 2/, /완료 자산 2편승인 대기 2/, /학습 앱 2시험 1공고 5/, /OSINT 4묶음/, /다음 일정 D-1팀 모임야간근무 겹침 5건/, /\$171\.78\/\$180.*월 −725분/])
})

test('일정 지시는 날짜와 이름을 채운 명령창을 열고, 닫으면 버튼으로 돌아온다', async ({ page }) => {
  await page.goto('/#/schedule')
  const opener = button(page, '대학원 원본서류 마감 일정 지시')
  await opener.click()
  await expect(page.getByLabel('화면 명령 또는 업무 지시')).toHaveValue('2026-12-30 대학원 원본서류 마감 준비 ')
  await expect(page.getByRole('dialog')).toContainText('일정관리본부')
  await expectLayer(page, 1)
  await page.goBack()
  await expect(opener).toBeFocused()
  await expectTab(page, 'schedule')
})

test('완료 체크는 새로고침해도 남고, 개요 집계와 공모전 화면에 이어진다', async ({ page }) => {
  await page.goto('/#/schedule')
  const team = page.getByRole('checkbox', { name: '팀 모임 완료 체크' })
  await team.check()
  await page.getByRole('checkbox', { name: 'GenRank 동네 호명부 마감 완료 체크' }).check()
  await expect(page.locator('.notice')).toContainText('일정을 완료로 표시했습니다')
  await page.reload()
  await expect(team).toBeChecked()
  await go(page, 'overview')
  await expect(kpi(page)).toHaveAccessibleName(/^D-7 이내 마감 1건/)
  await go(page, 'contests')
  await expect(page.getByText('완료한 항목 1개')).toBeVisible()
  await go(page, 'schedule')
  await team.uncheck()
  await page.reload()
  await expect(team).not.toBeChecked()
})

test('교대근무 달력은 오늘과 근무, 일정 점을 보여 주고 4주씩 옮긴다', async ({ page }) => {
  await page.goto('/#/schedule')
  const cell = (date: string) => page.locator('.shifts td').filter({ has: page.locator(`time[datetime="${date}"]`) })
  await expect(page.locator('.shifts td')).toHaveCount(28)
  await expect(page.locator('.shifts [aria-current="date"]')).toHaveText(/25\s*오늘 주간/)
  await expect(cell('2026-12-29')).toContainText('야간')
  await expect(cell('2026-12-30')).toContainText('비번')
  await expect(cell('2026-12-30').locator('.mark.hot')).toHaveCount(1)
  await expect(cell('2027-01-05').locator('.mark.hot')).toHaveCount(1)
  await button(page, '다음 4주').click()
  await expect(cell('2027-01-18')).toContainText('주간')
  await expect(cell('2027-01-26')).toContainText('야간')
  await expect(page.locator('.shifts [aria-current="date"]')).toHaveCount(0)
  await button(page, '이번 4주').click()
  await expect(page.locator('.shifts [aria-current="date"]')).toHaveCount(1)
})

test('즉시 요약은 연결 전에는 안내만 하고, 연결하면 눌렀을 때만 답을 받아 온다', async ({ page }) => {
  const calls: { path: string; body: unknown; token?: string }[] = []
  let assist: object = { ok: true, model: '@cf/test', text: '첫째 요약\n둘째 요약\n셋째 요약' }
  await page.route('**/api/**', async (route) => {
    const request = route.request()
    calls.push({ path: new URL(request.url()).pathname, body: request.postDataJSON(), token: request.headers().authorization })
    await route.fulfill({ json: { configured: true, assist } })
  })
  await page.goto('/#/intel')
  const view = page.getByRole('region', { name: '즉시 요약' })
  await button(page, '즉시 요약 요청').click()
  await expect(view.getByRole('status')).toContainText('KV에 연결하지 않아 요약을 요청하지 않았습니다')
  await view.getByRole('link', { name: '보안센터 열기' }).click()
  await page.getByLabel('CEO 토큰').fill('e2e-only-value')
  await go(page, 'intel')
  expect(calls).toEqual([])
  await button(page, '즉시 요약 요청').click()
  await expect(view.getByRole('status')).toContainText('셋째 요약')
  expect(calls).toEqual([{ path: '/api/ask', body: { text: '오늘 공개 OSINT 4묶음 핵심을 3줄로 요약해 주세요.' }, token: 'Bearer e2e-only-value' }])
  assist = { ok: false, fallback: true, text: '진행 중 7건입니다' }
  await button(page, '즉시 요약 요청').click()
  await expect(view.getByRole('status')).toContainText('진행 중 7건입니다')
  await expect(view.getByRole('status')).toContainText('규칙 기반 요약')
})

test('보안센터는 1차 방어 조치 현황을 보여 주고, 남은 조치를 지시로 넘긴다', async ({ page }) => {
  await page.goto('/#/security')
  const view = page.getByRole('region', { name: '1차 방어 조치 현황' })
  await expect(view.getByRole('list', { name: '조치 완료' }).getByRole('listitem')).toHaveCount(4)
  await expect(view.getByRole('list', { name: '남은 조치' }).getByRole('listitem')).toHaveCount(2)
  await button(page, 'GET /api/state Cloudflare Access 검토 지시').click()
  await expect(page.getByLabel('화면 명령 또는 업무 지시')).toHaveValue('GET /api/state Cloudflare Access 검토 ')
})
