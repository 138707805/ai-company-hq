import { expect, type Page } from '@playwright/test'
import { API, TOKEN, expectLayer, expectTab, go, logIn, openSettings, sessionOf, test, openBoardDetails } from './fixtures'

// 의존성을 늘리지 않으려고 Node 타입 대신 쓰는 만큼만 적는다.
declare const Buffer: { from(text: string, encoding?: string): { toString(encoding: string): string } }

const panel = (page: Page) => page.getByRole('dialog', { name: 'CEO 명령창' })
const input = (page: Page) => page.getByLabel('화면 명령 또는 업무 지시')
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const inside = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
type Call = { method: string; path: string; body: unknown }

/** 가짜 서버. 부른 내용을 모아 돌려준다. */
/** v2.24.0: 로그인한 세션이면 스스로 도는 자동 호출(실시간 연결·0원 AI 등록 확인)은 명시 요청 기록에서 뺀다. */
const AUTO: Record<string, object> = {
  '/api/live': { rev: 0, at: '2026-12-25T00:00:00.000Z', items: [], events: [], agents: [], checks: [], acting: null, auto: true, transitions: [] },
  '/api/providers': { configured: true, providers: { 'workers-ai': true, groq: true, openrouter: true, gemini: true, gamma: true } },
}
async function serve(page: Page, answer: (path: string) => object = () => ({ configured: true, ok: true, state: null, updatedAt: '2026-12-25T00:00:00.000Z' })) {
  const calls: Call[] = []
  await page.route(API, async (route) => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    if (path in AUTO) return route.fulfill({ json: AUTO[path] })
    calls.push({ method: request.method(), path, body: request.postDataJSON() })
    const json = answer(path)
    // 서버처럼 KV가 있으면 현황을 읽을 때도 로그인을 요구한다.
    await route.fulfill(path === '/api/state' && !(await sessionOf(page.context())) && !('configured' in json && !json.configured) ? { status: 401, json: { error: 'unauthorized' } } : { json })
  })
  return calls
}

test('모든 화면을 둘러봐도 로그인 확인 말고는 /api를 저절로 부르지 않는다', async ({ page }) => {
  const calls = await serve(page)
  await page.goto('/#/overview')
  await openBoardDetails(page) // 좁은 폰에서는 상세 현황을 펴야 실시간 현황·권한대행 설정이 보인다
  for (const tab of ['projects', 'contests', 'schedule', 'costs', 'intel', 'media', 'career', 'security', 'charter', 'overview'] as const) {
    await go(page, tab)
    await expectTab(page, tab)
  }
  expect(calls).toEqual([])
})

test('보안실은 앱 여덟 개를 보여 주고, 직접 지시로 명령창을 채워 연다', async ({ page }) => {
  await page.goto('/#/security')
  const apps = page.getByRole('region', { name: '전 앱 관리 대시보드' })
  await expect(apps.getByRole('article')).toHaveCount(8)
  await expect(apps).toContainText('2026-12-27 수동 점검 스냅샷, 실시간 아님')
  for (const a of await apps.getByRole('link').all()) {
    await expect(a).toHaveAttribute('rel', 'noopener noreferrer')
    await expect(a).toHaveAttribute('target', '_blank')
  }
  const opener = button(page, 'SpeakFlow 직접 지시')
  await opener.click()
  await expect(input(page)).toHaveValue('[SpeakFlow] ')
  await expect(panel(page)).toContainText('SpeakFlow · 커리어·학습부 · Claude Code Opus 5.6 엑스트라')
  await page.goBack()
  await expect(panel(page)).toBeHidden()
  await expect(opener).toBeFocused()
  await expectTab(page, 'security')
})

