import { expect, type Page } from '@playwright/test'
import { go, logIn, test } from './fixtures'

test.beforeEach(({ page }) => page.clock.setFixedTime(new Date('2026-12-27T17:20:00+09:00')))

const WIDTHS = { desktop: [768, 1024, 1440], android: [320, 360, 390] }
const over = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
const DRIVE_ID = '1Kpqw_uZEaUKfhzuoUqdLf0znS4sN1xp8'
const NK_URL = `https://drive.google.com/file/d/${DRIVE_ID}/view`
const LONG_NOTE = `[정보부] 공개 출처 안보·정세 요약(12/25~27, 비공개·기밀 제외): ①합참의장 첫 현장점검(해병대 2사단·2함대) NLL·KAMD·KADIZ 대비태세 강조 ②미 CRS 개정판(12/23) 韓 '북한 억제'·'중국 견제' 전략적 유연성 명시 ③전작권 전환 연동 작계 수정·연합 지휘구조 논의 지속(합참·연합뉴스·뉴스핌·TV조선).`
const SEEDS = [
  { id: 'seed-private-repo', title: '공개 저장소(ai-company-hq) Private 전환 여부 결정 (P1-8)', category: '보안', dept: '보안실', impact: '높음', cost: '0원', summary: 'v2.19.0 감사 P1-8입니다.', status: '제안', createdAt: '2026-12-27T08:02:00.000Z', updatedAt: '2026-12-27T08:02:00.000Z' },
  { id: 'seed-instant-trigger', title: '비서실 채팅 → 0원 즉시 실행 트리거 확대', category: '자동화', dept: '개발부', impact: '높음', cost: '0원', summary: 'v2.20.0에서 채팅의 배포 앱 9곳 헬스 체크를 0원 서버가 바로 실행합니다.', status: '완료', createdAt: '2026-12-27T08:02:00.000Z', updatedAt: '2026-12-27T08:25:00.000Z' },
  { id: 'seed-anti-ai-video', title: '영상·음성 탈AI 제10조 체크리스트 실전 적용 및 육성 더빙 안내', category: '품질/탈AI', dept: '검수실·탈AI·자연스러움 검수팀', impact: '높음', cost: '0원', summary: '제10조 탈AI 기준을 실제 산출물 검수에 적용합니다.', status: '제안', createdAt: '2026-12-27T08:02:00.000Z', updatedAt: '2026-12-27T08:02:00.000Z' },
  { id: 'seed-aside-oauth', title: '어사이드(Aside) MCP 최종 연결 및 24시간 OAuth 자동 갱신 UX', category: '자동화', dept: '총괄 비서실', impact: '보통', cost: '0원', summary: '어사이드 Custom MCP 연결을 마치고 갱신 흐름을 안내합니다.', status: '제안', createdAt: '2026-12-27T08:02:00.000Z', updatedAt: '2026-12-27T08:02:00.000Z' },
]

const nkJob = {
  id: 'nk',
  action: 'instruct',
  at: '2026-12-27T08:02:00.000Z',
  updatedAt: '2026-12-27T08:20:00.000Z',
  status: 'done',
  text: '영상 만든거 보고해',
  division: 'media',
  tool: 'Google Flow Veo 3.1 Lite',
  ai: ['claude'],
  note: LONG_NOTE,
  artifacts: [{ title: '북한 미사일 최신 현황 브리프 (영상)', kind: 'video', url: NK_URL, mime: 'video/mp4', sizeBytes: 7846345 }],
}

