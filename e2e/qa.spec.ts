import { expect, type Page } from '@playwright/test'
import { fillPersonal, expectLayer, expectTab, go, test, type Tab } from './fixtures'

test.beforeEach(({ page }) => page.clock.setFixedTime(new Date('2026-12-25T17:30:00+09:00')))

const CELL = 'Cell-Scientist v3 폴리싱'
const SANGJU = '상주 삼백야 v3 서식2·3'
const GATES = ['규정·금지어 0건', '수치·출처·테스트 통과', '화면·워터마크·양식 육안 확인', '탈AI·자연스러움 기준 통과(제10조)', '제출/배포 전 CEO 선승인 확인']
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const card = (page: Page, name: string) => page.getByRole('article', { name, exact: true })
const cell = (page: Page, name: string) => page.getByRole('list', { name: '전사 조직도' }).locator('.node').filter({ has: page.getByRole('link', { name: `${name}, 화면 열기` }) })
const chip = (page: Page, name: string) => page.getByRole('group', { name: '검수 필터' }).getByRole('button', { name: new RegExp(`^${name} \\d+$`) })
const log = (page: Page) => page.getByRole('list', { name: '검수 완료·반려 이력' }).getByRole('listitem')
const length = 'history.length'

test('반려하면 부 화면과 조직도에 사유가 뜨고, 통과시키면 결재 대기로 바뀌며, 새로고침해도 남는다', async ({ page }) => {
  await page.goto('/#/overview')
  await go(page, 'qa')
  await button(page, `${SANGJU} 반려`).click()
  await expectLayer(page, 1)
  const reason = page.getByLabel('반려 사유(필수, 200자까지)')
  await expect(reason).toBeFocused()
  await reason.fill('   ')
  await button(page, '반려 확정').click()
  await expect(reason).toBeVisible() // 공백만으로는 반려할 수 없다.
  await reason.fill('서식2 여백과 글꼴을 다시 맞추고 출처가 빠진 수치 두 곳을 채운 뒤 다시 요청해 주세요')
  await button(page, '반려 확정').click()
  await expectLayer(page, 0)
  await expect(card(page, SANGJU)).toHaveCount(0)
  await expect(log(page).first()).toBeFocused()
  await expect(log(page).first()).toContainText('반려: 서식2 여백')

  await go(page, 'contests')
  await expect(page.getByRole('list', { name: '검수 결과' })).toContainText(`${SANGJU} 반려: 서식2 여백`)
  await go(page, 'overview')
  await go(page, 'org')
  await expect(cell(page, '공모전·전략부')).toContainText('승인 대기 1')
  await expect(cell(page, '공모전·전략부')).toContainText('반려: 서식2 여백')
  // 긴 사유는 칸 안에서 줄이고, 조직도는 그대로 한 화면에 남는다.
  const found = await page.evaluate(() => {
    const nodes = [...document.querySelectorAll('.tree .node')].map((el) => el.getBoundingClientRect())
    const nav = document.querySelector('nav')!.getBoundingClientRect()
    return { over: document.documentElement.scrollWidth - innerWidth, cells: nodes.length, last: Math.max(...nodes.map((r) => r.bottom)), right: Math.max(...nodes.map((r) => r.right)), floor: nav.top > innerHeight / 2 ? nav.top : innerHeight, width: innerWidth }
  })
  expect(found).toMatchObject({ over: 0, cells: 13 })
  expect(found.last).toBeLessThanOrEqual(found.floor)
  expect(found.right).toBeLessThanOrEqual(found.width)

  await cell(page, '검수실').getByRole('link').click()
  await expectTab(page, 'qa')
  await chip(page, '전체').click()
  await button(page, `${SANGJU} 재검수`).click()
  await expect(card(page, SANGJU)).toBeFocused()
  const pass = button(page, `${SANGJU} 검수 통과`)
  for (const gate of GATES) {
    await expect(pass).toBeDisabled()
    await page.getByRole('checkbox', { name: `${SANGJU} ${gate}` }).check()
  }
  await pass.click()
  await expect(card(page, SANGJU)).toContainText('CEO 결재(승인 대기)')
  await expect(card(page, SANGJU)).toContainText('2026-12-25 17:30 KST')
  await page.reload()
  await expect(log(page).first()).toContainText(SANGJU)
  await chip(page, '통과').click()
  await expect(card(page, SANGJU)).toContainText('CEO 결재(승인 대기)')
  await page.goBack()
  await expectTab(page, 'org')
  await expect(cell(page, '검수실')).toContainText('승인 대기 1')
  await expect(cell(page, '공모전·전략부')).toContainText('승인 대기 2')
  await expect(cell(page, '공모전·전략부')).not.toContainText('반려')
})