test('KV가 없으면 로컬 모드로 알리고, 로그인하면 현황과 결재를 보내며 토큰은 남기지 않고 새로 열어도 연결돼 있다', async ({ page }) => {
  let configured = false
  const calls = await serve(page, () => (configured ? { configured, ok: true, state: null, updatedAt: '2026-12-25T00:00:00.000Z' } : { configured }))
  await page.goto('/#/security')
  const card = page.getByRole('region', { name: 'KV 직결 현황' })
  await button(page, '연결 확인').click()
  await expect(page.locator('.notice')).toContainText('KV가 연결되지 않아 로컬 모드로 동작합니다')
  await expect(card).toContainText('KV 미연결 · 로컬 모드')

  configured = true
  await logIn(page)
  await page.getByLabel('토큰 잔여량(선택)').fill('Claude 62%')
  await button(page, '지금 동기화').click()
  await expect(card).toContainText('현황을 동기화했습니다 2026-12-25 09:00 KST')
  expect(calls.at(-1)).toMatchObject({ method: 'POST', path: '/api/command', body: { action: 'sync', state: { tokens: 'Claude 62%' } } })

  await go(page, 'projects')
  await button(page, 'IRONFRONT 보류').click()
  await expect.poll(() => calls.at(-1)?.body).toEqual({ action: 'hold', projectId: 'ironfront', name: 'IRONFRONT', division: 'dev', from: 'active', to: 'review' })
  await button(page, 'IRONFRONT 지시').click()
  await input(page).pressSequentially('버그 고쳐줘')
  await input(page).press('Enter')
  await expect(panel(page).getByRole('status')).toContainText('KV에도 기록했어요')
  expect(calls.findLast((c) => c.method === 'POST')?.body).toMatchObject({ action: 'instruct', projectId: 'ironfront', text: '[IRONFRONT] 버그 고쳐줘', division: 'dev' })
  await button(page, '명령창 닫기').click()

  expect(await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }, history.state, location.href]))).not.toContain(TOKEN)
  await page.reload()
  await go(page, 'security')
  await expect(card).toContainText('KV 연결됨')
  await expect(page.getByLabel('CEO 토큰')).toHaveCount(0)
})

test('해시를 계산해 견주고, 파일의 해시도 같은 값을 낸다', async ({ page }) => {
  await page.goto('/#/security')
  const tool = page.getByRole('article', { name: '해시 계산과 비교' })
  const sha256 = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
  await tool.getByLabel('텍스트').fill('abc')
  await expect(tool).toContainText(sha256)
  await tool.getByLabel('비교할 해시값').fill(` ${sha256.toUpperCase()} `)
  await expect(tool.getByRole('status')).toHaveText('일치합니다')
  await tool.getByLabel('텍스트').fill('abd')
  await expect(tool.getByRole('status')).toHaveText('일치하지 않습니다')
  await tool.locator('input[type=file]').setInputFiles({ name: 'abc.txt', mimeType: 'text/plain', buffer: Buffer.from('abc') })
  await expect(tool).toContainText('abc.txt')
  await expect(tool.getByRole('status')).toHaveText('일치합니다')
  expect(await inside(page)).toBeLessThanOrEqual(0)
})

test('위장 파일을 가려내고, 진짜 이미지는 크기와 미리보기를 보여 준다', async ({ page }) => {
  await page.goto('/#/security')
  const tool = page.getByRole('article', { name: '파일 시그니처·메타데이터' })
  await tool.locator('input[type=file]').setInputFiles({ name: '사진.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('MZ\x90\0', 'latin1') })
  await expect(tool.getByRole('status')).toContainText('위장 의심')
  await expect(tool.getByRole('img')).toHaveCount(0)

  // 화면 캡처를 진짜 PNG로 써서 끌어다 놓는다.
  const png = (await page.screenshot({ clip: { x: 0, y: 0, width: 40, height: 30 } })).toString('base64')
  const data = await page.evaluateHandle((b64) => {
    const transfer = new DataTransfer()
    transfer.items.add(new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], '캡처.png', { type: 'image/png' }))
    return transfer
  }, png)
  await tool.locator('.drop').dispatchEvent('drop', { dataTransfer: data })
  await expect(tool.getByRole('status')).toHaveText('확장자와 일치')
  await expect(tool).toContainText('PNG')
  await expect.poll(() => tool.getByRole('img', { name: '캡처.png 미리보기' }).evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0)
  await expectTab(page, 'security') // 끌어다 놓은 파일로 화면이 넘어가지 않는다.
})