test('제안·개선함: 요약 바·목록·채택 1탭 전환·새 제안 추가·부서별 모니터링이 모바일과 PC에서 넘치지 않는다', async ({ page }, info) => {
  let proposals = [...SEEDS]
  const posts: Record<string, unknown>[] = []
  await page.route('**/api/proposals', async (route) => {
    const request = route.request()
    if (request.method() === 'POST') {
      const body = request.postDataJSON() as Record<string, unknown>
      posts.push(body)
      if (body.id) proposals = proposals.map((p) => (p.id === body.id ? { ...p, status: String(body.status), updatedAt: '2026-12-27T08:30:00.000Z' } : p))
      else proposals = [...proposals, { ...SEEDS[0], id: 'new1', title: String(body.title), category: String(body.category), dept: String(body.dept), impact: String(body.impact), summary: String(body.summary), status: '제안', updatedAt: '2026-12-27T08:30:00.000Z' }]
      return route.fulfill({ json: { configured: true, ok: true, proposals } })
    }
    return route.fulfill({ json: { configured: true, proposals } })
  })
  await page.route('**/api/commands?action=instruct&limit=100', (route) =>
    route.fulfill({
      json: {
        configured: true,
        commands: [
          nkJob,
          { id: 'c2', action: 'instruct', at: '2026-12-27T07:00:00.000Z', status: 'done', text: '배포된 앱들 점검해 줘', division: 'dev', note: '[개발부] 정상' },
          { id: 'c3', action: 'instruct', at: '2026-12-27T06:00:00.000Z', status: 'queued', text: '내 근처 소주한잔 할 곳 알아봐', division: 'schedule', note: '' },
        ],
      },
    }),
  )
  await page.goto('/#/security')
  await logIn(page)
  await go(page, 'proposals')

  await expect(page.locator('main h2').first()).toHaveText('제안·개선함')
  const summary = page.getByRole('region', { name: '제안·개선함 요약' })
  await expect(summary).toContainText('제안 3 · 채택 0 · 보류 0 · 완료 1')
  const list = page.getByRole('list', { name: '제안 목록' })
  const cards = list.getByRole('listitem')
  await expect(cards).toHaveCount(4)
  await expect(list).toContainText('공개 저장소(ai-company-hq) Private 전환 여부 결정 (P1-8)')
  await expect(list).toContainText('0원')

  const first = cards.filter({ hasText: 'Private 전환 여부' })
  await first.getByRole('button', { name: '채택', exact: true }).click()
  await expect.poll(() => posts[0]).toEqual({ id: 'seed-private-repo', status: '채택' })
  await expect(first).toContainText('채택')

  const form = page.getByRole('form', { name: '새 제안 추가' })
  await page.locator('.proposal-add summary').click()
  await form.getByLabel('제안 제목').fill('일정 화면에 다음 주 교대 미리보기')
  await form.getByLabel('담당 부서').fill('일정관리부')
  await form.getByLabel('요약').fill('다음 주 근무를 한눈에 봅니다.')
  await form.getByRole('button', { name: '제안 추가' }).click()
  await expect.poll(() => posts[1]).toEqual({ title: '일정 화면에 다음 주 교대 미리보기', category: '조직', dept: '일정관리부', impact: '보통', summary: '다음 주 근무를 한눈에 봅니다.' })
  await expect(cards).toHaveCount(5)

  const monitor = page.getByRole('list', { name: '부서별 모니터링' })
  await expect(monitor.getByRole('listitem')).toHaveCount(11)
  await expect(monitor.getByRole('listitem').filter({ hasText: '영상·미디어부' })).toContainText('완료율 100% (1/1)')
  await expect(monitor.getByRole('listitem').filter({ hasText: '일정관리부' })).toContainText('완료율 0% (0/1)')
  await expect(monitor.getByRole('listitem').filter({ hasText: '보안실' })).toContainText('최근 응답 없음')

  for (const width of WIDTHS[info.project.name as keyof typeof WIDTHS]) {
    await page.setViewportSize({ width, height: 800 })
    expect(await over(page), String(width)).toBeLessThanOrEqual(0)
  }
})

