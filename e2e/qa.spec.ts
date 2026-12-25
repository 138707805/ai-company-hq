import { expect, type Page } from '@playwright/test'
import { expectLayer, expectTab, go, test, type Tab } from './fixtures'

test.beforeEach(({ page }) => page.clock.setFixedTime(new Date('2026-12-25T17:30:00+09:00')))

const CELL = 'Cell-Scientist v3 폴리싱'
const SANGJU = '상주 삼백야 v3 서식2·3'
const GATES = ['규정·금지어 0건', '수치·출처·테스트 통과', '화면·워터마크·양식 육안 확인', '제출/배포 전 CEO 선승인 확인']
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const card = (page: Page, name: string) => page.getByRole('article', { name, exact: true })
const cell = (page: Page, name: string) => page.getByRole('list', { name: '전사 조직도' }).locator('.node').filter({ has: page.getByRole('link', { name: `${name}, 화면 열기` }) })
const length = 'history.length'

test('반려하면 본부 화면과 조직도에 사유가 뜨고, 통과시키면 결재 대기로 바뀌며, 새로고침해도 남는다', async ({ page }) => {
  await page.goto('/')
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
  await expect(card(page, SANGJU)).toBeFocused()
  await expect(card(page, SANGJU)).toContainText('반려: 서식2 여백')

  await go(page, 'contests')
  await expect(page.getByRole('list', { name: '검수 결과' })).toContainText(`${SANGJU} 반려: 서식2 여백`)
  await go(page, 'overview')
  await go(page, 'org')
  await expect(cell(page, '공모전·전략본부')).toContainText('승인 대기 1')
  await expect(cell(page, '공모전·전략본부')).toContainText('반려: 서식2 여백')
  // 긴 사유는 칸 안에서 줄이고, 조직도는 그대로 한 화면에 남는다.
  const found = await page.evaluate(() => {
    const nodes = [...document.querySelectorAll('.tree .node')].map((el) => el.getBoundingClientRect())
    const nav = document.querySelector('nav')!.getBoundingClientRect()
    return { over: document.documentElement.scrollWidth - innerWidth, cells: nodes.length, last: Math.max(...nodes.map((r) => r.bottom)), right: Math.max(...nodes.map((r) => r.right)), floor: nav.top > innerHeight / 2 ? nav.top : innerHeight, width: innerWidth }
  })
  expect(found).toMatchObject({ over: 0, cells: 11 })
  expect(found.last).toBeLessThanOrEqual(found.floor)
  expect(found.right).toBeLessThanOrEqual(found.width)

  await cell(page, '검수팀').getByRole('link').click()
  await expectTab(page, 'qa')
  await button(page, `${SANGJU} 재검수`).click()
  const pass = button(page, `${SANGJU} 검수 통과`)
  for (const gate of GATES) {
    await expect(pass).toBeDisabled()
    await page.getByRole('checkbox', { name: `${SANGJU} ${gate}` }).check()
  }
  await pass.click()
  await expect(card(page, SANGJU)).toContainText('CEO 결재(승인 대기)')
  await expect(card(page, SANGJU)).toContainText('2026-12-25 17:30 KST')
  await page.reload()
  await expect(card(page, SANGJU)).toContainText('CEO 결재(승인 대기)')
  await page.goBack()
  await expectTab(page, 'org')
  await expect(cell(page, '검수팀')).toContainText('승인 대기 1')
  await expect(cell(page, '공모전·전략본부')).toContainText('승인 대기 2')
  await expect(cell(page, '공모전·전략본부')).not.toContainText('반려')
})