test('프로젝트 카드의 [검수 요청]은 큐에 한 번 더해지고, 통과하면 결재 대기 열로 간다', async ({ page }) => {
  await page.goto('/#/projects?division=dev')
  await button(page, 'IRONFRONT 검수 요청').click()
  const queued = page.getByRole('link', { name: 'IRONFRONT 검수 요청됨, 검수실 열기' })
  await expect(queued).toBeFocused()
  await queued.press('Enter')
  await expectTab(page, 'qa')
  await expect(page.getByRole('main').getByRole('article')).toHaveCount(7)
  for (const gate of GATES) await page.getByRole('checkbox', { name: `IRONFRONT ${gate}` }).check()
  await button(page, 'IRONFRONT 검수 통과').click()
  await go(page, 'projects')
  await expect(page.getByRole('region', { name: '검수·승인 대기' }).getByRole('article', { name: 'IRONFRONT' })).toBeVisible()
})

test('반려 양식은 뒤로가기로 닫히고, 그다음 뒤로가기가 조직도로 돌아온다', async ({ page }) => {
  await page.goto('/#/overview')
  await go(page, 'org')
  await go(page, 'qa')
  await button(page, `${CELL} 반려`).click()
  await expectLayer(page, 1)
  await page.goBack()
  await expect(page.getByLabel(/^반려 사유/)).toHaveCount(0)
  await expectTab(page, 'qa')
  await expect(button(page, `${CELL} 반려`)).toBeFocused()
  await page.goBack()
  await expectTab(page, 'org')
})

/** 하단 탭바의 배지. 넓은 화면에서는 숨어 있어 글자로만 본다. */
const badge = (page: Page) => page.locator('nav .count')

test('실측을 마친 게이트는 체크된 채로 열리고, CEO 선승인만 확인하면 통과해 이력과 배지, 개요에 바로 이어진다', async ({ page }) => {
  await page.goto('/#/overview')
  await go(page, 'qa')
  const cell = card(page, CELL)
  await expect(cell).toContainText('검수 게이트 3/5')
  await expect(cell.getByRole('checkbox', { checked: true })).toHaveCount(3)
  await expect(cell).toContainText('pytest 35/35 · 모의심사 84.5/100 · 순열검정 p<0.01')
  await expect(cell).toContainText('대기: 익명 팀명 확정 · 소속 승인 · 최종 제출 승인 필요')
  await expect(badge(page)).toHaveText('6 대기 6건')
  await expect(log(page)).toHaveCount(12)
  const pass = button(page, `${CELL} 검수 통과`)
  await expect(pass).toBeDisabled()
  await page.getByRole('checkbox', { name: `${CELL} ${GATES[3]}` }).check()
  await page.getByRole('checkbox', { name: `${CELL} ${GATES[4]}` }).check()
  await pass.click()

  await expect(cell).toHaveCount(0)
  await expect(log(page)).toHaveCount(13)
  await expect(log(page).first()).toBeFocused()
  await expect(log(page).first()).toBeInViewport()
  await expect(log(page).first()).toContainText(CELL)
  await expect(log(page).first()).toContainText('CEO 결재(승인 대기)')
  await expect(log(page).first()).toContainText('2026-12-25 17:30 KST · 검수실(피클)')
  await expect(badge(page)).toHaveText('5 대기 5건')
  await expect(page.getByRole('region', { name: '검수실장 (직속) 요약 보고' })).toContainText('검수 큐 6건 · 검수 중 5 · 통과 1 · 반려 0')
  await chip(page, '통과').click()
  await expect(cell).toContainText('CEO 결재(승인 대기)')
  await expect(page.locator('.queue').getByRole('article')).toHaveCount(1)

  const approvalChip = page.getByRole('link', { name: /^결재 대기 \d+건, 검수실 열기$/ })
  const approvalCount = async () => Number((await approvalChip.getAttribute('aria-label'))!.match(/결재 대기 (\d+)건/)![1])
  await go(page, 'overview')
  await expect(page.getByRole('group', { name: '상황판 숫자 칩' })).toBeVisible()
  const afterPass = await approvalCount()
  expect(afterPass).toBeLessThanOrEqual(3)

  // 반려하면 결재 대기이던 프로젝트가 내려가 KPI도 함께 줄어든다.
  await go(page, 'qa')
  await button(page, `${SANGJU} 반려`).click()
  await button(page, '수치·근거 보완').click()
  await expect(badge(page)).toHaveText('4 대기 4건')
  await go(page, 'overview')
  expect(await approvalCount()).toBe(afterPass - 1)
})

