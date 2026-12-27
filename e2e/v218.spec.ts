import { expect, type Page } from '@playwright/test'
import { go, logIn, test, openBoardDetails } from './fixtures'

const at = '2026-12-27T05:10:15.574Z'
const WIDTHS = { desktop: [768, 1024, 1440], android: [320, 360, 390] }
const over = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)

const DRIVE_VIDEO = { title: '북한 미사일 최신 현황 브리프 (영상)', kind: 'video', url: 'https://drive.google.com/file/d/1Kpqw_uZEaUKfhzuoUqdLf0znS4sN1xp8/view', sizeBytes: 7_500_000 }
const PDF = { title: '합참 브리프 요약', kind: 'pdf', url: '/api/files/brief.pdf' }
const commands = [
  { id: 'nk', at: '2026-12-27T05:10:15.574Z', updatedAt: '2026-12-27T05:10:15.574Z', action: 'instruct', status: 'done', text: '북한 미사일 영상만들어와. 최신 현황 보고로', division: 'media', note: '[총괄 비서실 · 협업: 정보부 × 영상·미디어부] 합참: 올해 탄도미사일 21회', artifacts: [DRIVE_VIDEO, PDF] },
  { id: 'queued', at: '2026-12-27T04:00:00Z', action: 'instruct', status: 'queued', text: '공모전 제안서 마감 점검해 줘', division: 'contest' },
  { id: 'blocked', at: '2026-12-27T03:00:00Z', updatedAt: '2026-12-27T03:30:00Z', action: 'instruct', status: 'blocked', text: '계약서 검토해 줘', division: 'legal', note: '[법무실] 대표 확인이 필요합니다' },
]
const chatMessages = [
  { id: 'm1', at: '2026-12-27T06:00:00Z', role: 'user', kind: 'question', text: '권한 대행 모드를 켜면 어떻게 되는가?' },
  { id: 'm2', at: '2026-12-27T06:00:01Z', role: 'secretary', kind: 'reply', via: 'rule', text: '규칙 기반 요약입니다(Workers AI 미사용). 지시 대기 1건입니다.' },
]
const chatLog = (page: Page) => page.getByRole('list', { name: '비서실 채팅 대화' })
const chatRows = (page: Page) => chatLog(page).locator(':scope > .chat-row')

test('비서실 채팅: 지시·보고·결과물·대화가 말풍선으로 보이고, 결과물은 말풍선 안에서 16:9 미리보기 창으로 연다', async ({ page }, info) => {
  await page.route('**/api/chat', (route) => route.fulfill({ json: { configured: true, messages: chatMessages } }))
  await page.route('**/api/commands?action=instruct&limit=60', (route) => route.fulfill({ json: { configured: true, commands } }))
  await page.route('**/api/files/brief.pdf', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<p>brief</p>' }))
  await page.goto('/#/security')
  await logIn(page)
  await go(page, 'chat')

  await expect(page.locator('main h2').first()).toHaveText('비서실 채팅')
  await expect(chatRows(page)).toHaveCount(8)
  const rows = chatRows(page)
  await expect(rows.nth(0)).toContainText('대표')
  await expect(rows.nth(0)).toContainText('계약서 검토해 줘')
  await expect(rows.nth(1)).toContainText('법무실')
  await expect(rows.nth(1)).toContainText('보류 · 승인 필요')
  await expect(rows.nth(1)).toContainText('대표 확인이 필요합니다')
  await expect(rows.nth(3)).toContainText('지시 접수됨 · 공모전·전략부 · 15분 자동 수거 대기')
  await expect(rows.nth(5)).toContainText('총괄 비서실 · 협업: 정보부 × 영상·미디어부')
  await expect(rows.nth(5)).toContainText('완료')
  await expect(rows.nth(5)).toContainText('합참: 올해 탄도미사일 21회')
  await expect(rows.nth(7)).toContainText('규칙 기반 요약 · Workers AI 미사용')

  // 말풍선 안 결과물 버튼(영상=Drive, PDF=같은 사이트 파일)
  const nk = rows.nth(5)
  const videoButton = nk.getByRole('button', { name: '영상 결과물 열기: 북한 미사일 최신 현황 브리프 (영상)' })
  const pdfButton = nk.getByRole('button', { name: 'PDF 결과물 열기: 합참 브리프 요약' })
  await expect(videoButton).toBeVisible()
  for (const button of [videoButton, pdfButton]) expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44)

  // PDF 결과물: 앱 안 창의 미리보기 틀은 16:9 비율을 지키고 좌우로 잘리지 않는다.
  await pdfButton.click()
  const dialog = page.getByRole('dialog', { name: '합참 브리프 요약' })
  await expect(dialog).toBeVisible()
  const frame = dialog.locator('.artifact-frame')
  await expect(frame.locator('iframe')).toHaveAttribute('src', '/api/files/brief.pdf')
  const box = (await frame.boundingBox())!
  const viewport = page.viewportSize()!
  expect(box.width / box.height).toBeCloseTo(16 / 9, 1)
  expect(box.x).toBeGreaterThanOrEqual(0)
  expect(box.x + box.width).toBeLessThanOrEqual(viewport.width + 0.5)
  expect(box.height).toBeLessThanOrEqual(viewport.height * 0.75 + 0.5)
  const dialogBox = (await dialog.boundingBox())!
  expect(box.x).toBeGreaterThanOrEqual(dialogBox.x)
  expect(box.x + box.width).toBeLessThanOrEqual(dialogBox.x + dialogBox.width + 0.5)
  await dialog.getByRole('button', { name: '결과물 닫기' }).click()
  await expect(dialog).toHaveCount(0)

  for (const width of WIDTHS[info.project.name as keyof typeof WIDTHS]) {
    await page.setViewportSize({ width, height: 760 })
    expect(await over(page), String(width)).toBeLessThanOrEqual(0)
  }
})

