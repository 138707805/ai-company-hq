import { expect } from '@playwright/test'
import { fillPersonal, test } from './fixtures'

test.beforeEach(async ({ page }) => {
  await fillPersonal(page)
  await page.clock.setFixedTime(new Date('2026-12-25T17:30:00+09:00'))
})

test('v2.23.0 조직도: 카드마다 산하 팀 알약 칩과 담당 AI 색 배지가 있고, 카드 밖으로 글이 새지 않는다', async ({ page }, info) => {
  await page.goto('/#/org')
  const tree = page.getByRole('list', { name: '전사 조직도' })
  const card = (name: string) => tree.locator('.node').filter({ has: page.getByRole('link', { name: `${name}, 화면 열기` }) })

  // 산하 팀 칩 (ORG.md 2026-12-27 기준)
  const teams: [string, string[]][] = [
    ['보안실', ['원격·인프라팀']],
    ['검수실', ['탈AI·자연스러움 검수팀']],
    ['법무실', ['0원 법률 허브']],
    ['개발부', ['유지보수팀']],
    ['공모전·전략부', ['산하 팀 없음 · 부 자체 수행']],
    ['영상·미디어부', ['산하 팀 없음 · 부 자체 수행']],
    ['커리어·학습부', ['해외 대학원팀']],
    ['정보부', ['OSINT팀', 'GEOINT·IMINT팀', '재난정보팀', '사이버방어팀']],
    ['일정관리부', ['캘린더 통합팀', '대외협력·예약팀', '건강관리팀']],
    ['비용관리부', ['산하 팀 없음 · 부 자체 수행']],
    ['실익관리부', ['마케팅팀 (예비 · 휴면)']],
  ]
  for (const [name, chips] of teams) await expect(card(name).locator('.team-chip'), name).toHaveText(chips)
  await expect(card('실익관리부')).toContainText('무료 증정·할인·쿠폰·청년/안양시/지원 혜택 자동 추적')

  // 담당 AI 배지: 종류별 클래스가 다르다
  const badgeOf = (name: string) => card(name).locator('.ai-badge')
  await expect(badgeOf('검수실')).toHaveText(['GPT 닷츠· 연결됨', 'Workers AI· 도구', 'OpenRouter :free· 확인 전', '어사이드· 미연결', '클로드 듀엣· 연결됨'])
  await expect(badgeOf('검수실').nth(0)).toHaveClass(/connected/)
  await expect(badgeOf('검수실').nth(1)).toHaveClass(/tool/)
  await expect(badgeOf('검수실').nth(2)).toHaveClass(/independent/)
  await expect(badgeOf('검수실').nth(3)).toHaveClass(/unconnected/)
  await expect(badgeOf('영상·미디어부')).toHaveText(['클로드 코드· 도구', '내장 AI· 도구', 'Google Flow· 수동', 'Groq· 확인 전'])
  await expect(badgeOf('영상·미디어부').nth(2)).toHaveClass(/manual/)
  await expect(badgeOf('영상·미디어부').nth(3)).toHaveClass(/independent/)
  await expect(badgeOf('커리어·학습부')).toHaveText(['Claude Code· 도구', '피클· 연결됨', 'Gamma· 확인 전'])
  await expect(badgeOf('정보부')).toHaveText(['Claude· 도구', 'Workers AI· 도구', 'Gemini· 확인 전', 'Groq· 확인 전', '클로드 듀엣· 연결됨'])
  await expect(tree.locator('.ai-badge')).toHaveCount(30)

  // 배지 색 안내
  const legend = page.getByRole('list', { name: '담당 AI 배지 안내' })
  for (const text of ['연결됨', '독립 연동', '도구', '수동', '미연결']) await expect(legend).toContainText(text)
  await expect(legend.locator('li')).toHaveCount(5)

  // 카드 안의 글이 카드 밖으로 넘치지 않고, 카드끼리 겹치지 않는다
  const found = await page.evaluate(() => {
    const nodes = [...document.querySelectorAll<HTMLElement>('.tree .node')]
    const rect = (el: Element) => el.getBoundingClientRect()
    const clipped = nodes.filter((n) => n.scrollWidth > n.clientWidth + 1).map((n) => n.querySelector('b')?.textContent)
    const spill = nodes.flatMap((n) => {
      const r = rect(n)
      return [...n.querySelectorAll('*')].filter((c) => !c.classList.contains('cover') && rect(c).width > 0 && (rect(c).left < r.left - 0.5 || rect(c).right > r.right + 0.5)).map((c) => (c.textContent || '').slice(0, 20))
    })
    const boxes = nodes.map(rect)
    const overlaps = boxes.flatMap((a, i) => boxes.slice(i + 1).filter((b) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1))
    return { clipped, spill, overlaps: overlaps.length, over: document.documentElement.scrollWidth - innerWidth }
  })
  expect(found, info.project.name).toEqual({ clipped: [], spill: [], overlaps: 0, over: 0 })
})