test('사유 칩은 한 번 눌러 반려하고, 직접 입력은 입력칸으로 가며, 사유가 이력과 부에 남는다', async ({ page }) => {
  const orbit = 'Orbit-Scientist 폴리싱'
  await page.goto('/#/overview')
  await go(page, 'qa')
  await button(page, `${orbit} 반려`).click()
  await expectLayer(page, 1)
  await button(page, '직접 입력').click()
  await expect(page.getByLabel('반려 사유(필수, 200자까지)')).toBeFocused()
  await expect(card(page, orbit)).toBeVisible()
  await button(page, '디자인/여백 수정').click()
  await expectLayer(page, 0)
  await expect(card(page, orbit)).toHaveCount(0)
  await expect(log(page).first()).toBeFocused()
  await expect(log(page).first()).toContainText('반려: 디자인/여백 수정')
  await expect(badge(page)).toHaveText('5 대기 5건')
  await go(page, 'contests')
  await expect(page.getByRole('list', { name: '검수 결과' })).toContainText(`${orbit} 반려: 디자인/여백 수정`)
  await page.goBack()
  await expectTab(page, 'overview')
})

test('보고서와 필터는 히스토리를 쌓지 않고, 새로고침하면 대기 필터로 돌아온다', async ({ page }) => {
  await page.goto('/#/overview')
  await go(page, 'org')
  await go(page, 'qa')
  const before = await page.evaluate(length)
  const report = page.getByRole('region', { name: `${CELL} 검수 보고서` })
  await button(page, `${CELL} 보고서 보기`).click()
  await expect(button(page, `${CELL} 보고서 접기`)).toHaveAttribute('aria-expanded', 'true')
  for (const text of ['금지어·소속 문구 0건 · 블라인드 유지', 'CEO 선승인 미완 — 익명 팀명 확정', '2026-12-26 실측', '검수실(피클)']) await expect(report).toContainText(text)
  await button(page, `${CELL} 보고서 접기`).click()
  await expect(report).toHaveCount(0)
  for (const [name, count] of [['통과', 0], ['반려', 0], ['전체', 6], ['대기', 6]] as const) {
    await chip(page, name).click()
    await expect(chip(page, name)).toHaveAttribute('aria-pressed', 'true')
    await expect(page.locator('.queue > article')).toHaveCount(count)
  }
  await chip(page, '전체').click()
  expect(await page.evaluate(length)).toBe(before)
  await expectTab(page, 'qa')
  await page.reload()
  await expect(chip(page, '대기')).toHaveAttribute('aria-pressed', 'true')
  await page.goBack()
  await expectTab(page, 'org')
})

test('보고서와 반려 양식을 펴도 390·360·320px에서 넘치지 않고, 누르는 칸은 모두 44px 이상이다', async ({ page }) => {
  for (const width of [390, 360, 320]) {
    await page.setViewportSize({ width, height: 700 })
    await page.goto('about:blank')
    await page.goto('/#/qa')
    for (let i = 0; i < 6; i++) await page.getByRole('button', { name: /보고서 보기$/ }).first().click()
    await expect(page.getByRole('region', { name: /검수 보고서$/ })).toHaveCount(6)
    await button(page, `${SANGJU} 반려`).click()
    const found = await page.evaluate(() => {
      const shown = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)].filter((el) => el.checkVisibility())
      return {
        over: document.documentElement.scrollWidth - innerWidth,
        small: shown('main :is(button, input:not([type=checkbox]), label.check, a.live)').filter((el) => el.getBoundingClientRect().height < 44).map((el) => el.outerHTML.slice(0, 100)),
        cut: shown('main :is(button, .proof, .qa-report, .qa-log li)').filter((el) => el.scrollWidth > el.clientWidth + 1 || el.getBoundingClientRect().right > innerWidth).map((el) => el.outerHTML.slice(0, 100)),
        // 근거 줄은 체크박스 이름 아래에 겹치지 않게 놓인다.
        overlap: shown('.gates div > .proof').filter((el) => el.getBoundingClientRect().top < el.previousElementSibling!.getBoundingClientRect().bottom - 0.5).length,
      }
    })
    expect(found, String(width)).toEqual({ over: 0, small: [], cut: [], overlap: 0 })
    await page.goBack()
    await expect(page.getByLabel(/^반려 사유/)).toHaveCount(0)
  }
})

