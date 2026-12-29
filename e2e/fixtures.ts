import { expect, test as base, type BrowserContext, type Page } from '@playwright/test'
import { PERSONAL } from '../src/test-personal'

export const VERSION = '2.26.5'
export const TOKEN = 'e2e-only-value'
/** 로그인(/api/auth)을 뺀 서버 요청. 로그인은 아래의 가짜 서버가 답한다. */
export const API = /\/api\/(?!auth\/)/
/** 로그인 쿠키. 화면의 스크립트는 읽지 못한다. */
export const sessionOf = async (context: BrowserContext) => (await context.cookies()).find((c) => c.name === 'hq_session')

/** 보안실에 넣는 개인 현황을 가상 자료로 채운 채 연다. */
export const fillPersonal = (page: Page) => page.addInitScript((value) => localStorage.setItem('ai-company-hq:v1:personal', value), JSON.stringify(PERSONAL))

/** 로그인만 하는 가짜 서버. 앱은 열릴 때마다 로그인 상태를 묻는다. 쿠키의 값은 만료 시각(초)이다. */
async function serveAuth(context: BrowserContext) {
  await context.route('**/api/auth/*', async (route) => {
    const cookie = (value: string | number, age: number) => ({ 'Set-Cookie': `hq_session=${value}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=${age}` })
    const signed = (expires: number) => ({ authenticated: true, expiresAt: new Date(expires * 1000).toISOString(), version: VERSION })
    const path = new URL(route.request().url()).pathname.split('/').at(-1)
    if (path === 'logout') return route.fulfill({ headers: cookie('', 0), json: { ok: true, authenticated: false } })
    if (path === 'session') {
      const session = await sessionOf(context)
      return route.fulfill({ json: session ? signed(Number(session.value)) : { authenticated: false, version: VERSION } })
    }
    if (route.request().postDataJSON().token !== TOKEN) return route.fulfill({ status: 401, json: { error: 'unauthorized' } })
    const expires = Math.floor(Date.now() / 1000) + 2_592_000
    return route.fulfill({ headers: cookie(expires, 2_592_000), json: { ok: true, ...signed(expires) } })
  })
}

/** 로그인한 채 홈이나 보안실을 열면 스스로 부르는 두 곳의 기본 답. 테스트가 page.route로 정한 답이 먼저다. */
async function serveHome(context: BrowserContext) {
  await context.route('**/api/commands?*', (route) => route.fulfill({ json: { configured: true, commands: [] } }))
  await context.route('**/api/push/*', (route) => route.fulfill({ json: { configured: false, count: 0 } }))
  // 2.22.0 첫 화면(채팅)과 상황판의 인수인계 패킷·카카오 백업 상태 카드가 스스로 부르는 곳
  await context.route('**/api/chat', (route) => route.fulfill({ json: { configured: true, messages: [] } }))
  await context.route('**/api/handover', (route) => route.fulfill({ json: { configured: true, packet: null } }))
  await context.route('**/api/kakao/*', (route) => route.fulfill({ json: { configured: true, appId: '1712942', kakaoConfigured: false, status: '연동 준비됨 (미연결)', ok: true, linked: false } }))
  // v2.24.0: 로그인 세션이면 스스로 도는 0원 AI 독립 연동 상태 확인과 실시간 연결 자동 ON의 기본 답
  await context.route('**/api/providers', (route) => route.fulfill({ json: { configured: true, providers: { 'workers-ai': true, groq: true, openrouter: true, gemini: true, gamma: true } } }))
  await context.route('**/api/live', (route) => route.fulfill({ json: { rev: 0, at: new Date().toISOString(), items: [], events: [], agents: [], checks: [], acting: null, auto: true, transitions: [] } }))
}