test('비서실 채팅: 질문은 그대로 보내고, 지시로 보내기를 켜면 instruct:true로 보내며, 위험한 말은 보류로 접수된다고 알린다', async ({ page }) => {
  const posts: unknown[] = []
  let sent = false
  await page.route('**/api/chat', (route) => {
    const request = route.request()
    if (request.method() === 'POST') {
      posts.push(request.postDataJSON())
      sent = true
      return route.fulfill({ json: { configured: true, ok: true, instruction: true, reply: { id: 'r1', at, role: 'secretary', kind: 'instruct', text: '지시 접수됨 · 정보부 · 15분 자동 수거 대기' } } })
    }
    return route.fulfill({
      json: {
        configured: true,
        messages: sent
          ? [...chatMessages, { id: 'm3', at: '2026-12-27T07:00:00Z', role: 'user', kind: 'question', text: '오늘 뉴스 정리해' }]
          : chatMessages,
      },
    })
  })
  await page.route('**/api/commands?action=instruct&limit=60', (route) =>
    route.fulfill({ json: { configured: true, commands: sent ? [...commands, { id: 'new1', at: '2026-12-27T07:00:00Z', action: 'instruct', status: 'queued', text: '오늘 뉴스 정리해', division: 'intel' }] : commands } }),
  )
  await page.goto('/#/security')
  await logIn(page)
  await go(page, 'chat')
  await expect(chatLog(page)).toBeVisible()

  const input = page.getByLabel('메시지', { exact: true })
  await input.fill('오늘 일정 어때?')
  await expect(page.locator('.chat-form .assign')).toContainText('질문으로 바로 답해요')
  await page.getByRole('button', { name: '보내기' }).click()
  await expect.poll(() => posts.length).toBe(1)
  expect(posts[0]).toEqual({ text: '오늘 일정 어때?' })
  await expect(input).toHaveValue('')

  await input.fill('오늘 뉴스 정리해')
  await expect(page.locator('.chat-form .assign')).toContainText('실행 지시로 접수돼요 · 담당: 정보부')
  await page.getByRole('checkbox', { name: '지시로 보내기' }).check()
  await input.fill('이번 주 일정')
  await page.getByRole('button', { name: '보내기' }).click()
  await expect.poll(() => posts.length).toBe(2)
  expect(posts[1]).toEqual({ text: '이번 주 일정', instruct: true })
  await expect(chatLog(page)).toContainText('지시 접수됨 · 정보부 · 15분 자동 수거 대기')
  // 보낸 뒤 서버 응답이 끝나 입력칸을 비우는 렌더까지 기다렸다가 이어서 입력한다.
  await expect(input).toHaveValue('')

  await input.fill('카드 결제해 줘')
  await expect(page.locator('.chat-form .assign')).toContainText('보류로 접수돼요')
})

