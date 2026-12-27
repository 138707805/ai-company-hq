import { expect, type Page } from '@playwright/test'
import { go, logIn, test, openBoardDetails } from './fixtures'

const at = '2026-12-27T01:23:00.000Z'
const day = (page: Page) => page.getByRole('region', { name: '최근 보고' })
const WIDTHS = { desktop: [768, 1024, 1440], android: [320, 360, 390] }
const over = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)

/** 같은 사이트 안의 결과물 파일을 흉내 낸다. 바깥 요청은 일어나지 않는다. */
async function serveFiles(page: Page) {
  await page.route('**/api/files/**', (route) => {
    const url = route.request().url()
    const type = url.endsWith('.mp4') ? 'video/mp4' : url.endsWith('.png') ? 'image/png' : 'text/html'
    return route.fulfill({ status: 200, contentType: type, body: type === 'text/html' ? '<p>document</p>' : '' })
  })
}

const artifacts = [
  { title: '북한 미사일 브리프', kind: 'video', url: '/api/files/nk.mp4', mime: 'video/mp4', sizeBytes: 7846345 },
  { title: '발사 궤적 지도', kind: 'image', url: '/api/files/map.png' },
  { title: '종합 보고서', kind: 'pdf', url: '/api/files/report.pdf' },
]