test('검수 카드는 제목 아래에 Tier와 입상 추정, 검수자를 적고, 보고서를 펴면 수상 가능성 검토가 약점과 다음 액션까지 보여 준다', async ({ page }) => {
  await page.goto('/#/overview')
  await go(page, 'qa')
  const before = await page.evaluate(length)
  const line = card(page, CELL).locator('.qa-title + .award-line')
  for (const text of ['Tier 1', '입상 추정 8~15%', '검수자: 검수실(피클) 실측', '자체 추정 · 공식 확률 아님']) await expect(line.getByText(text, { exact: true })).toBeVisible()
  await expect(card(page, '《윤초》 v2 1차')).toContainText('검수자: 검수실(피클) · 실측 전')
  await expect(page.locator('.queue .award-line')).toHaveCount(6)

  const review = page.getByRole('region', { name: `${CELL} 수상 가능성 검토` })
  await expect(review).toHaveCount(0)
  await button(page, `${CELL} 보고서 보기`).click()
  await expect(review.getByRole('heading', { name: '수상 가능성 검토' })).toBeVisible()
  await expect(review.locator('dt')).toHaveText(['Tier', '입상 추정', '모의·실측 점수', '수상 약점 / 감점 요인', '승산 올릴 다음 액션', '근거 등급'])
  await expect(review.locator('dd')).toHaveText(['Tier 1', '8~15%', '모의 84.5/100', '익명 팀명·소속 승인 미완', '팀명 확정 + 승인 후 최종 제출', '자체 추정 · 공식 확률 아님'])
  // 막대는 0~25% 눈금에서 8~15% 구간만 칠한다.
  const bar = await review.getByRole('img', { name: `${CELL} 입상 추정 확률` }).evaluate((el) => {
    const [track, fill] = [el.getBoundingClientRect(), el.firstElementChild!.getBoundingClientRect()]
    return [(fill.left - track.left) / track.width, (fill.right - track.left) / track.width].map((v) => v * 25)
  })
  expect(bar[0]).toBeCloseTo(8, 1)
  expect(bar[1]).toBeCloseTo(15, 1)
  expect(await page.evaluate(length)).toBe(before)
  await page.goBack()
  await expectTab(page, 'overview')
})

/** 화면, 파트, 그 파트를 눌렀을 때만 보이는 것 */
const PARTS: [Tab, string, string, string][] = [
  ['projects', '?division=dev', '앱/웹', '테스트·PR·배포 현황'],
  ['projects', '?division=dev', '게임/3D', '테스트·PR·배포 현황'],
  ['projects', '?division=dev', '테스트/PR/배포', '테스트·PR·배포 현황'],
  ['projects', '?division=dev', '유지보수팀', '배포 앱 헬스'],
  ['contests', '', '리서치·스캔', '출전 후보'],
  ['contests', '', '제안서·HWPX', '문서 폴리싱 현황'],
  ['contests', '', '모의심사', '자체 추정 입상 확률'],
  ['media', '', '콘티·대본', '콘티·대본'],
  ['media', '', 'Google Flow', 'Google Flow 크레딧'],
  ['media', '', '편집·믹싱', '대성 C v1'],
  ['career', '', 'SpeakFlow', 'SpeakFlow'],
  ['career', '', '포트폴리오·이직', '이직 공고 파이프라인'],
  ['career', '', '시험·자격', '시험·자격증'],
  ['schedule', '', '캘린더·교대', '근무 표시'],
  ['schedule', '', '마감 D-Day', '태그'],
  ['schedule', '', '자동 알림', '자동 예약'],
  ['schedule', '', '대외협력·예약팀', '장소 탐색 지시'],
  ['costs', '', 'Claude/API', '만료 경보'],
  ['costs', '', 'GH Actions', 'GitHub Actions'],
  ['costs', '', 'CF/Flow', 'Cloudflare Workers'],
]
for (const tab of ['projects', 'contests', 'media', 'career', 'schedule', 'costs'] as const)
  test(`#/${tab}의 파트를 누르면 실무 패널이 화면 안에 열리고, 넘치지 않으며, 히스토리는 그대로다`, async ({ page }) => {
    const parts = PARTS.filter(([t]) => t === tab)
    await fillPersonal(page)
    await page.goto(`/#/${tab}${parts[0][1]}`)
    const before = await page.evaluate(length)
    for (const [, , part, shown] of parts) {
      const cellOf = page.getByRole('list', { name: / 조직도$/ }).getByRole('button', { name: part, exact: true })
      await cellOf.click()
      await expect(cellOf).toHaveAttribute('aria-pressed', 'true')
      await expect(page.getByRole('heading', { name: `${part} 실무 패널` })).toBeInViewport({ ratio: 1 })
      if (shown !== '태그') await expect(page.getByRole('main').locator(`[aria-label="${shown}"]`).first()).toBeVisible()
      const found = await page.evaluate(() => ({
        over: document.documentElement.scrollWidth - innerWidth,
        small: [...document.querySelectorAll<HTMLElement>('main :is(button, input, textarea, select, summary, a.live)')].filter((el) => el.checkVisibility() && !el.closest('label.check') && el.getBoundingClientRect().height < 44).map((el) => el.outerHTML.slice(0, 100)),
      }))
      expect(found, part).toEqual({ over: 0, small: [] })
    }
    await button(page, '전체 보기').click()
    await expect(page.getByRole('button', { name: parts.at(-1)![2], exact: true })).toBeFocused()
    await expect(page.getByRole('heading', { name: / 실무 패널$/ })).toHaveCount(0)
    expect(await page.evaluate(length)).toBe(before)
  })

