import { expect } from '@playwright/test'
import { fillPersonal, TITLES, go, openBoardDetails, test, type Tab } from './fixtures'

test.beforeEach(async ({ page }) => {
  await fillPersonal(page)
  await page.clock.setFixedTime(new Date('2026-12-25T17:30:00+09:00'))
})

/** 전사 조직도의 칸과 거기 적힌 글 — 이름·수치와 산하 팀 칩, 담당 AI 배지 */
const NODES = [
  ['CEO (범용)'], ['총괄 비서실'],
  ['보안실', '직속', '조치 완료 6', '원격·인프라팀', '브라우저 로컬 분석', '클로드 듀엣'],
  ['검수실', '직속', '검수 큐 6건', '탈AI·자연스러움 검수팀', 'GPT 닷츠', 'Workers AI', 'OpenRouter :free', '어사이드'],
  ['법무실', '직속', '점검 0/19', '0원 법률 허브', '브라우저 로컬 분석', '클로드 듀엣'],
  ['개발부', '활성 2', '유지보수팀', 'Claude Code'],
  ['공모전·전략부', '공모전 3건', '승인 대기 2', '산하 팀 없음 · 부 자체 수행', 'Claude Code', 'Gamma'],
  ['영상·미디어부', '완료 자산 4편', '승인 대기 4', '산하 팀 없음 · 부 자체 수행', '클로드 코드', '내장 AI', 'Google Flow', 'Groq'],
  ['커리어·학습부', '학습 앱 2·공고 3', '해외 대학원팀', 'Claude Code', '피클', 'Gamma'],
  ['정보부', 'OSINT 4묶음', 'OSINT팀', 'GEOINT·IMINT팀', '재난정보팀', '사이버방어팀', 'Claude', 'Workers AI', 'Gemini', 'Groq'],
  ['일정관리부', '다음 일정 D-1', '캘린더 통합팀', '대외협력·예약팀', '건강관리팀', '피클'],
  ['비용관리부', '$171.78 · −725분', '산하 팀 없음 · 부 자체 수행', 'Workers AI'],
  ['실익관리부', '만료 혜택 2·지원금 2', '마케팅팀 (예비 · 휴면)', '무료 증정·할인·쿠폰·청년/안양시/지원 혜택 자동 추적', '피클', 'Workers AI'],
]
for (const tab of ['overview', 'org'] as const)
  test(`#/${tab}의 전사 조직도는 카드마다 산하 팀 칩과 담당 AI 배지를 적고, 넓으면 여덟 부가 4열 2행, 모바일이면 2열 4행으로 놓인다 (카드 높이는 자연스럽게, 가로 넘침 0)`, async ({ page }, info) => {
    await page.goto(`/#/${tab}`)
    if (tab === 'overview') await openBoardDetails(page)
    const nodes = page.getByRole('list', { name: '전사 조직도' }).locator('.node')
    await expect(nodes).toHaveCount(NODES.length)
    for (const [i, texts] of NODES.entries()) for (const text of texts) await expect(nodes.nth(i)).toContainText(text)
    await expect(page.locator('.tree .team-chip')).toHaveCount(13 + 3) // 산하 팀 13개와 ‘산하 팀 없음’ 3개
    await expect(page.locator('.tree .ai-badge')).toHaveCount(26)
    if (tab === 'overview') await page.getByRole('heading', { name: '조직도' }).evaluate((el) => el.scrollIntoView())
    else expect(await page.evaluate('scrollY')).toBe(0)

    const wide = info.project.name === 'desktop'
    const { boxes, spill, top, left, over, height, vw } = await page.evaluate(() => {
      const rect = (el: Element) => el.getBoundingClientRect()
      const header = rect(document.querySelector('header')!)
      const sidebar = header.height === innerHeight // 넓은 화면의 헤더는 왼쪽 사이드바다. 모바일은 헤더와 하단 탭바 사이만 보인다.
      const nodes = [...document.querySelectorAll('.tree .node')]
      return {
        boxes: nodes.map((el) => rect(el).toJSON() as DOMRect),
        // 카드 안의 글자·칩·배지가 카드 밖으로 새지 않는다 (잘림·겹침 0).
        spill: nodes.flatMap((el) => {
          const r = rect(el)
          return [...el.querySelectorAll('*')].filter((c) => !c.classList.contains('cover') && rect(c).width > 0 && (rect(c).left < r.left - 0.5 || rect(c).right > r.right + 0.5)).map((c) => (c.textContent || '').slice(0, 24))
        }),
        top: sidebar ? 0 : header.bottom,
        left: sidebar ? header.right : 0,
        over: document.documentElement.scrollWidth - innerWidth,
        height: document.documentElement.scrollHeight,
        vw: innerWidth,
      }
    })
    expect(over).toBe(0)
    expect(spill).toEqual([])
    expect(left > 0).toBe(wide)
    // 카드 높이는 자연스럽게 늘고, 화면보다 길면 페이지가 세로로 스크롤된다.
    expect(height).toBeGreaterThanOrEqual(wide ? 720 : 844)
    for (const [i, box] of boxes.entries()) {
      expect(box.top, NODES[i][0]).toBeGreaterThanOrEqual(top)
      expect(box.left, NODES[i][0]).toBeGreaterThan(left)
      expect(box.bottom, NODES[i][0]).toBeLessThanOrEqual(height)
      expect(box.right, NODES[i][0]).toBeLessThanOrEqual(vw)
      expect(box.height, NODES[i][0]).toBeGreaterThanOrEqual(44)
    }
    // 칸끼리 겹치지 않는다.
    const overlaps = boxes.flatMap((a, i) => boxes.slice(i + 1).filter((b) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1).map(() => NODES[i][0]))
    expect(overlaps).toEqual([])
    const [ceo, secretariat, security, qa, legal, ...divisions] = boxes
    const middle = (box: DOMRect) => box.left + box.width / 2
    expect(Math.abs(middle(ceo) - middle(secretariat))).toBeLessThan(1)
    expect(secretariat.top).toBeGreaterThan(ceo.bottom)
    // 직속 세 칸은 비서실과 부 사이의 한 줄이고, 비서실 바로 아래 가운데에 온다.
    expect(qa.left).toBeGreaterThan(security.right)
    expect(legal.left).toBeGreaterThan(qa.right)
    for (const box of [qa, legal]) expect(Math.abs(security.top - box.top)).toBeLessThan(1)
    expect(Math.abs(middle(qa) - middle(secretariat))).toBeLessThan(1)
    expect(security.top).toBeGreaterThan(secretariat.bottom)
    expect(Math.min(...divisions.map((box) => box.top))).toBeGreaterThan(security.bottom)
    expect(new Set(divisions.map((box) => Math.round(box.left))).size).toBe(wide ? 4 : 2)
    expect(new Set(divisions.map((box) => Math.round(box.top))).size).toBe(wide ? 2 : 4)
    await expect(page.locator('.tree .waiting')).toHaveCount(2)
  })

test('어느 화면도 가로로 넘치지 않고, 버튼과 입력은 44px 이상이다', async ({ page }) => {
  await page.goto('/#/overview')
  for (const tab of Object.keys(TITLES) as Tab[]) {
    await go(page, tab)
    if (tab === 'contests') await page.getByRole('button', { name: '상주시 대표축제 수정' }).click()
    for (const view of tab === 'projects' ? ['칸반', '리스트'] : [null]) {
      if (view) await page.getByRole('button', { name: view }).click()
      const found = await page.evaluate(() => ({
        over: document.documentElement.scrollWidth - innerWidth,
        small: [...document.querySelectorAll<HTMLElement>('header button, nav a, footer summary, main :is(button, input, textarea, select, summary, a.live, .work a, .app-links a, .links a)')]
          .filter((el) => el.checkVisibility() && !el.closest('label.check') && el.getBoundingClientRect().height < 44)
          .map((el) => el.outerHTML.slice(0, 100)),
      }))
      expect(found, `${tab} ${view}`).toEqual({ over: 0, small: [] })
    }
  }
})