test('프로젝트 카드의 [검수 요청]은 큐에 한 번 더해지고, 통과하면 결재 대기 열로 간다', async ({ page }) => {
  await page.goto('/#/projects?division=dev')
  await button(page, 'IRONFRONT 검수 요청').click()
  const queued = page.getByRole('link', { name: 'IRONFRONT 검수 요청됨, 검수팀 열기' })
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
  await page.goto('/')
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

/** 화면, 파트, 그 파트를 눌렀을 때만 보이는 것 */
const PARTS: [Tab, string, string, string][] = [
  ['projects', '?division=dev', '앱/웹', '테스트·PR·배포 현황'],
  ['projects', '?division=dev', '게임/3D', '테스트·PR·배포 현황'],
  ['projects', '?division=dev', '테스트/PR/배포', '테스트·PR·배포 현황'],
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
  ['costs', '', 'Claude/API', '만료 경보'],
  ['costs', '', 'GH Actions', 'GitHub Actions'],
  ['costs', '', 'CF/Flow', 'Cloudflare Workers'],
]
for (const tab of ['projects', 'contests', 'media', 'career', 'schedule', 'costs'] as const)
  test(`#/${tab}의 파트를 누르면 실무 패널이 화면 안에 열리고, 넘치지 않으며, 히스토리는 그대로다`, async ({ page }) => {
    const parts = PARTS.filter(([t]) => t === tab)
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
  await cell(page, '개발본부').getByRole('link').click({ position: { x: 12, y: 12 } })
  await expectTab(page, 'projects', '?division=dev')
  for (const part of ['앱/웹', '게임/3D', '테스트/PR/배포']) await button(page, part).click()
  await page.goBack()
  await expectTab(page, 'org')
  await page.goBack()
  expect(page.url()).toBe('about:blank')
})

test('정보센터의 파트는 피드를 한 번만 불러와 묶음을 거르고, 연결되지 않으면 공개 링크를 남긴다', async ({ page }) => {
  let calls = 0
  await page.route('**/api/osint', (route) => {
    calls++
    return route.fulfill({ json: { configured: false } })
  })
  await page.goto('/#/intel')
  const groups = page.getByRole('region', { name: /^공개 OSINT/ }).getByRole('heading', { level: 3 })
  await expect(groups).toHaveCount(4)
  expect(calls).toBe(0)
  for (const [part, titles] of [['보안·CVE', ['보안·CVE']], ['국제안보·방산', ['국제안보·외교 보도']], ['AI·우주', ['AI·빅테크·오픈소스', '공개 우주·항공·기상']], ['공개 우주영상', ['공개 우주·항공·기상']]] as const) {
    await button(page, part).click()
    await expect(groups).toHaveText([...titles])
    await expect(page.getByText(/로컬 모드로 동작합니다\. 아래 공개 피드를 직접 여세요/)).toBeVisible()
    await expect(page.getByRole('list', { name: `${titles[0]} 공개 피드` }).getByRole('link').first()).toBeVisible()
  }
  expect(calls).toBe(1)
})

test('보안센터의 파트는 그 구역을 화면 위로 올리고 초점을 둔다', async ({ page }) => {
  await page.goto('/#/security')
  for (const [part, title] of [['헤더·시크릿', '전 앱 관리 대시보드'], ['Dependabot/CVE', 'Dependabot·CVE 현황'], ['로컬 포렌식', '로컬 포렌식·암호학 분석실'], ['KV 검문', 'KV 직결 현황']]) {
    await button(page, part).click()
    const target = page.getByRole('region', { name: title, exact: true })
    await expect(target).toBeFocused()
    await expect(target.getByRole('heading', { name: title })).toBeInViewport({ ratio: 1 })
    await expect(page.locator('.picked')).toHaveCount(1)
  }
})

test('로고와 설치용 아이콘이 모두 같은 사이트에서 열린다', async ({ page, request }) => {
  await page.goto('/')
  await expect(page.locator('header .logo')).toBeVisible()
  const icons = await page.locator('link[rel="icon"], link[rel="apple-touch-icon"]').evaluateAll((all) => all.map((el) => el.getAttribute('href')!))
  const manifest = await (await request.get(await page.locator('link[rel="manifest"]').getAttribute('href').then(String))).json()
  expect(manifest).toMatchObject({ short_name: 'CEO HQ', display: 'standalone', start_url: '/' })
  for (const src of [...icons, ...manifest.icons.map((i: { src: string }) => i.src)]) {
    const response = await request.get(src)
    expect(response.headers()['content-type'], src).toMatch(/^image\//)
  }
  for (const { src, sizes } of manifest.icons.filter((i: { type: string }) => i.type === 'image/png')) {
    const width = await page.evaluate(async (url) => { const img = new Image(); img.src = url; await img.decode(); return `${img.naturalWidth}x${img.naturalHeight}` }, src)
    expect(width, src).toBe(sizes)
  }
})