test('파트를 여러 번 바꿔도 뒤로가기 한 번이면 조직도로, 한 번 더면 사이트 밖으로 나간다', async ({ page }) => {
  await page.goto('about:blank')
  await page.goto('/#/org')
  await cell(page, '개발부').getByRole('link').click({ position: { x: 12, y: 12 } })
  await expectTab(page, 'projects', '?division=dev')
  for (const part of ['앱/웹', '게임/3D', '테스트/PR/배포', '유지보수팀']) await button(page, part).click()
  await page.goBack()
  await expectTab(page, 'org')
  await page.goBack()
  expect(page.url()).toBe('about:blank')
})

test('정보부의 파트는 피드를 한 번만 불러와 묶음을 거르고, 연결되지 않으면 공개 링크를 남긴다', async ({ page }) => {
  let calls = 0
  await page.route('**/api/osint', (route) => {
    calls++
    return route.fulfill({ json: { configured: false } })
  })
  await page.goto('/#/intel')
  const groups = page.getByRole('region', { name: /^공개 OSINT/ }).getByRole('heading', { level: 3 })
  await expect(groups).toHaveCount(4)
  expect(calls).toBe(0)
  for (const [part, titles] of [['사이버방어팀', ['보안·CVE']], ['재난정보팀', ['공개 우주·항공·기상']], ['OSINT팀', ['AI·빅테크·오픈소스', '공개 우주·항공·기상', '국제안보·외교 보도']]] as const) {
    await button(page, part).click()
    await expect(groups).toHaveText([...titles])
    await expect(page.getByText(/로컬 모드로 동작합니다\. 아래 공개 피드를 직접 여세요/)).toBeVisible()
    await expect(page.getByRole('list', { name: `${titles[0]} 공개 피드` }).getByRole('link').first()).toBeVisible()
  }
  expect(calls).toBe(1)
})

test('보안실의 파트는 그 구역을 화면 위로 올리고 초점을 둔다', async ({ page }) => {
  await page.goto('/#/security')
  for (const [part, title] of [['계정 점검', '계정 점검표'], ['헤더·시크릿', '전 앱 관리 대시보드'], ['Dependabot/CVE', 'Dependabot·CVE 현황'], ['로컬 포렌식', '로컬 포렌식·암호학 분석실'], ['KV 검문', 'KV 직결 현황'], ['원격·인프라', '관리자 콘솔 직행 허브']]) {
    await button(page, part).click()
    const target = page.getByRole('region', { name: title, exact: true })
    await expect(target).toBeFocused()
    await expect(target.getByRole('heading', { name: title })).toBeInViewport({ ratio: 1 })
    await expect(page.locator('.picked')).toHaveCount(1)
  }
})

test('로고와 설치용 아이콘이 모두 같은 사이트에서 열린다', async ({ page, request }) => {
  await page.goto('/#/overview')
  await expect(page.locator('header .logo')).toBeVisible()
  const icons = await page.locator('link[rel="icon"], link[rel="apple-touch-icon"]').evaluateAll((all) => all.map((el) => el.getAttribute('href')!))
  const manifest = await (await request.get(await page.locator('link[rel="manifest"]').getAttribute('href').then(String))).json()
  expect(manifest).toMatchObject({ short_name: '범용 비서실', display: 'standalone', start_url: '/' })
  for (const src of [...icons, ...manifest.icons.map((i: { src: string }) => i.src)]) {
    const response = await request.get(src)
    expect(response.headers()['content-type'], src).toMatch(/^image\//)
  }
  for (const { src, sizes } of manifest.icons.filter((i: { type: string }) => i.type === 'image/png')) {
    const width = await page.evaluate(async (url) => { const img = new Image(); img.src = url; await img.decode(); return `${img.naturalWidth}x${img.naturalHeight}` }, src)
    expect(width, src).toBe(sizes)
  }
})