test('상황판 최근 보고에서 항목을 누르면 상세 창이 열리고, 결과물을 앱 안에서 미리 보고 새 창 열기로도 갈 수 있다', async ({ page }, info) => {
  await serveFiles(page)
  const long = '북한 미사일 최신 현황을 정리한 영상 브리프를 만들어 주세요. '.repeat(12).trim()
  const longMemo = '아주 긴 메모가 와도 두 줄에서 잘라 보여 줍니다. '.repeat(6).trim()
  const job = { id: '1', action: 'instruct', at, text: long, status: 'done', note: `[총괄 비서실 · 협업: 정보부 × 영상·미디어부] ${longMemo}`, division: 'media', artifacts }
  await page.route('**/api/commands?*', (route) => route.fulfill({ json: { configured: true, commands: [job] } }))
  await page.goto('/#/security')
  await logIn(page)
  await go(page, 'overview')

  const card = day(page)
  const row = card.locator('li.day-job')
  await expect(row).toHaveCount(1)
  // 초슬림 3줄: 결과물·메모는 줄에 넣지 않고, 제목 한 줄을 누르면 공통 상세 창에서 본다.
  await expect(row.locator('.day-job-text')).toHaveAttribute('title', long)
  await expect(row.locator('.day-job-memo')).toHaveCount(0)
  expect(await row.locator('.day-job-open').evaluate((el) => el.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44)
  await row.locator('.day-job-open').click()
  const detail = page.getByRole('dialog').filter({ has: page.getByRole('group', { name: '결과물' }) })
  await expect(detail).toBeVisible()
  await expect(detail).toContainText('[총괄 비서실 · 협업: 정보부 × 영상·미디어부]')
  await expect(detail).toContainText(longMemo.slice(0, 40))

  const buttons = detail.getByRole('group', { name: '결과물' }).getByRole('button')
  await expect(buttons).toHaveCount(3)
  for (const b of await buttons.all()) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(44)

  // 영상: 앱 안의 창에서 HTML5 video로 바로 재생한다.
  await detail.getByRole('button', { name: '영상 결과물 열기: 북한 미사일 브리프' }).click()
  let dialog = page.getByRole('dialog', { name: '북한 미사일 브리프' })
  await expect(dialog).toBeVisible()
  const video = dialog.locator('video')
  await expect(video).toHaveAttribute('controls', '')
  await expect(video).toHaveAttribute('playsinline', '')
  await expect(video).toHaveAttribute('preload', 'metadata')
  await expect(video).toHaveAttribute('src', '/api/files/nk.mp4')
  const out = dialog.getByRole('link', { name: '새 창 열기' })
  await expect(out).toHaveAttribute('href', '/api/files/nk.mp4')
  await expect(out).toHaveAttribute('target', '_blank')
  await expect(dialog).toContainText('7.5 MB')
  await dialog.getByRole('button', { name: '결과물 닫기' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(detail).toBeVisible() // 결과물 창을 닫아도 상세 창은 그대로다.

  // 이미지: 확대 창
  await detail.getByRole('button', { name: '이미지 결과물 열기: 발사 궤적 지도' }).click()
  dialog = page.getByRole('dialog', { name: '발사 궤적 지도' })
  await expect(dialog.locator('img')).toHaveAttribute('src', '/api/files/map.png')
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)

  // PDF: 앱 안 미리보기 틀
  await detail.getByRole('button', { name: 'PDF 결과물 열기: 종합 보고서' }).click()
  dialog = page.getByRole('dialog', { name: '종합 보고서' })
  await expect(dialog.locator('iframe')).toHaveAttribute('src', '/api/files/report.pdf')
  await dialog.getByRole('button', { name: '결과물 닫기' }).click()
  await expect(dialog).toHaveCount(0)

  await detail.getByRole('button', { name: '닫기', exact: true }).click()
  await expect(detail).toHaveCount(0)

  for (const width of WIDTHS[info.project.name as keyof typeof WIDTHS]) {
    await page.setViewportSize({ width, height: 760 })
    expect(await over(page), String(width)).toBeLessThanOrEqual(0)
    expect(await card.evaluate((el) => [...el.querySelectorAll('*')].filter((c) => c.getBoundingClientRect().right > el.getBoundingClientRect().right + 0.5).length), String(width)).toBe(0)
  }
})

test('CEO 명령창에도 서버 기록의 결과물이 보이고, 누르면 앱 안에서 열린다', async ({ page }) => {
  await serveFiles(page)
  const record = { id: 'r1', action: 'instruct', at, text: '북한 미사일 영상만들어와. 최신 현황 보고로', status: 'done', division: 'media', note: '[총괄 비서실 · 협업: 정보부 × 영상·미디어부] 완성', artifacts }
  await page.route('**/api/commands?*', (route) => {
    const search = new URL(route.request().url()).search
    return route.fulfill({ json: { configured: true, commands: search.includes('limit=100') ? [record] : [record] } })
  })
  await page.goto('/#/security')
  await logIn(page)
  await page.getByRole('banner').getByRole('button', { name: '명령창 열기' }).click()
  const panel = page.getByRole('dialog', { name: 'CEO 명령창' })
  await expect(panel.getByRole('group', { name: '결과물' })).toBeVisible()
  await panel.getByRole('button', { name: '영상 결과물 열기: 북한 미사일 브리프' }).click()
  const viewer = page.getByRole('dialog', { name: '북한 미사일 브리프' })
  await expect(viewer.locator('video')).toHaveAttribute('src', '/api/files/nk.mp4')
  await viewer.getByRole('button', { name: '결과물 닫기' }).click()
  await expect(viewer).toHaveCount(0)
  await expect(panel).toBeVisible() // 미리보기를 닫아도 명령창은 그대로다.
})

test('실시간 연결은 로그인 세션이면 기본 ON이라 새로 열어도 스스로 켜지고, 직접 연결 끊기를 누른 기기만 OFF를 기억한다 (v2.24.0)', async ({ page }) => {
  await page.route('**/api/live', (route) => route.fulfill({ json: { rev: 0, items: [], at, events: [], agents: [], checks: [], acting: null, auto: true, transitions: [] } }))
  await page.goto('/#/security')
  await logIn(page)
  await go(page, 'overview')
  await openBoardDetails(page)
  // 누르지 않아도 로그인 세션이면 실시간 연결이 바로 켜진다.
  await expect(page.getByRole('button', { name: '연결 끊기', exact: true })).toBeVisible()
  expect(await page.evaluate(() => localStorage.getItem('ceo-hq.live.v1'))).toBe('1')

  await page.reload()
  await openBoardDetails(page) // 좁은 폰에서는 새로고침하면 상세 현황이 다시 접혀 있다.
  await expect(page.getByRole('button', { name: '연결 끊기', exact: true })).toBeVisible({ timeout: 10_000 }) // 누르지 않아도 스스로 켰다.

  await page.getByRole('button', { name: '연결 끊기', exact: true }).click()
  await expect(page.getByRole('button', { name: '실시간 연결 켜기' })).toBeVisible()
  expect(await page.evaluate(() => localStorage.getItem('ceo-hq.live.v1'))).toBe('0') // 직접 끈 OFF를 기억한다.
  await page.reload()
  await openBoardDetails(page)
  await expect(page.getByRole('button', { name: '실시간 연결 켜기' })).toBeVisible()
  // 직접 켜면 다시 ON으로 기억하고 그때만 잠깐 알린다.
  await page.getByRole('button', { name: '실시간 연결 켜기' }).click()
  await expect(page.locator('.notice')).toContainText('실시간 연결을 켰습니다')
  expect(await page.evaluate(() => localStorage.getItem('ceo-hq.live.v1'))).toBe('1')
})