test('메일 헤더를 항목별로 판정하고, 디코더는 잘못된 입력을 알린다', async ({ page }) => {
  await page.goto('/#/security')
  const mail = page.getByRole('article', { name: '메일 헤더 간이 판별' })
  const at = (name: string, domain: string) => [name, domain].join('@')
  await mail.getByLabel('메일 헤더 원문').fill(`From: ${at('ceo', 'corp.example')}\nReply-To: ${at('x', 'evil.example')}\nAuthentication-Results: mx.example; spf=pass; dkim=fail; dmarc=fail`)
  await expect(mail.getByRole('listitem').filter({ hasText: 'Reply-To' })).toContainText('주의')
  await expect(mail.getByRole('listitem').filter({ hasText: 'SPF' })).toContainText('통과')
  await expect(mail).toContainText('간이 판정이며 보증이 아닙니다')

  const decoder = page.getByRole('article', { name: '디코더' })
  const value = decoder.getByLabel('디코드할 값')
  await value.fill('7ZWc6riA')
  await expect(decoder.locator('pre')).toHaveText('한글')
  await button(page, 'Hex').click()
  await expect(decoder.getByRole('alert')).toContainText('0~9와 a~f')
  await button(page, 'JWT').click()
  const part = (v: object) => Buffer.from(JSON.stringify(v)).toString('base64url')
  await value.fill([part({ alg: 'none' }), part({ exp: 1 }), 'x'].join('.'))
  await expect(decoder).toContainText('만료됨')
  await expect(decoder).toContainText('서명은 검증하지 않았습니다')
  expect(await inside(page)).toBeLessThanOrEqual(0)
})

test('공모전 카드는 네 블록을 보여 주고, 비워 둔 항목은 미입력으로 적는다', async ({ page }) => {
  await page.goto('/#/contests')
  const cards = page.locator('.contest')
  await expect(cards).toHaveCount(4)
  await page.getByText('완료한 항목 1개').click()
  for (const card of await cards.all()) await expect(card.getByRole('heading', { level: 4 })).toHaveText(['진행상황', '공모전 정보', '출전 전략', '수상 가능성'])
  await button(page, '새 항목 추가').click()
  await page.getByLabel('이름').fill('빈 공모전')
  await page.getByLabel(/마감일과 시간/).fill('2099-01-05T10:00')
  await page.getByLabel('다음 한 걸음').fill('초안 쓰기')
  await button(page, '저장').click()
  const added = cards.filter({ hasText: '빈 공모전' })
  await expect(added.getByText('미입력')).toHaveCount(8)
  await page.reload()
  await expect(added).toContainText('초안 쓰기')
  expect(await inside(page)).toBeLessThanOrEqual(0)
})

test('공모전 화면은 포트폴리오 기대값을 먼저 보여 주고, 정렬 칩은 줄만 바꾸며, 검수 판정이 카드의 배지에 바로 이어진다', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-25T17:30:00+09:00'))
  await page.goto('/#/overview')
  await openBoardDetails(page) // 좁은 폰에서는 상세 현황을 펴야 실시간 현황·권한대행 설정이 보인다
  await go(page, 'contests')
  const before = await page.evaluate(() => history.length)
  const portfolio = page.getByRole('region', { name: '포트폴리오 수상 기대값' })
  const rows = portfolio.getByRole('list', { name: '수상 가능성 목록' }).getByRole('listitem')
  await expect(portfolio.getByText('7편 동시 제출 시 1편 이상 입상 추정 39~54%')).toBeVisible()
  await expect(portfolio.getByText('자체 추정 · 공식 확률 아님')).toHaveCount(10) // 전체와 아홉 줄에 모두 적는다.
  await expect(portfolio.getByRole('list', { name: 'Tier 분포' }).getByRole('listitem')).toHaveText(['Tier 1 5편(5~20%)', 'Tier 2 2편(2~8%)', 'Tier 3 2편(1~7%)'])
  await expect(rows).toHaveCount(9)
  await expect(rows.first()).toContainText('사랑의열매 A')
  await button(page, '마감순').click()
  await expect(rows.first()).toContainText('Cell-Scientist v3')
  await expect(rows.last()).toContainText('GenRank 「동네 호명부」') // 이미 낸 두 편은 마감이 없어 맨 뒤로 간다.
  await button(page, 'Tier순').click()
  await expect(button(page, 'Tier순')).toHaveAttribute('aria-pressed', 'true')
  await expect(rows.locator('.award-line .badge')).toHaveText([...Array<string>(5).fill('Tier 1'), 'Tier 2', 'Tier 2', 'Tier 3', 'Tier 3'])
  await button(page, '확률순').click()
  await expect(rows.first()).toContainText('사랑의열매 A')
  expect(await page.evaluate(() => history.length)).toBe(before)
  await expectTab(page, 'contests')

  const card = page.locator('.contest').filter({ has: page.getByRole('heading', { name: 'Cell-Scientist 사전제안서' }) })
  for (const text of ['Tier 1', '입상 추정 8~15%', '자체 추정 · 공식 확률 아님', '검수 중(게이트 3/5)']) await expect(card.getByText(text, { exact: true })).toBeVisible()
  await expect(card.getByRole('img', { name: 'Cell-Scientist 사전제안서 입상 추정 확률' })).toBeVisible()
  await expect(page.locator('.contest').filter({ hasText: '대성 AI 광고' })).toContainText('본선 추정 18~28%')
  await go(page, 'qa')
  await button(page, 'Cell-Scientist v3 폴리싱 반려').click()
  await button(page, '수치·근거 보완').click()
  await expectLayer(page, 0)
  await go(page, 'contests')
  await expect(card.getByText('반려', { exact: true })).toBeVisible()
  await page.goBack()
  await expectTab(page, 'overview')
})