test('홈 비서실 보고·CEO 명령창·비서실 채팅에서 항목을 누르면 같은 상세 창이 열리고, 결과물은 네이티브 video로만 연다', async ({ page }, info) => {
  // 작은 실제 mp4(1초·320×180·7.5KB, public/media/e2e-sample.mp4). 로컬 e2e에서도 <video>가 오류 없이 메타데이터를 읽는다.
  const SAMPLE = await (await page.request.get('/media/e2e-sample.mp4')).body()
  await page.route('**/api/artifact/media*', (route) => {
    const match = /bytes=(\d+)-(\d*)/.exec(route.request().headers()['range'] ?? '')
    if (match) {
      const start = Number(match[1])
      const end = match[2] ? Math.min(Number(match[2]), SAMPLE.length - 1) : SAMPLE.length - 1
      const chunk = SAMPLE.subarray(start, end + 1)
      return route.fulfill({
        status: 206,
        headers: { 'Content-Type': 'video/mp4', 'Content-Length': String(chunk.length), 'Content-Range': `bytes ${start}-${end}/${SAMPLE.length}`, 'Accept-Ranges': 'bytes' },
        body: chunk,
      })
    }
    return route.fulfill({ status: 200, contentType: 'video/mp4', headers: { 'Accept-Ranges': 'bytes' }, body: SAMPLE })
  })
  await page.route('**/api/commands?*', (route) => route.fulfill({ json: { configured: true, commands: [nkJob] } }))
  await page.route('**/api/chat', (route) =>
    route.fulfill({
      json: {
        configured: true,
        messages: [{ id: 'm1', at: '2026-12-27T08:10:00.000Z', role: 'secretary', kind: 'reply', via: 'instant', text: '실행 완료 · 즉시 처리 — 배포 앱 9곳 헬스 체크: 정상 9/9 · 장애 0건 (2026-12-27 17:10 KST)' }],
      },
    }),
  )
  await page.goto('/#/security')
  await logIn(page)
  await go(page, 'overview')

  const card = page.getByRole('region', { name: '최근 보고' })
  const job = card.locator('li.day-job')
  await expect(job.locator('.day-job-memo')).toHaveCount(0) // 초슬림 3줄: 메모는 줄에 넣지 않는다.
  await job.locator('.day-job-open').click()
  const detail = page.getByRole('dialog', { name: '영상 만든거 보고해' })
  await expect(detail).toBeVisible()
  await expect(detail.getByRole('list', { name: '진행 상태 타임라인' })).toContainText('1접수2026-12-27 17:02 KST')
  await expect(detail.getByRole('list', { name: '진행 상태 타임라인' })).toContainText('3완료2026-12-27 17:20 KST')
  await expect(detail.getByLabel('담당·분류')).toContainText('영상·미디어부')
  await expect(detail).toContainText('TV조선')
  expect(await detail.locator('.detail-note').evaluate((el) => el.textContent === el.textContent!.trim() && el.scrollHeight >= el.clientHeight)).toBe(true)
  await expect(detail.getByRole('button', { name: '보고 복사' })).toBeVisible()
  await expect(detail.getByRole('link', { name: '새 창 열기' })).toHaveCount(0)

  await detail.getByRole('button', { name: '영상 결과물 열기: 북한 미사일 최신 현황 브리프 (영상)' }).click()
  const viewer = page.getByRole('dialog', { name: '북한 미사일 최신 현황 브리프 (영상)' })
  await expect(viewer).toBeVisible()
  await expect(viewer.locator('iframe')).toHaveCount(0)
  const video = viewer.locator('video')
  await expect(video).toHaveAttribute('src', `/api/artifact/media?id=${DRIVE_ID}`)
  await expect(video).toHaveAttribute('poster', '/media/nk-missile-brief-20261227-poster.jpg')
  await expect(video).toHaveAttribute('controls', '')
  await expect(video).toHaveAttribute('playsinline', '')
  await expect(video).toHaveAttribute('preload', 'metadata')
  // 실제 mp4를 206으로 받아 메타데이터가 읽히고 오류가 없다.
  await expect.poll(() => video.evaluate((el: HTMLVideoElement) => el.readyState)).toBeGreaterThanOrEqual(1)
  expect(await video.evaluate((el: HTMLVideoElement) => [el.error === null, el.videoWidth > 0])).toEqual([true, true])
  await expect(viewer.getByRole('link', { name: '새 창 열기' })).toHaveAttribute('href', NK_URL)
  // 앱 안에서 차단 안내 문구나 iframe을 쓰지 않는다.
  await expect(viewer).not.toContainText('차단')
  // 결과물 창을 닫아도 상세 창은 그대로다.
  await viewer.getByRole('button', { name: '결과물 닫기' }).click()
  await expect(viewer).toHaveCount(0)
  await expect(detail).toBeVisible()
  await detail.getByRole('button', { name: '닫기', exact: true }).click()
  await expect(detail).toHaveCount(0)

  // 상세 창의 결과물 버튼은 상세 창을 닫지 않고 영상 창만 따로 연다.
  await job.locator('.day-job-open').click()
  await expect(detail).toBeVisible()
  await detail.getByRole('button', { name: '영상 결과물 열기: 북한 미사일 최신 현황 브리프 (영상)' }).click()
  await expect(viewer).toBeVisible()
  await expect(detail).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(viewer).toHaveCount(0)
  await expect(detail).toBeVisible()
  await detail.getByRole('button', { name: '닫기', exact: true }).click()
  await expect(detail).toHaveCount(0)

  // CEO 명령창: 각 항목의 전체 전문 보기 + 비서실 채팅으로 이어가기
  await page.getByRole('banner').getByRole('button', { name: '명령창 열기' }).click()
  const panel = page.getByRole('dialog', { name: 'CEO 명령창' })
  await expect(panel.getByRole('link', { name: '비서실 채팅으로 이어가기' })).toHaveAttribute('href', '#/chat')
  await panel.getByRole('button', { name: '‘영상 만든거 보고해’ 전체 전문 보기' }).click()
  await expect(page.getByRole('dialog', { name: '영상 만든거 보고해' })).toBeVisible()
  await page.getByRole('dialog', { name: '영상 만든거 보고해' }).getByRole('button', { name: '닫기', exact: true }).click()
  await panel.getByRole('link', { name: '비서실 채팅으로 이어가기' }).click()
  await expect(page.locator('main h2').first()).toHaveText('비서실 채팅')

  // 비서실 채팅 말풍선: 즉시 실행 표시와 상세 창
  const log = page.getByRole('list', { name: '비서실 채팅 대화' })
  await expect(log).toContainText('실행 완료 · 즉시 처리 · 0원 서버')
  // v2.26.2 짧은 말풍선에는 ‘전체 전문 보기’ 버튼이 없으므로 말풍선 자체를 누른다.
  await log.getByRole('article', { name: '대표 말풍선' }).first().click()
  const chatDetail = page.getByRole('dialog', { name: '영상 만든거 보고해' })
  await expect(chatDetail.locator('.detail-note')).toContainText('TV조선')
  await chatDetail.getByRole('button', { name: '닫기', exact: true }).click()
  await expect(chatDetail).toHaveCount(0)

  for (const width of WIDTHS[info.project.name as keyof typeof WIDTHS]) {
    await page.setViewportSize({ width, height: 800 })
    expect(await over(page), String(width)).toBeLessThanOrEqual(0)
  }
})

