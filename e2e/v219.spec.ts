import { expect, type Page } from '@playwright/test'
import { go, test } from './fixtures'

test.beforeEach(({ page }) => page.clock.setFixedTime(new Date('2026-12-27T16:30:00+09:00')))

const WIDTHS = { desktop: [768, 1024, 1440], android: [320, 360, 390] }
const over = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)

const CELL = 'Cell-Scientist v3 폴리싱'
const DAESUNG = '대성 AI 광고 4편 (D v2 · C v1 · A v4 · B v3)'

test('검수실은 5대 게이트를 보여 주고, 영상·음성 항목에만 청취 확인 필요 배지를 붙이며, 산하 탈AI·자연스러움 검수팀을 적는다', async ({ page }, info) => {
  await page.goto('/#/overview')
  await go(page, 'qa')
  const cell = page.getByRole('article', { name: CELL })
  await expect(cell).toContainText('검수 게이트 3/5')
  await expect(cell).not.toContainText('청취 확인 필요')
  await expect(cell.getByRole('checkbox', { name: `${CELL} 탈AI·자연스러움 기준 통과(제10조)` })).toBeVisible()
  await expect(page.getByRole('article', { name: DAESUNG })).toContainText('청취 확인 필요')
  await expect(page.getByRole('article', { name: '《윤초》 v2 1차' })).toContainText('청취 확인 필요')
  await expect(page.getByRole('heading', { level: 2, name: '검수실' }).locator('..')).toContainText('산하 탈AI·자연스러움 검수팀')
  for (const width of WIDTHS[info.project.name as keyof typeof WIDTHS]) {
    await page.setViewportSize({ width, height: 800 })
    expect(await over(page), String(width)).toBeLessThanOrEqual(0)
  }
})

test('헌법·SOP의 제10조는 음성·영상·디자인·독립 반려 게이트를 금지·필수로 보여 주고, 조직도·업무 분배표에 산하 팀과 부별 전담 AI 배치 현황이 있다', async ({ page }, info) => {
  await page.goto('/#/overview')
  await go(page, 'charter')
  const law = page.getByRole('listitem', { name: '제10조 탈AI(자연스러운 완성도) 의무 기준' })
  for (const text of ['검수실 산하 탈AI·자연스러움 검수팀 강제 게이트', '① 음성(TTS·내레이션) 기준', '한 호흡 15~22자', '청취 확인 필요', '② 영상·편집·모션 기준', '오프닝 훅 3초', '③ 디자인·타이포그래피 기준', '④ 독립 반려 게이트', 'AI 티 지적 항목이 1개라도 남으면 반려·재작업합니다.']) await expect(law).toContainText(text)
  const staff = page.getByRole('region', { name: '부별 전담 AI 배치 현황' })
  await expect(staff).toContainText('검수실 (탈AI·자연스러움 검수팀 포함)')
  await expect(staff).toContainText('GPT 닷츠 · 어사이드 · 뮤즈')
  await expect(staff).toContainText('준비됨(미연결)')
  await expect(staff).toContainText('Cloudflare Workers AI')
  await expect(page.getByRole('table', { name: '전 부서 업무 분배표' })).toContainText('검수실 (탈AI·자연스러움 검수팀)')
  await expect(page.getByRole('table', { name: '전 부서 업무 분배표' })).toContainText('Google·NAVER·TimeTree(Wonderful 3) 3중 캘린더 통합')
  await go(page, 'org')
  const tree = page.getByRole('list', { name: '전사 조직도' })
  await expect(tree.getByRole('link', { name: '검수실, 화면 열기' }).locator('..')).toContainText('예하 탈AI·자연스러움 검수팀')
  await expect(tree.getByRole('link', { name: '일정관리부, 화면 열기' }).locator('..')).toContainText('예하 캘린더 통합팀')
  await go(page, 'schedule')
  const head = page.getByRole('heading', { level: 2, name: '일정관리부' }).locator('..')
  await expect(head).toContainText('산하 캘린더 통합팀')
  await expect(head).toContainText('Google · NAVER · TimeTree(Wonderful 3) 3중 통합')
  for (const width of WIDTHS[info.project.name as keyof typeof WIDTHS]) {
    await page.setViewportSize({ width, height: 800 })
    expect(await over(page), String(width)).toBeLessThanOrEqual(0)
  }
})
