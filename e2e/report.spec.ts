import { expect, type Page } from '@playwright/test'
import { expectTab, fillPersonal, go, openBoardDetails, test, type Tab } from './fixtures'

test.beforeEach(({ page }) => page.clock.setFixedTime(new Date('2026-12-25T17:10:00+09:00')))

/** 조직도에 놓인 순서의 칸: 이름, 화면, 그 화면의 요약 보고를 올리는 책임자, 그 아래 실무 파트 */
const NODES: [name: string, tab: Tab, query: string, leader: string, parts: string[]][] = [
  ['총괄 비서실', 'overview', '', '총괄 비서실장', []],
  ['보안실', 'security', '', '보안실장 (직속)', ['계정 점검', '헤더·시크릿', 'Dependabot/CVE', '로컬 포렌식', 'KV 검문', '원격·인프라']],
  ['검수실', 'qa', '', '검수실장 (직속)', ['규정·금지어', '수치·출처·테스트', '화면·워터마크·양식', '탈AI·자연스러움', 'CEO 선승인']],
  ['법무실', 'legal', '', '법무실장 (직속)', ['복무·겸직', 'AI 약관·저작권·초상권', '개인정보·라이선스', '분쟁·고소·고발 초안']],
  ['개발부', 'projects', '?division=dev', '개발부장 (Claude Code)', ['앱/웹', '게임/3D', '테스트/PR/배포', '유지보수팀']],
  ['공모전·전략부', 'contests', '', '공모전·전략부장', ['리서치·스캔', '제안서·HWPX', '모의심사']],
  ['영상·미디어부', 'media', '', '영상·미디어부장', ['콘티·대본', 'Google Flow', '편집·믹싱']],
  ['커리어·학습부', 'career', '', '커리어·학습부장', ['SpeakFlow', '포트폴리오·이직', '시험·자격', '해외 대학원팀']],
  ['정보부', 'intel', '', '정보부장', ['OSINT팀', 'GEOINT·IMINT팀', '재난정보팀', '사이버방어팀']],
  ['일정관리부', 'schedule', '', '일정관리부장', ['캘린더·교대', '마감 D-Day', '자동 알림', '대외협력·예약팀', '건강관리팀']],
  ['비용관리부', 'costs', '', '비용관리부장', ['Claude/API', 'GH Actions', 'CF/Flow']],
  ['실익관리부', 'benefits', '', '실익관리부장', ['할인·쿠폰·적립', '멤버십 혜택', '만료 임박 무료 혜택', '지원금·학비감면', '공모전 상금 비교', '마케팅팀 (예비)']],
]
const node = (page: Page, name: string) => page.getByRole('list', { name: '전사 조직도' }).getByRole('link', { name: new RegExp(`^${name},`) })
const report = (page: Page) => page.getByRole('region', { name: /요약 보고$/ })
const acting = (page: Page) => page.getByRole('switch', { name: /권한대행 모드/ })

test('상황판에서 한 번 눌러 조직도를 크게 열고 뒤로가기로 돌아온다', async ({ page }) => {
  await page.goto('/#/overview')
  await openBoardDetails(page)
  await page.getByRole('region', { name: '조직도' }).getByRole('link', { name: '조직도 크게 보기' }).click()
  await expectTab(page, 'org')
  await expect(page.locator('.units, .work')).toHaveCount(0)
  await page.goBack()
  await expectTab(page, 'overview')
})