/** 모든 테스트에서 콘솔 오류, 실패한 요청, 외부 요청이 없는지 함께 검사한다. */
export const test = base.extend<{ auth: void; clean: void }>({
  auth: [
    async ({ context, page }, use) => {
      await serveAuth(context)
      await serveHome(context)
      await use()
      // 답을 만들다 테스트가 끝나도 다음 테스트의 오류로 남지 않게 한다.
      await Promise.all([context, page].map((on) => on.unrouteAll({ behavior: 'ignoreErrors' })))
    },
    { auto: true },
  ],
  clean: [
    async ({ page, baseURL }, use) => {
      const problems: string[] = []
      page.on('console', (m) => m.type() === 'error' && problems.push(`console: ${m.text()}`))
      page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`))
      page.on('requestfailed', (r) => problems.push(`failed: ${r.url()}`))
      page.on('response', (r) => r.status() >= 400 && problems.push(`${r.status()}: ${r.url()}`))
      page.on('request', (r) => /^(https?|wss?):/.test(r.url()) && !r.url().startsWith(baseURL!) && problems.push(`external: ${r.url()}`))
      await use()
      expect(problems).toEqual([])
    },
    { auto: true },
  ],
})

/** 탭의 이름과 화면의 첫 제목 */
export const TITLES = {
  chat: ['비서실 채팅', '비서실 채팅'],
  overview: ['상황판', '상황판'],
  org: ['조직도', '조직도'],
  projects: ['프로젝트', '실시간 프로젝트 보드'],
  contests: ['공모전', '공모전·전략부'],
  schedule: ['일정', '일정관리부'],
  costs: ['비용', '비용관리부'],
  intel: ['정보부', '정보부'],
  media: ['영상·미디어부', '영상·미디어부'],
  career: ['커리어', '커리어·학습부'],
  benefits: ['실익관리부', '실익관리부'],
  security: ['보안실', '보안실'],
  qa: ['검수실', '검수실'],
  legal: ['법무실', '법무실'],
  diagnosis: ['조직진단', '조직진단'],
  proposals: ['제안·개선함', '제안·개선함'],
  charter: ['헌법·SOP', '5대 절대 헌법'],
} as const
export type Tab = keyof typeof TITLES

/** 좁은 화면의 하단 탭과 업무 칩의 이름. 여기에 없는 화면은 더보기 시트에 있다. */
const BAR: Partial<Record<Tab, RegExp>> = { chat: /^채팅$/, overview: /^상황판$/, projects: /^업무$/, schedule: /^일정$/, qa: /^검수( 대기 \d+건)?$/ }
export const CHIPS = { projects: '프로젝트', contests: '공모전', media: '미디어', career: '커리어' } as const

export const chips = (page: Page) => page.getByRole('main').getByRole('list', { name: '업무 화면 전환' })
export const sheet = (page: Page) => page.getByRole('dialog', { name: '더보기' })
export const moreButton = (page: Page) => page.getByRole('navigation').getByRole('button', { name: '더보기', exact: true })

/** 탭으로 간다. 좁은 화면에서는 사용자처럼 하단 탭, 업무 칩, 더보기 시트의 순서로 찾는다. */
export async function go(page: Page, tab: Tab) {
  const nav = page.getByRole('navigation')
  await nav.getByRole('link').first().waitFor()
  if (!(await moreButton(page).isVisible())) return nav.getByRole('link', { name: TITLES[tab][0], exact: true }).click()
  if (BAR[tab]) return nav.getByRole('link', { name: BAR[tab] }).click()
  if (tab in CHIPS) {
    if (!(await chips(page).isVisible())) await go(page, 'projects')
    return chips(page).getByRole('link', { name: CHIPS[tab as keyof typeof CHIPS], exact: true }).click()
  }
  await moreButton(page).click()
  await sheet(page).getByRole('link', { name: TITLES[tab][0], exact: true }).click()
  await expect(sheet(page)).toBeHidden()
}

/** 보안실의 KV 카드에서 로그인한다. */
export async function logIn(page: Page) {
  const card = page.getByRole('region', { name: 'KV 직결 현황' })
  await card.getByLabel('CEO 토큰').fill(TOKEN)
  await card.getByRole('button', { name: '로그인', exact: true }).click()
  await expect(card).toContainText('KV 연결됨')
}

/** 화면 맨 아래의 저장 안내·설정을 편다. 화면을 옮기거나 새로고침하면 다시 접힌다. */
export const openSettings = (page: Page) => page.getByText('저장 안내·설정').click()

/** 2.22.0 상황판의 상세 현황(좁은 폰에서는 접혀 있다)을 필요할 때만 편다. */
export async function openBoardDetails(page: Page) {
  const details = page.locator('details.board-more')
  if ((await details.count()) && !(await details.evaluate((el: HTMLDetailsElement) => el.open))) await details.locator(':scope > summary').click()
  await expect(details).toHaveAttribute('open', '')
}

export async function expectTab(page: Page, tab: Tab, query = '') {
  await expect(page.locator('nav [aria-current="page"]')).toHaveAttribute('href', `#/${tab}`) // 좁은 화면에서는 숨은 탭도 있어 이름 대신 주소로 본다.
  await expect(page.locator('main h2').first()).toHaveText(query.includes('division=dev') ? '개발부' : TITLES[tab][1])
  expect(new URL(page.url()).hash).toBe(`#/${tab}${query}`)
}

/** 홈의 요약 보고가 헤더 아래 카드 간격(8px)만큼 떨어져 놓이게 넘긴다. 그 위에는 비서실 보고가 있다. */
export const scrollToReport = (page: Page) => page.evaluate(() => scrollBy(0, document.querySelector('.report')!.getBoundingClientRect().top - document.querySelector('header')!.getBoundingClientRect().bottom - 8))

/** 히스토리에 남은 편집기·모달 엔트리 수가 n이 될 때까지 기다린다. */
export const expectLayer = (page: Page, n: number) => expect.poll(() => page.evaluate(() => history.state?.layer ?? 0)).toBe(n)