test('공모전 최종 승인 게이트 배지: Track 2(Cell-Scientist·Orbit-Scientist)는 소속기관 승인 필수·자동 제출 금지로 보인다', async ({ page }, info) => {
  await page.goto('/#/contests')
  const card = (name: string) => page.locator('.contest, .plan').filter({ has: page.getByRole('heading', { name, exact: true }) }).first()
  const gateGroup = (scope: ReturnType<typeof card>, label: string) => scope.getByRole('group', { name: label })
  const gate = (scope: ReturnType<typeof card>, label: string) => gateGroup(scope, label).locator('.gate-badge')
  await expect(gate(card('Cell-Scientist 사전제안서'), 'Cell-Scientist 사전제안서 승인 게이트')).toHaveText(['0원 · 온라인', '소속기관 승인 필수 · 자동 제출 금지'])
  await expect(gateGroup(card('상주시 대표축제'), '상주시 대표축제 승인 게이트')).toContainText('소속기관 승인 필수 · 자동 제출 금지')
  await expect(gateGroup(card('대성 AI 광고'), '대성 AI 광고 승인 게이트')).toContainText('소속기관 승인 필수 · 자동 제출 금지')
  const portfolio = page.getByRole('region', { name: '포트폴리오 수상 기대값' })
  const award = (name: string) => portfolio.locator('li').filter({ has: page.locator('b', { hasText: name }) }).first()
  for (const [id, name] of [['Orbit-Scientist', 'Orbit-Scientist'], ['Cell-Scientist v3', 'Cell-Scientist v3']] as const)
    await expect(award(name).getByRole('group', { name: `${id} 승인 게이트` }).locator('.gate-badge')).toHaveText(['0원 · 온라인', '소속기관 승인 필수 · 자동 제출 금지'])
  // 이미 제출을 마친 GenRank(0원·온라인, 소속기관 승인 불필요)는 마감 임박 대리제출 대상이다.
  await expect(award('GenRank').getByRole('group', { name: 'GenRank 「동네 호명부」 승인 게이트' }).locator('.gate-badge')).toHaveText(['0원 · 온라인', '마감 임박 대리제출 대상'])

  // 결재 대기(검수실)와 프로젝트 보드의 검수·승인 대기 카드에도 같은 배지가 붙는다.
  await go(page, 'qa')
  for (const name of ['Cell-Scientist v3 폴리싱', 'Orbit-Scientist 폴리싱'])
    await expect(page.getByRole('article', { name }).getByRole('group', { name: `${name} 승인 게이트` })).toContainText('소속기관 승인 필수 · 자동 제출 금지')

  // 공개 화면이므로 소속기관을 드러내는 낱말(금지어)은 쓰지 않는다.
  const body = await page.evaluate(() => document.body.innerText)
  expect(body).not.toContain('\uC9C1\uC7A5')

  for (const width of WIDTHS[info.project.name as keyof typeof WIDTHS]) {
    await page.setViewportSize({ width, height: 760 })
    await go(page, 'contests')
    expect(await over(page), String(width)).toBeLessThanOrEqual(0)
    const cut = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.gate-badge')].filter((el) => el.getBoundingClientRect().right > innerWidth + 0.5 || el.scrollWidth > el.clientWidth + 1).length)
    expect(cut, String(width)).toBe(0)
  }
})