test('수상 가능성은 390·360·320px에서 넘치지 않고, 칩은 44px 이상이며, Tier 배지는 두 테마에서 4.5:1을 넘는다', async ({ page }) => {
  await page.goto('/#/contests')
  await page.getByText('완료한 항목 1개').click()
  for (const width of [390, 360, 320]) {
    await page.setViewportSize({ width, height: 700 })
    const found = await page.evaluate(() => {
      const all = [...document.querySelectorAll<HTMLElement>('.portfolio, .portfolio *, .contest-blocks, .contest-blocks *')]
      return {
        over: document.documentElement.scrollWidth - innerWidth,
        cut: all.filter((el) => el.getBoundingClientRect().right > innerWidth || (getComputedStyle(el).display !== 'inline' && el.scrollWidth > el.clientWidth + 1)).map((el) => el.outerHTML.slice(0, 100)),
        small: [...document.querySelectorAll('.portfolio button')].filter((el) => Math.min(el.getBoundingClientRect().height, el.getBoundingClientRect().width) < 44).length,
      }
    })
    expect(found, String(width)).toEqual({ over: 0, cut: [], small: 0 })
  }
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme })
    const ratios = await page.locator('.tiers .badge').evaluateAll((badges) => {
      const canvas = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!
      /** 반투명한 배경은 아래에 깔린 카드 색과 섞어서 본다. */
      const light = (...colors: string[]) => {
        for (const color of colors) {
          canvas.fillStyle = color
          canvas.fillRect(0, 0, 1, 1)
        }
        const [r, g, b] = [...canvas.getImageData(0, 0, 1, 1).data].map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4))
        return 0.2126 * r + 0.7152 * g + 0.0722 * b
      }
      return badges.map((el) => {
        const [card, badge] = [getComputedStyle(el.closest('.card')!), getComputedStyle(el)]
        const [low, high] = [light(badge.color), light(card.backgroundColor, badge.backgroundColor)].sort((a, b) => a - b)
        return (high + 0.05) / (low + 0.05)
      })
    })
    expect(ratios).toHaveLength(3)
    for (const ratio of ratios) expect(ratio, colorScheme).toBeGreaterThanOrEqual(4.5)
  }
})

test('권한대행 토글은 새로고침해도 남고, 명령창에 보류 범위를 알린다', async ({ page }) => {
  await page.goto('/#/overview')
  await openBoardDetails(page) // 좁은 폰에서는 상세 현황을 펴야 실시간 현황·권한대행 설정이 보인다
  const toggle = page.getByRole('switch', { name: /권한대행 모드/ })
  await expect(toggle).not.toBeChecked()
  await toggle.click()
  await page.reload()
  await openBoardDetails(page)
  await expect(toggle).toBeChecked()
  await expect(page.locator('details.board-more > summary')).toContainText('권한대행 ON')
  await page.getByRole('banner').getByRole('button', { name: '명령창 열기' }).click()
  await expect(panel(page)).toContainText('돈·전화·외부 발송·계정 삭제·소속 승인 제출은 보류됩니다')
  await input(page).fill('시크릿 점검해줘')
  await expect(page.locator('#command-assign')).toHaveText('담당: 보안실 · 도구: 브라우저 100% 로컬 분석')
  await page.keyboard.press('Escape')
  await toggle.click()
  await expect(page.locator('details.board-more > summary')).not.toContainText('권한대행 ON')
})