test('v2.23.0 조직도: 카드 높이는 내용에 맞게 늘고, 아래 부는 스크롤해서 끝까지 볼 수 있다', async ({ page }) => {
  await page.goto('/#/org')
  const tree = page.getByRole('list', { name: '전사 조직도' })
  const last = tree.locator('.node').last()
  await expect(last).toContainText('실익관리부')
  await last.scrollIntoViewIfNeeded()
  await expect(last).toBeInViewport({ ratio: 1 })
  // 정보부(팀 4개) 카드는 팀이 없는 비용관리부보다 내용이 많다
  const heights = await tree.locator('.branches .node').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().height)))
  expect(new Set(heights).size).toBe(1) // 1fr 행이라 여덟 부 높이는 같다
  expect(heights[0]).toBeGreaterThan(90)
})

test.describe('v2.23.0 부 상세 화면 머리말', () => {
  test('커리어·학습부: 산하 팀 해외 대학원팀 설명과 담당 AI(Claude Code · 피클)를 머리말에 보여 주고, 패널에서 과정 셋과 공식 링크를 연다', async ({ page }) => {
    await page.goto('/#/career')
    const head = page.getByRole('heading', { level: 2, name: '커리어·학습부' }).locator('..')
    const staff = head.getByRole('group', { name: '산하 팀과 담당 AI' })
    await expect(staff).toBeVisible()
    for (const text of ['해외 대학원팀', 'UT Austin MSAI', '조지아텍 OMSCS', 'UIUC Online MCS', '일정관리부', 'Claude Code', '피클', '연결됨', 'Gamma']) await expect(staff).toContainText(text)
    await expect(page.getByText('학습 도구와 교육 콘텐츠를 키우고, 해외 석사과정(온라인·병행 가능) 지원 시기·마감을 추적합니다')).toBeVisible()
    await page.getByRole('button', { name: '해외 대학원팀', exact: true }).click()
    const panel = page.getByRole('region', { name: '해외 대학원팀 실무 패널' })
    await expect(panel).toContainText('해외 석사과정 전용')
    for (const p of ['UT Austin MSAI', '조지아텍 OMSCS', 'UIUC Online MCS']) {
      const link = panel.getByRole('link', { name: `${p} 공식 페이지(새 탭)` })
      await expect(link).toHaveAttribute('href', /^https:\/\//)
      await expect(link).toHaveAttribute('rel', 'noopener noreferrer')
    }
    await expect(panel.getByRole('button', { name: '해외 대학원팀 지시' })).toBeVisible()
  })

  test('정보부: 산하 4팀 설명과 담당 AI 5종(Claude · Workers AI · Gemini · Groq · 클로드 듀엣)을 머리말에 보여 준다', async ({ page }) => {
    await page.goto('/#/intel')
    const staff = page.getByRole('heading', { level: 2, name: '정보부' }).locator('..').getByRole('group', { name: '산하 팀과 담당 AI' })
    await expect(staff.locator('.unit-team-list > li')).toHaveCount(4)
    for (const text of ['OSINT팀', 'GEOINT·IMINT팀', '재난정보팀', '사이버방어팀', 'Claude', 'Workers AI', 'Gemini', 'Groq']) await expect(staff).toContainText(text)
    await expect(staff.locator('.unit-ai-list .ai-badge')).toHaveText(['Claude· 도구', 'Workers AI· 도구', 'Gemini· 확인 전', 'Groq· 확인 전', '클로드 듀엣· 연결됨'])
  })

  test('실익관리부: 마케팅팀 (예비 · 휴면) 설명과 무료 증정·할인·쿠폰·청년/안양시/지원 혜택 자동 추적을 머리말에 적는다', async ({ page }) => {
    await page.goto('/#/benefits')
    const staff = page.getByRole('heading', { level: 2, name: '실익관리부' }).locator('..').getByRole('group', { name: '산하 팀과 담당 AI' })
    await expect(staff).toContainText('마케팅팀 (예비 · 휴면)')
    await expect(staff).toContainText('무료 증정·할인·쿠폰·청년/안양시/지원 혜택 자동 추적')
    await expect(staff.locator('.unit-ai-list .ai-badge')).toHaveText(['피클· 연결됨', 'Workers AI· 도구'])
    await expect(page.getByText('무료 증정·할인·쿠폰·적립/포인트·멤버십과 만료 임박 무료 혜택·청년/안양시/지원 혜택·공모전 상금 기대값을 자동 추적해 챙깁니다')).toBeVisible()
  })
})