test('조직도: 직속 3실(독립 참모)과 실무 8부(총괄 비서실 직속)가 다른 섹션이고, 검수실 아래에는 내려가는 연결선이 없다', async ({ page }, info) => {
  await page.goto('/#/org')
  const tree = page.getByRole('list', { name: '전사 조직도' })
  await expect(tree.locator('.tree-caption')).toHaveText(['직속 3실 · 독립 참모 총괄 비서실 직속', '실무 8부 총괄 비서실 직속 · 검수실 산하 아님'])
  const direct = tree.getByRole('group', { name: '직속 3실 · 독립 참모 (총괄 비서실 직속)' })
  const branches = tree.getByRole('group', { name: '실무 8부 (총괄 비서실 직속)' })
  await expect(direct.locator('.direct .node > b')).toHaveText(['보안실', '검수실', '법무실'])
  await expect(branches.locator('.branches .node > b')).toHaveCount(8)
  await expect(direct.locator('.branches')).toHaveCount(0)

  const lines = await page.evaluate(() => {
    const directItems = [...document.querySelectorAll<HTMLElement>('.direct > li')]
    const after = directItems.map((li) => getComputedStyle(li, '::after').content)
    const before = directItems.map((li) => getComputedStyle(li, '::before').borderRightWidth)
    const group = document.querySelector<HTMLElement>('.direct-group')!
    const branch = document.querySelector<HTMLElement>('.branch-group')!
    const cap2 = document.querySelector<HTMLElement>('.branch-group .tree-caption')!
    const box = (el: Element) => el.getBoundingClientRect().toJSON() as DOMRect
    return {
      after,
      before,
      spineLeft: getComputedStyle(group, '::after').borderLeftWidth,
      spineTop: getComputedStyle(group, '::after').top,
      cap2Bottom: getComputedStyle(cap2).borderBottomWidth,
      directBottom: box(group).bottom,
      branchTop: box(branch).top,
      capWidth: box(cap2).width,
      groupWidth: box(group).width,
    }
  })
  // 검수실을 포함한 직속 3실 li의 ::after(아래로 내려가던 줄기)는 이제 그리지 않는다.
  expect(lines.after).toEqual(['none', 'none', 'none'])
  // 직속 3실은 이름표 아래 레일에서 곧게 내려오는 ::before만 가진다.
  for (const width of lines.before) expect(parseFloat(width)).toBeGreaterThan(0)
  // 왼쪽 세로선(직속 3실 레일 → 실무 8부 레일)과 실무 8부 레일(이름표 아래 가로선)이 있다.
  expect(parseFloat(lines.spineLeft)).toBeGreaterThan(0)
  expect(parseFloat(lines.cap2Bottom)).toBeGreaterThan(0)
  expect(lines.capWidth).toBeCloseTo(lines.groupWidth, 0)
  expect(lines.branchTop).toBeGreaterThanOrEqual(lines.directBottom)

  for (const width of WIDTHS[info.project.name as keyof typeof WIDTHS]) {
    await page.setViewportSize({ width, height: width < 768 ? 844 : 900 })
    expect(await over(page), String(width)).toBeLessThanOrEqual(0)
    await expect(tree.locator('.tree-caption').first()).toBeVisible()
  }
})

test('어사이드 설명에는 백틱 문자가 그대로 보이지 않고 Authorization 헤더만 코드 모양이다', async ({ page }) => {
  const live = (route: import('@playwright/test').Route) => route.fulfill({ json: { rev: 0, at, items: [], events: [], agents: [{ id: 'pickle', seen: at }], checks: [], acting: null, updatedAt: null, freshness: {} } })
  await page.route('**/api/live', live)
  await page.goto('/#/security')
  await logIn(page)
  await go(page, 'overview')
  await openBoardDetails(page)
  // v2.24.0: 로그인 세션이면 스스로 켜진다.
  await expect(page.getByRole('button', { name: '연결 끊기', exact: true })).toBeVisible()
  const cards = page.getByRole('list', { name: 'MCP 비서 AI' })
  await expect(cards).toBeVisible()
  await expect(cards).toContainText('Custom MCP(HTTP Header Authorization: Bearer <토큰>) 즉시 지원')
  expect(await cards.innerText()).not.toContain('`')
  await expect(cards.locator('code', { hasText: 'Authorization: Bearer <토큰>' })).toHaveCount(1)
  const group = page.getByRole('group', { name: '비서 AI 5종 연동 현황' })
  expect(await group.innerText()).not.toContain('`')
  await expect(group.locator('code', { hasText: 'Authorization: Bearer <토큰>' })).toHaveCount(1)
})