for (const view of ['칸반', '리스트'])
  test(`${view}에서 보류하고 되돌리고, 승인하고, 지시한다`, async ({ page }) => {
    await page.goto('/#/projects')
    await button(page, view).click()
    const item = page.locator('#project-ironfront')
    await expect(button(page, 'IRONFRONT 승인')).toBeDisabled()
    await button(page, 'IRONFRONT 보류').click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(page.locator('.notice')).toContainText('‘IRONFRONT’ 보류 → 검수·승인 대기')
    await expect(button(page, 'IRONFRONT 승인')).toBeEnabled()
    await button(page, '되돌리기').click()
    await expect(button(page, 'IRONFRONT 승인')).toBeDisabled()
    await expect(item).toBeFocused()

    await button(page, 'IRONFRONT 보류').click()
    await button(page, 'IRONFRONT 승인').click()
    await expect(page.locator('.notice')).toContainText('‘IRONFRONT’ 승인 → 가동 중')
    await expect(item).toBeFocused()

    const instruct = button(page, 'IRONFRONT 지시')
    await instruct.click()
    await expect(input(page)).toBeFocused()
    await expectLayer(page, 1)
    await input(page).pressSequentially('버그 고쳐줘') // 채워진 이름 뒤에 이어 쓴다.
    await input(page).press('Enter')
    await expect(panel(page).getByRole('checkbox', { name: '‘[IRONFRONT] 버그 고쳐줘’ 완료' })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(instruct).toBeFocused()
    await expectLayer(page, 0)

    // 세 버튼은 한 줄에 44px 이상으로 놓이고 카드 밖으로 나가지 않는다.
    for (const group of await page.getByRole('group', { name: /결재$/ }).all()) {
      const { boxes, right } = await group.evaluate((el) => ({ boxes: [...el.children].map((b) => b.getBoundingClientRect().toJSON()), right: el.closest('.card, tr')!.getBoundingClientRect().right }))
      expect(boxes).toHaveLength(3)
      expect(new Set(boxes.map((b) => b.top)).size).toBe(1)
      for (const b of boxes) {
        expect(Math.min(b.width, b.height)).toBeGreaterThanOrEqual(44)
        expect(b.right).toBeLessThanOrEqual(right)
      }
    }
    expect(await inside(page)).toBeLessThanOrEqual(0)
  })

test('정보부에서 공개 피드를 불러오고, 미연결이면 링크와 샘플을 안내한다', async ({ page }) => {
  let osint: object | null = null
  const calls = await serve(page, () => ({ configured: true, osint }))
  await page.goto('/#/intel')
  const view = page.getByRole('region', { name: '공개 OSINT 4묶음' })
  await expect(view.getByRole('heading', { level: 3 })).toHaveCount(4)
  await button(page, '피드 불러오기').click()
  await expect(view.getByRole('status')).toContainText('아직 모아 둔 피드가 없습니다')
  await view.getByText('샘플 스키마(JSON)').click()
  await expect(view.locator('pre')).toContainText('"updatedAt"')
  expect(await inside(page)).toBeLessThanOrEqual(0)

  osint = { updatedAt: '2026-12-25T00:00:00Z', groups: { space: [{ title: '발사 소식', url: 'https://example.com/1', source: '출처', publishedAt: '2026-12-25T00:00:00Z', summary: '요약' }] } }
  await button(page, '피드 불러오기').click()
  await expect(view.getByRole('link', { name: '발사 소식(새 탭)' })).toBeVisible()
  await expect(view.getByRole('status')).toContainText('2026-12-25 09:00 KST 갱신')
  expect(calls.map((c) => [c.method, c.path])).toEqual([['GET', '/api/osint'], ['GET', '/api/osint']])
})

const mark = (page: Page) => page.locator('.mode-now')

test('운영 모드 세 가지를 바꾸면 개요의 배지가 따라가고, 새로고침과 파일로도 이어진다', async ({ page }) => {
  await page.goto('/#/overview')
  await openBoardDetails(page) // 좁은 폰에서는 상세 현황을 펴야 실시간 현황·권한대행 설정이 보인다
  for (const [name, short] of [['클로드 메인 · 피클 보조 모드', '클로드 메인'], ['듀엣 단독 비상 모드', '듀엣 비상'], ['피클 총괄 모드', '피클 총괄']]) {
    await page.getByRole('radio', { name }).click()
    await expect(page.locator('details.board-more > summary small')).toHaveText(`총괄 미확인 · ${short}`)
    await expect(mark(page)).toContainText('총괄 미확인') // 고른 모드를 실제 총괄처럼 적지 않는다.
    await expect(mark(page)).toBeInViewport({ ratio: 1 })
    expect(await inside(page)).toBeLessThanOrEqual(0)
  }
  await page.getByRole('radio', { name: '듀엣 단독 비상 모드' }).click()
  const box = (await page.locator('.modes label').first().boundingBox())!
  expect(box.height).toBeGreaterThanOrEqual(44)
  await page.reload()
  await openBoardDetails(page)
  await expect(page.getByRole('radio', { name: '듀엣 단독 비상 모드' })).toBeChecked()
  await expect(button(page, '클로드 듀엣 대행 넘기기')).toHaveClass('primary')
  await go(page, 'charter')
  await expect(mark(page)).toContainText('총괄 미확인')

  await openSettings(page)
  const [file] = await Promise.all([page.waitForEvent('download'), button(page, 'JSON 내보내기').click()])
  const path = await file.path()
  await page.evaluate(() => localStorage.clear())
  await page.reload()
  await go(page, 'overview')
  await openBoardDetails(page)
  await expect(page.locator('details.board-more > summary small')).toHaveText('총괄 미확인 · 피클 총괄')
  await openSettings(page)
  await page.getByTestId('import').setInputFiles(path)
  await button(page, '확인').click()
  await expect(page.locator('details.board-more > summary small')).toHaveText('총괄 미확인 · 듀엣 비상')
})

test('KV에 연결하면 운영 모드를 가져오고 남기며, 현황 브리핑과 비상 모드의 답을 보여 준다', async ({ page }) => {
  const calls = await serve(page, (path) => ({
    configured: true, ok: true, updatedAt: '2026-12-25T00:00:00.000Z', state: { updatedAt: '2026-12-25T00:00:00.000Z', mode: 'claude' },
    ...(path !== '/api/state' && { assist: { ok: true, model: '@cf/test', text: '첫 줄 조언\n둘째 줄 조언' } }),
  }))
  await page.goto('/#/security')
  const card = page.getByRole('region', { name: 'KV 직결 현황' })
  await logIn(page)
  await button(page, '연결 확인').click()
  // v2.24.0: 로그인 세션이면 실시간 연결이 바로 켜져 있어(live.on), KV의 예전 운영 모드로 되돌리지 않고 마지막 동기화 시각만 적는다.
  await expect(card.getByRole('status')).toContainText('마지막 동기화 2026-12-25 09:00 KST')
  await expect(card).not.toContainText('운영 모드를 KV에 맞춰')
  await button(page, '현황 브리핑').click()
  await expect(card).toContainText('둘째 줄 조언')
  await expect(card).toContainText('Workers AI @cf/test')
  expect(await inside(page)).toBeLessThanOrEqual(0)
  await go(page, 'overview')
  await openBoardDetails(page)
  await page.getByRole('radio', { name: '듀엣 단독 비상 모드' }).click()
  await expect.poll(() => calls.filter((c) => c.path === '/api/command').at(-1)?.body).toEqual({ action: 'mode', mode: 'duet' })
  await page.getByRole('banner').getByRole('button', { name: '명령창 열기' }).click()
  await input(page).fill('버그 고쳐줘')
  await input(page).press('Enter')
  await expect(panel(page).getByRole('status')).toContainText('첫 줄 조언')
  const pressed = calls.filter((c) => c.path !== '/api/commands') // 로그인했으면 홈과 명령창이 처리 상태도 따로 읽는다.
  expect(pressed.at(-1)?.body).toMatchObject({ action: 'instruct', mode: 'assist', text: '버그 고쳐줘' })
  expect(pressed.map((c) => c.path)).toEqual(['/api/push/status', '/api/state', '/api/ask', '/api/handover', '/api/kakao/callback', '/api/push/status', '/api/command', '/api/handover', '/api/command']) // 알림 상태는 보안실과 상황판이 한 번씩, 상황판의 인수인계 패킷·카카오 상태 카드와 모드를 바꾸면 패킷을 다시 읽는다.
})

test('KV가 없어도 현황 브리핑은 규칙 기반 요약을 보여 준다', async ({ page }) => {
  await serve(page, () => ({ configured: false }))
  await page.goto('/#/security')
  await button(page, '현황 브리핑').click()
  const card = page.getByRole('region', { name: 'KV 직결 현황' })
  await expect(card).toContainText('규칙 기반 요약 · 이 브라우저의 현황 기준')
  await expect(card).toContainText('먼저 할 일:')
})

test.describe('듀엣 인수인계', () => {
  test.beforeEach(async ({ context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write'])
    await context.route('https://claude.ai/**', (route) => route.fulfill({ contentType: 'text/html', body: '<title>duet</title>' })) // 실제 사이트로 나가지 않는다.
  })
  const copied = (page: Page) => page.evaluate(() => navigator.clipboard.readText())
  const link = (page: Page) => page.getByRole('link', { name: '듀엣 열기(새 탭)' })

  test('한 번 누르면 인수인계문을 복사하고 새 탭을 연다', async ({ page, context }) => {
    await page.goto('/#/overview')
  await openBoardDetails(page) // 좁은 폰에서는 상세 현황을 펴야 실시간 현황·권한대행 설정이 보인다
    const handOver = button(page, '클로드 듀엣 대행 넘기기')
    expect((await handOver.boundingBox())!.height).toBeGreaterThanOrEqual(44)
    const [tab] = await Promise.all([context.waitForEvent('page'), handOver.click()])
    await expect(tab).toHaveURL('https://claude.ai/duet')
    expect(await tab.evaluate(() => window.opener)).toBeNull()
    await expect(page.locator('.notice')).toContainText('인수인계문을 클립보드에 복사했어요. 듀엣에 붙여넣으세요')
    const text = await copied(page)
    expect(text.startsWith('# [피클 권한대행 인수인계]')).toBe(true)
    for (const title of ['진행 중 프로젝트', '업무 지시 대기열(미완료)', '공모전 마감 임박순', '8부 현황', '5대 절대 헌법']) expect(text).toContain(`## ${title}`)
  })

  test('팝업이 막혀도 복사와 알림은 되고, 링크로 열 수 있다', async ({ page, context }) => {
    await page.addInitScript(() => (window.open = () => null))
    await page.goto('/#/overview')
  await openBoardDetails(page) // 좁은 폰에서는 상세 현황을 펴야 실시간 현황·권한대행 설정이 보인다
    await button(page, '클로드 듀엣 대행 넘기기').click()
    await expect(page.locator('.notice')).toContainText('인수인계문을 클립보드에 복사했어요')
    expect(context.pages()).toHaveLength(1)
    await expect(link(page)).toHaveAttribute('rel', 'noopener noreferrer')
    const [tab] = await Promise.all([context.waitForEvent('page'), link(page).click()])
    await expect(tab).toHaveURL('https://claude.ai/duet')
  })

  test('최신 클립보드 API가 막히면 예전 방식으로 복사하고, 그것도 안 되면 알린다', async ({ page }) => {
    await page.addInitScript(() => {
      window.open = () => null
      navigator.clipboard.writeText = async () => Promise.reject(new Error('denied'))
    })
    await page.goto('/#/overview')
  await openBoardDetails(page) // 좁은 폰에서는 상세 현황을 펴야 실시간 현황·권한대행 설정이 보인다
    await button(page, '클로드 듀엣 대행 넘기기').click()
    await expect(page.locator('.notice')).toContainText('인수인계문을 클립보드에 복사했어요')
    expect(await copied(page)).toContain('# [피클 권한대행 인수인계]')
    await page.evaluate(() => (document.execCommand = () => false))
    await button(page, '클로드 듀엣 대행 넘기기').click()
    await expect(page.getByRole('alert')).toContainText('인수인계문을 복사하지 못했어요')
    await expect(link(page)).toBeVisible()
  })
})
