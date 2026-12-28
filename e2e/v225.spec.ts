import { expect } from '@playwright/test'
import { go, logIn, openBoardDetails, test } from './fixtures'

const at = '2026-12-27T15:10:00.000Z'
const DUTY = { acting: 'pickle', auto: true, transitions: [] }
const liveJson = { rev: 0, items: [], at, events: [], agents: [{ id: 'pickle', seen: at }], checks: [], ...DUTY }
const TOOLS: Record<string, string[]> = {
  보안실: ['Vault', 'GitHub Webhook', 'Chrome 원격 데스크톱', 'privacy.test.ts'],
  검수실: ['Playwright', 'vitest', '탈AI 5대 게이트', 'FFmpeg 오디오/프레임 확인'],
  법무실: ['국가법령정보센터 무료 API', '로톡 공개 검색 링크'],
  개발부: ['GitHub', 'Cloudflare Pages/Workers/KV/D1', 'Playwright', 'TypeScript'],
  '공모전·전략부': ['HWP/HWPX·PDF 생성기', 'Google Form', 'YouTube Studio', '투명 서명 PNG'],
  '영상·미디어부': ['FFmpeg', 'Python(Pillow·NumPy)', 'Google Flow(수동)', 'Google Drive'],
  '커리어·학습부': ['Cloudflare Pages', 'PDF 생성기', '공식 대학원 요강 링크', 'SpeakFlow'],
  정보부: ['RSS·공개 뉴스', '기상청·재난문자', '공개 OSINT', 'Apple Weather·AirKorea'],
  일정관리부: ['Google Calendar', 'NAVER Calendar', 'TimeTree (Wonderful 3)', 'Maps'],
  비용관리부: ['Cloudflare 한도 알림', 'GitHub Actions 사용량', '0원 모드 게이트'],
  실익관리부: ['무료·할인·청년/안양시 혜택 추적', '공모전 상금 기대값 표'],
}

test('v2.25.0 조직도: 11개 실·부 카드와 부 상세 머리말에 실제 사용 도구 태그가 있다 (ORG.md 기준)', async ({ page }, info) => {
  await page.goto('/#/org')
  const tree = page.getByRole('list', { name: '전사 조직도' })
  const card = (name: string) => tree.locator('.node').filter({ has: page.getByRole('link', { name: `${name}, 화면 열기` }) })
  await expect(tree.locator('.org-tools')).toHaveCount(11)
  for (const [name, tools] of Object.entries(TOOLS)) {
    const group = card(name).getByRole('group', { name: `${name} 실제 사용 도구` })
    await expect(group).toBeVisible()
    await expect(group.locator('.tool-tag')).toHaveText(tools)
  }
  // 카드 밖으로 글이 새지 않고 가로로 넘치지 않는다
  const cardOverflow = await page.evaluate(() =>
    [...document.querySelectorAll('.tree .org-tools .tool-tag')].filter((el) => {
      const box = el.getBoundingClientRect()
      const node = el.closest('.node')!.getBoundingClientRect()
      return box.left < node.left - 0.5 || box.right > node.right + 0.5 || el.scrollWidth > el.clientWidth + 1
    }).length,
  )
  expect(cardOverflow, info.project.name).toBe(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)

  await page.goto('/#/intel')
  const head = page.getByRole('heading', { level: 2, name: '정보부' }).locator('..')
  const staff = head.getByRole('group', { name: '산하 팀과 담당 AI' })
  await expect(staff).toContainText('실제 도구')
  await expect(staff.getByRole('list', { name: '정보부 실제 사용 도구' }).locator('.tool-tag')).toHaveText(TOOLS['정보부'])
})