test('일정관리부 산하 대외협력·예약팀이 조직도·분배표·부 화면·명령창·채팅 분류에 반영된다', async ({ page }) => {
  const posts: unknown[] = []
  let sent = false
  await page.route('**/api/chat', (route) => {
    if (route.request().method() === 'POST') {
      posts.push(route.request().postDataJSON())
      sent = true
      return route.fulfill({ json: { configured: true, ok: true, instruction: true, reply: { id: 'r1', at: '2026-12-27T08:20:00.000Z', role: 'secretary', kind: 'instruct', text: '지시 접수됨 · 일정관리부 · 대외협력·예약팀 · 15분 자동 수거 대기' } } })
    }
    return route.fulfill({
      json: {
        configured: true,
        messages: sent
          ? [
              { id: 'u1', at: '2026-12-27T08:20:00.000Z', role: 'user', kind: 'question', text: '내 근처 소주한잔 할 곳 알아봐' },
              { id: 'r1', at: '2026-12-27T08:20:00.000Z', role: 'secretary', kind: 'instruct', text: '지시 접수됨 · 일정관리부 · 대외협력·예약팀 · 15분 자동 수거 대기' },
            ]
          : [],
      },
    })
  })
  await page.goto('/#/org')
  const tree = page.getByRole('list', { name: '전사 조직도' })
  for (const team of ['캘린더 통합팀', '대외협력·예약팀', '건강관리팀']) await expect(tree.getByRole('link', { name: '일정관리부, 화면 열기' }).locator('..')).toContainText(team)
  const dispatch = page.getByRole('table', { name: '전 부서 업무 분배표' })
  for (const text of ['일정관리부 (산하 캘린더 통합팀 · 대외협력·예약팀)', '예약/문의/식당/소주/맛집/병원/배송/주문', '외부 최종 발송/예약 확정은 대표 승인']) await expect(dispatch).toContainText(text)

  await go(page, 'schedule')
  const head = page.getByRole('heading', { level: 2, name: '일정관리부' }).locator('..')
  await expect(head).toContainText('산하 대외협력·예약팀')
  await page.getByRole('button', { name: '대외협력·예약팀', exact: true }).click()
  const panel = page.getByRole('region', { name: '대외협력·예약팀 실무 패널' })
  await expect(panel).toContainText('식당·병원·모임 예약 · 장소 탐색 · 문의/민원 초안 · 주문/배송 추적 · 외부 연락 준비 전담')
  await expect(panel).toContainText('전화 발신 · 돈 결제 · 외부 최종 발송/예약 확정은 RULES 제4조 무조건 CEO 선승인')
  await panel.getByRole('button', { name: '장소 탐색 지시' }).click()
  await expect(page.getByLabel('화면 명령 또는 업무 지시')).toHaveValue('근처 저녁 식당 찾아서 예약 문의 문구 초안 만들어 줘 ')
  await page.keyboard.press('Escape')

  // 명령창 미리보기
  await page.getByRole('banner').getByRole('button', { name: '명령창 열기' }).click()
  await page.getByLabel('화면 명령 또는 업무 지시').fill('내 근처 소주한잔 할 곳 알아봐')
  await expect(page.locator('#command-assign')).toHaveText('담당: 일정관리부 · 대외협력·예약팀 · 도구: Google·NAVER·TimeTree(Wonderful 3) 3중 캘린더 통합 + 스케줄 자동화')
  await page.keyboard.press('Escape')

  // 비서실 채팅 미리보기와 전송
  await page.goto('/#/security')
  await logIn(page)
  await go(page, 'chat')
  const input = page.getByLabel('메시지', { exact: true })
  await input.fill('내 근처 소주한잔 할 곳 알아봐')
  await expect(page.locator('.chat-form .assign')).toContainText('실행 지시로 접수돼요 · 담당: 일정관리부 · 대외협력·예약팀')
  await page.getByRole('button', { name: '보내기' }).click()
  await expect.poll(() => posts.length).toBe(1)
  expect(posts[0]).toEqual({ text: '내 근처 소주한잔 할 곳 알아봐' })
  await expect(page.getByRole('list', { name: '비서실 채팅 대화' })).toContainText('지시 접수됨 · 일정관리부 · 대외협력·예약팀 · 15분 자동 수거 대기')
})