test('조직도의 칸은 저마다의 화면으로 가고, 요약 보고와 안쪽 조직도를 차례로 보여 준 뒤 뒤로가기로 돌아온다', async ({ page }, info) => {
  await page.goto('/#/overview')
  await go(page, 'org')
  for (const [name, tab, query, leader, parts] of NODES) {
    await node(page, name).click({ position: { x: 12, y: 12 } })
    await expectTab(page, tab, query)
    if (tab === 'overview') {
      // 2.22.0 초슬림 상황판에는 요약 보고 카드 대신 숫자 칩 3개·최근 보고·상세 현황이 있다.
      await expect(page.getByRole('group', { name: '상황판 숫자 칩' }).getByRole('link')).toHaveCount(3)
      await expect(page.getByRole('region', { name: '최근 보고' })).toBeVisible()
      await expect(report(page)).toHaveCount(0)
      await go(page, 'org')
      await expectTab(page, 'org')
      continue
    }
    await expect(report(page).getByRole('heading')).toHaveText(`${leader} 요약 보고`)
    await expect(report(page).locator('dt')).toHaveText(['핵심 현황', '리스크·대기', 'CEO 결재 요청'])
    await expect(report(page)).toContainText('기준 시각 2026-12-25 17:10 KST · 현황과 실측 자료에서 자동 계산')
    if (parts.length) {
      const nodes = page.getByRole('list', { name: `${name} 조직도` }).locator('.node')
      await expect(nodes).toHaveText([leader, ...parts])
      for (const part of await nodes.all()) await expect(part).toBeVisible()
    }
    const found = await page.evaluate(() => {
      const card = document.querySelector('.report')!
      const rect = (el: Element) => el.getBoundingClientRect()
      const tree = card.nextElementSibling!
      const above = card.previousElementSibling // 개요에만 비서실 보고가 제목과 요약 보고 사이에 있다.
      const [head, ...rest] = [...tree.querySelectorAll('.node')].map(rect)
      return {
        first: (above?.matches('.day') ? above.previousElementSibling : above) === document.querySelector('main > .head') && !document.querySelector('main > .report ~ .report'),
        long: [...card.querySelectorAll('dd')].filter((dd) => rect(dd).height > parseFloat(getComputedStyle(dd).lineHeight) * 3.1).map((dd) => dd.textContent),
        over: document.documentElement.scrollWidth - innerWidth,
        tree: tree.matches('.tree') && rect(tree).top >= rect(card).bottom && rest.every((r) => r.top > head.bottom),
        columns: new Set(rest.map((r) => Math.round(r.left))).size,
        small: [head, ...rest].filter((r) => r && r.height < 44).length,
      }
    })
    const wide = info.project.name === 'desktop'
    expect(found, name).toEqual({ first: true, long: [], over: 0, tree: parts.length > 0, columns: wide ? parts.length : Math.min(parts.length, 2), small: 0 })
    await page.goBack()
    await expectTab(page, 'org')
  }
})

test('조직도의 칸은 Tab으로 닿아 Enter로 열린다', async ({ page }) => {
  await page.goto('/#/org')
  await page.locator('main').focus()
  await page.keyboard.press('Tab')
  await expect(page.getByRole('link', { name: '조직진단 보기' })).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(page.getByRole('link', { name: /^총괄 비서실,/ })).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(acting(page)).toBeFocused()
  await page.keyboard.press('Tab')
  await page.keyboard.press('Enter')
  await expectTab(page, 'security')
})

test('조직도의 권한대행 스위치는 칸의 링크에 가리지 않고, 새로고침해도 남아 개요와 같다', async ({ page }) => {
  await page.goto('/#/org')
  await acting(page).click()
  await expectTab(page, 'org')
  await expect(page.locator('.notice')).toContainText('권한대행 모드를 켰습니다')
  await page.reload()
  await expect(acting(page)).toHaveAttribute('aria-checked', 'true')
  await page.goto('/#/overview')
  await openBoardDetails(page)
  await expect(acting(page)).toHaveAttribute('aria-checked', 'true')
})

test('결재와 완료 체크, 운영 모드가 요약 보고에 바로 이어진다', async ({ page }) => {
  await fillPersonal(page)
  await page.goto('/#/projects?division=dev')
  await expect(report(page).locator('dd').last()).toHaveText('없음')
  await page.getByRole('button', { name: 'IRONFRONT 보류' }).click()
  await expect(report(page).locator('dd').last()).toHaveText('IRONFRONT 승인·보류 결재')

  await page.goto('/#/schedule')
  await expect(report(page)).toContainText('남은 일정 8건 · 다음 D-1 견본 방문(2026.12.26 15:00)')
  await page.getByRole('checkbox', { name: '견본 방문 완료 체크' }).check()
  await expect(report(page)).toContainText('남은 일정 7건 · 다음 D-6 견본 서류 마감')

  await page.goto('/#/contests')
  await page.getByRole('checkbox', { name: 'Cell-Scientist 사전제안서 완료' }).click() // 누르면 완료 목록으로 옮겨져 check()는 확인하지 못한다.
  await expect(report(page)).toContainText('진행 공모전 2건, 가장 가까운 마감 상주시 D-21')

  await page.goto('/#/overview')
  await expect(page.getByRole('link', { name: /^결재 대기 4건, 검수실 열기$/ })).toBeVisible() // 검수·승인 대기 3 + IRONFRONT
  await openBoardDetails(page)
  await page.getByRole('radio', { name: /듀엣 단독 비상 모드/ }).check()
  await expect(page.locator('details.board-more > summary')).toContainText('듀엣 비상')
})

test('조직도 탭이 늘어도 태블릿 너비에서 헤더가 넘치지 않는다', async ({ page }) => {
  for (const width of [768, 820, 999, 1000, 1024, 1200]) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/#/org')
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), String(width)).toBe(0)
  }
})