test('v2.25.0 권한대행 설정: 총괄 AI 직접 선택과 자동 교대 ON이 채팅 없이 서버로 가고 헤더 배지까지 바꾼다', async ({ page }, info) => {
  let duty: { acting: string; auto: boolean; transitions: object[] } = { ...DUTY }
  const pins: unknown[] = []
  await page.route('**/api/live', (route) => route.fulfill({ json: { ...liveJson, ...duty } }))
  await page.route('**/api/agent/acting', (route) => {
    const { ai } = route.request().postDataJSON() as { ai: string | null }
    pins.push(ai)
    const to = ai ?? 'pickle'
    duty = { acting: to, auto: ai === null, transitions: [{ from: duty.acting, to, at, reason: ai ? 'manual_override' : 'failback' }] }
    return route.fulfill({ json: { ok: true, ...duty } })
  })
  await page.goto('/#/security')
  await logIn(page)
  await go(page, 'overview')
  await openBoardDetails(page)
  const region = page.getByRole('region', { name: '권한대행 설정' })
  const picker = region.getByRole('group', { name: '총괄 AI 직접 선택' })
  await expect(picker).toBeVisible()
  await expect(page.locator('.mode-now')).toHaveText(/대행 ON · 피클/)
  await expect(picker.getByRole('button', { name: '자동 교대 ON' })).toHaveAttribute('aria-pressed', 'true')
  for (const name of ['피클 (1순위)', '클로드 듀엣 (2순위)', '뮤즈 (3순위)', 'GPT 닷츠 (4순위)']) await expect(picker.getByRole('button', { name })).toHaveAttribute('aria-pressed', 'false')

  await picker.getByRole('button', { name: '뮤즈 (3순위)' }).click()
  await expect(page.locator('.mode-now')).toHaveText(/수동 · 뮤즈/)
  await expect(page.getByRole('dialog')).toHaveCount(0) // 확인창 없이 바로 고정
  await expect(picker.getByRole('button', { name: '뮤즈 (3순위)' })).toHaveAttribute('aria-pressed', 'true')
  await expect(picker.getByRole('button', { name: '자동 교대 ON' })).toHaveAttribute('aria-pressed', 'false')
  await expect(picker).toContainText('지금: 자동 교대 OFF — 뮤즈 (3순위) 수동 고정')
  await expect(picker).toContainText('자동 교대 OFF')
  expect(pins).toEqual(['muse'])

  await picker.getByRole('button', { name: '자동 교대 ON' }).click()
  await expect(page.locator('.mode-now')).toHaveText(/대행 ON · 피클/)
  await expect(picker.getByRole('button', { name: '자동 교대 ON' })).toHaveAttribute('aria-pressed', 'true')
  await expect(picker).toContainText('지금: 자동 교대 ON')
  expect(pins).toEqual(['muse', null])

  // 손가락 터치: 버튼 높이 44px 이상 · 가로 넘침 0 (320 · 390 · 1280)
  for (const width of info.project.name === 'desktop' ? [1280, 1024, 390] : [390, 320]) {
    await page.setViewportSize({ width, height: 800 })
    await openBoardDetails(page)
    const found = await picker.evaluate((el) => ({
      over: document.documentElement.scrollWidth - innerWidth,
      small: [...el.querySelectorAll('button')].filter((b) => b.getBoundingClientRect().height < 44).map((b) => b.textContent),
    }))
    expect(found, String(width)).toEqual({ over: 0, small: [] })
  }
})

test('v2.25.0 채팅 홈: 푸시 구독이 0대이면 "잠금화면 완료 알림 받기 · 켜기" 1줄을 띄우고 구독되면 숨긴다', async ({ page }) => {
  let count = 0
  await page.route('**/api/push/status', (route) => route.fulfill({ json: { configured: true, count } }))
  await page.goto('/#/security')
  await logIn(page)
  await go(page, 'chat')
  const nudge = page.getByRole('region', { name: '잠금화면 완료 알림 안내' })
  await expect(nudge).toBeVisible()
  await expect(nudge).toContainText('잠금화면 완료 알림 받기 ·')
  await expect(nudge.getByRole('button', { name: '켜기' })).toBeVisible()
  expect((await nudge.getByRole('button', { name: '켜기' }).boundingBox())!.height).toBeGreaterThanOrEqual(44)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)

  count = 1 // 폰에서 켜서 구독이 1대가 되면 자동으로 숨는다.
  await page.reload()
  await expect(page.getByRole('heading', { name: '비서실 채팅' })).toBeVisible()
  await expect(page.getByRole('region', { name: '잠금화면 완료 알림 안내' })).toHaveCount(0)
})