test('배포 앱 헬스 체크 채팅은 즉시 실행 결과 말풍선을 보여 준다(가짜 서버)', async ({ page }) => {
  let sent = false
  await page.route('**/api/chat', (route) => {
    if (route.request().method() === 'POST') {
      const body = route.request().postDataJSON() as { text: string }
      expect(body.text).toBe('배포된 앱들 오류나 장애 있는지 점검해 줘')
      sent = true
      return route.fulfill({
        json: {
          configured: true,
          ok: true,
          instruction: false,
          instant: true,
          reply: { id: 'r1', at: '2026-12-27T08:20:00.000Z', role: 'secretary', kind: 'reply', via: 'instant', text: '실행 완료 · 즉시 처리 — 배포 앱 9곳 헬스 체크: 정상 9/9 · 장애 0건 (2026-12-27 17:20 KST)' },
        },
      })
    }
    return route.fulfill({
      json: {
        configured: true,
        messages: sent
          ? [
              { id: 'u1', at: '2026-12-27T08:20:00.000Z', role: 'user', kind: 'question', text: '배포된 앱들 오류나 장애 있는지 점검해 줘' },
              { id: 'r1', at: '2026-12-27T08:20:00.000Z', role: 'secretary', kind: 'reply', via: 'instant', text: '실행 완료 · 즉시 처리 — 배포 앱 9곳 헬스 체크: 정상 9/9 · 장애 0건 (2026-12-27 17:20 KST)' },
            ]
          : [],
      },
    })
  })
  await page.goto('/#/security')
  await logIn(page)
  await go(page, 'chat')
  await page.getByLabel('메시지', { exact: true }).fill('배포된 앱들 오류나 장애 있는지 점검해 줘')
  await page.getByRole('button', { name: '보내기' }).click()
  const log = page.getByRole('list', { name: '비서실 채팅 대화' })
  await expect(log).toContainText('실행 완료 · 즉시 처리 — 배포 앱 9곳 헬스 체크: 정상 9/9 · 장애 0건 (2026-12-27 17:20 KST)')
  await expect(log).toContainText('실행 완료 · 즉시 처리 · 0원 서버')
})
