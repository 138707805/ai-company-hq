import { expect } from '@playwright/test'
import { TITLES, go, test, type Tab } from './fixtures'

test.beforeEach(({ page }) => page.clock.setFixedTime(new Date('2026-12-25T17:30:00+09:00')))

/** 전사 조직도의 칸과 거기 적힌 글 */
const NODES = [
  ['CEO (범용)'], ['총괄 비서실'], ['보안센터', '직속', '조치 완료 4'], ['검수팀', '직속', '검수 큐 6건'], ['법무팀', '직속', '점검 0/19'], ['개발본부', '활성 2'], ['공모전·전략본부', '공모전 4건', '승인 대기 2'], ['영상·미디어제작본부', '완료 자산 2편', '승인 대기 2'],
  ['커리어·학습본부', '학습 앱 2·공고 5'], ['정보센터', 'OSINT 4묶음'], ['일정관리본부', '다음 일정 D-1'], ['토큰·API 비용관리본부', '$171.78·−725분'],
]
for (const tab of ['overview', 'org'] as const)
  test(`#/${tab}의 전사 조직도는 한 화면에 다 들어오고, 넓으면 일곱 본부가 한 줄, 모바일이면 두 줄로 놓인다`, async ({ page }, info) => {
    await page.goto(`/#/${tab}`)
    const nodes = page.getByRole('list', { name: '전사 조직도' }).locator('.node')
    await expect(nodes).toHaveCount(NODES.length)
    for (const [i, texts] of NODES.entries()) for (const text of texts) await expect(nodes.nth(i)).toContainText(text)
    if (tab === 'overview') await page.getByRole('heading', { name: '조직도' }).evaluate((el) => el.scrollIntoView())
    else expect(await page.evaluate('scrollY')).toBe(0)

    const wide = info.project.name === 'desktop'
    const { boxes, top, bottom, left, over } = await page.evaluate(() => {
      const rect = (el: Element) => el.getBoundingClientRect()
      const [header, nav] = [rect(document.querySelector('header')!), rect(document.querySelector('nav')!)]
      const sidebar = header.height === innerHeight // 넓은 화면의 헤더는 왼쪽 사이드바다. 모바일은 헤더와 하단 탭바 사이만 보인다.
      return {
        boxes: [...document.querySelectorAll('.tree .node')].map((el) => rect(el).toJSON() as DOMRect),
        top: sidebar ? 0 : header.bottom,
        bottom: sidebar ? innerHeight : nav.top,
        left: sidebar ? header.right : 0,
        over: document.documentElement.scrollWidth - innerWidth,
      }
    })
    expect(over).toBe(0)
    expect(left > 0).toBe(wide)
    expect(bottom).toBeLessThanOrEqual(wide ? 720 : 844 - 56)
    for (const [i, box] of boxes.entries()) {
      expect(box.top, NODES[i][0]).toBeGreaterThanOrEqual(top)
      expect(box.bottom, NODES[i][0]).toBeLessThanOrEqual(bottom)
      expect(box.left, NODES[i][0]).toBeGreaterThan(left)
      expect(box.height, NODES[i][0]).toBeGreaterThanOrEqual(44)
    }
    const [ceo, secretariat, security, qa, legal, ...divisions] = boxes
    const middle = (box: DOMRect) => box.left + box.width / 2
    expect(Math.abs(middle(ceo) - middle(secretariat))).toBeLessThan(1)
    expect(secretariat.top).toBeGreaterThan(ceo.bottom)
    // 직속 세 칸은 나란히 놓인다. 넓으면 비서실 옆이고, 좁으면 비서실과 본부 사이의 한 줄이다.
    expect(qa.left).toBeGreaterThan(security.right)
    expect(legal.left).toBeGreaterThan(qa.right)
    for (const box of [qa, legal]) expect(Math.abs(security.top - box.top)).toBeLessThan(1)
    if (wide) {
      expect(security.left).toBeGreaterThan(secretariat.right)
      expect(Math.abs(security.top - secretariat.top)).toBeLessThan(1)
    } else {
      expect(Math.abs(middle(qa) - middle(secretariat))).toBeLessThan(1)
      expect(security.top).toBeGreaterThan(secretariat.bottom)
      expect(Math.min(...divisions.map((box) => box.top))).toBeGreaterThan(security.bottom)
    }
    expect(new Set(divisions.map((box) => Math.round(box.left))).size).toBe(wide ? 7 : 2)
    for (const box of divisions) expect(box.top).toBeGreaterThan(secretariat.bottom)
    await expect(page.locator('.tree .waiting')).toHaveCount(2)
  })

test('어느 화면도 가로로 넘치지 않고, 버튼과 입력은 44px 이상이다', async ({ page }) => {
  await page.goto('/')
  for (const tab of Object.keys(TITLES) as Tab[]) {
    await go(page, tab)
    if (tab === 'contests') await page.getByRole('button', { name: 'GenRank 동네 호명부 수정' }).click()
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
