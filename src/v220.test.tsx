import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { signSession } from '../functions/api/hq'
import App from './App'
import { isDirectVideo, videoStream } from './artifact'
import { timelineOf } from './CommandDetail'
import { assignLabel, assigneeName, classify } from './commands'
import { CALENDAR_TEAM, RESERVATION_TEAM, UNITS } from './data'
import { DISPATCH, DISPATCH_TITLE } from './dispatch'
import { SEED_PROPOSALS, type Proposal } from './proposals'
import { TOKEN, jar, mockServer } from './test-session'
import { LIVE_PREF } from './useLive'

const at = '2026-12-27T08:02:00.000Z'
const DRIVE_ID = '1Kpqw_uZEaUKfhzuoUqdLf0znS4sN1xp8'
const NK_URL = `https://drive.google.com/file/d/${DRIVE_ID}/view`
const open = (tab = 'overview') => {
  location.hash = `#/${tab}`
  return render(<App />)
}
async function openSigned(tab = 'overview') {
  jar.cookie = `hq_session=${(await signSession(TOKEN, Date.now())).value}`
  return open(tab)
}
afterEach(() => vi.unstubAllGlobals())

const LONG_NOTE = `[영상·미디어부] ${'공개 출처 브리핑 보고가 길게 이어집니다. '.repeat(6)}끝까지 읽어야 하는 보고입니다.`
const nkArtifact = { title: '북한 미사일 최신 현황 브리프 (영상)', kind: 'video', url: NK_URL, mime: 'video/mp4', sizeBytes: 7846345 }
const nkCommand = {
  id: 'nk',
  at,
  updatedAt: '2026-12-27T08:20:00.000Z',
  action: 'instruct',
  status: 'done',
  text: '영상 만든거 보고해',
  division: 'media',
  tool: 'Google Flow Veo 3.1 Lite',
  ai: ['claude', 'muse'],
  note: LONG_NOTE,
  artifacts: [nkArtifact],
}

describe('v2.20.0 모바일 영상 차단 근본 수리 — 허용 목록 스트림', () => {
  it('기존 Drive 영상 결과물은 같은 사이트 스트림 주소로 재생되고, 목록 밖 Drive 영상은 iframe을 쓰지 않는다', () => {
    expect(videoStream({ url: NK_URL })).toBe(`/api/artifact/media?id=${DRIVE_ID}`)
    expect(isDirectVideo({ url: NK_URL, mime: 'video/mp4' })).toBe(true)
    expect(isDirectVideo({ url: 'https://drive.google.com/file/d/other/view', mime: 'video/mp4' })).toBe(false)
    expect(videoStream({ url: 'https://drive.google.com/file/d/other/view' })).toBeNull()
  })
})

describe('v2.20.0 일정관리부 산하 대외협력·예약팀', () => {
  it('예약·문의·식당·소주·맛집·병원·배송·주문은 일정관리부 · 대외협력·예약팀으로 분류된다', () => {
    expect(classify('내 근처 소주한잔 할 곳 알아봐')).toBe('schedule')
    expect(assigneeName('schedule', '내 근처 소주한잔 할 곳 알아봐')).toBe('일정관리부 · 대외협력·예약팀')
    for (const word of ['예약', '문의', '식당', '소주', '맛집', '병원', '배송', '주문']) {
      expect(classify(word), word).toBe('schedule')
      expect(RESERVATION_TEAM.keywords).toContain(word)
    }
    expect(RESERVATION_TEAM.role).toContain('예약')
    expect(RESERVATION_TEAM.role).toContain('주문/배송 추적')
    expect(RESERVATION_TEAM.gate).toContain('CEO 선승인')
    expect(assignLabel(null)).toBe('자동 분류 대기')
    expect(assigneeName('media', '영상 만들어')).toBe('영상·미디어부')
  })

  it('조직도·업무 분배표·일정관리부 화면·명령창에 산하 팀이 보인다', async () => {
    open('org')
    const tree = screen.getByRole('list', { name: '전사 조직도' })
    const schedule = within(tree).getByRole('link', { name: '일정관리부, 화면 열기' }).parentElement!
    for (const team of [CALENDAR_TEAM.name, '대외협력·예약팀', '건강관리팀']) expect(schedule).toHaveTextContent(team) // 산하 팀은 알약 칩으로 따로 적는다
    const dispatch = screen.getByRole('table', { name: DISPATCH_TITLE })
    expect(dispatch).toHaveTextContent('일정관리부 (산하 캘린더 통합팀 · 대외협력·예약팀)')
    for (const word of ['예약', '문의', '식당', '소주', '맛집', '병원', '배송', '주문']) expect(DISPATCH.find((d) => d.unit === 'schedule')!.keywords).toContain(word)
    expect(UNITS.find((u) => u.id === 'schedule')!.parts).toContain(RESERVATION_TEAM.name)

    location.hash = '#/schedule'
    render(<App />)
    const head = screen.getByRole('heading', { level: 2, name: '일정관리부' }).parentElement!
    expect(head).toHaveTextContent('산하 캘린더 통합팀')
    expect(head).toHaveTextContent(`산하 ${RESERVATION_TEAM.name}`)
    fireEvent.click(screen.getByRole('button', { name: RESERVATION_TEAM.name }))
    const panel = screen.getByRole('region', { name: `${RESERVATION_TEAM.name} 실무 패널` })
    expect(panel).toHaveTextContent('식당·병원·모임 예약 · 장소 탐색 · 문의/민원 초안 · 주문/배송 추적 · 외부 연락 준비 전담')
    expect(panel).toHaveTextContent('전화 발신 · 돈 결제 · 외부 최종 발송/예약 확정은 RULES 제4조 무조건 CEO 선승인')
    fireEvent.click(screen.getByRole('button', { name: '장소 탐색 지시' }))
    expect(screen.getByLabelText('화면 명령 또는 업무 지시')).toHaveValue('근처 저녁 식당 찾아서 예약 문의 문구 초안 만들어 줘 ')
  })

  it('명령창·채팅은 대외협력·예약팀 담당을 미리 보여 준다', () => {
    open('overview')
    fireEvent.click(within(screen.getByRole('banner')).getByRole('button', { name: '명령창 열기' }))
    fireEvent.change(screen.getByLabelText('화면 명령 또는 업무 지시'), { target: { value: '내 근처 소주한잔 할 곳 알아봐' } })
    expect(screen.getByText(/담당:/)).toHaveTextContent('담당: 일정관리부 · 대외협력·예약팀')
  })
})

describe('v2.20.0 진행 타임라인·상세 창', () => {
  it('① 접수 → ② 진행 → ③ 완료/보류를 상태에 맞춰 만든다', () => {
    const created = '2026-12-27T08:00:00.000Z'
    const updated = '2026-12-27T08:20:00.000Z'
    expect(timelineOf({ at: created, status: 'queued' }).map((s) => [s.label, s.state, s.at ?? null])).toEqual([
      ['접수', 'done', created],
      ['진행', 'wait', null],
      ['완료', 'wait', null],
    ])
    expect(timelineOf({ at: created, status: 'running', updatedAt: updated }).map((s) => [s.label, s.state, s.at ?? null])).toEqual([
      ['접수', 'done', created],
      ['진행', 'active', updated],
      ['완료', 'active', null],
    ])
    expect(timelineOf({ at: created, status: 'done', updatedAt: updated }).map((s) => [s.label, s.state, s.at])).toEqual([
      ['접수', 'done', created],
      ['진행', 'done', updated],
      ['완료', 'done', updated],
    ])
    expect(timelineOf({ at: created, status: 'blocked', updatedAt: updated })[2]).toMatchObject({ label: '보류', state: 'done', at: updated })
  })

  it('홈 비서실 보고 항목을 누르면 진행 타임라인·담당·잘림 없는 전문·복사·결과물이 열리고, 결과물 버튼은 영상 창만 따로 연다', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    mockServer(
      undefined,
      undefined,
      (url) => (url.startsWith('/api/push/') ? Response.json({ configured: true, count: 0 }) : Response.json({ configured: true, commands: [nkCommand] })),
    )
    await openSigned('overview')
    const list = await screen.findByRole('list', { name: '최근 처리 결과' })
    const item = list.querySelector<HTMLElement>('li.day-job')!
    // 상황판의 최근 보고는 제목 한 줄만 적고, 누르면 공통 상세 창이 접두까지 포함한 보고 전문을 보여 준다.
    expect(item.querySelector('.day-job-text')!.textContent).toBe('영상 만든거 보고해')
    expect(item.querySelector('.day-job-memo')).toBeNull()
    fireEvent.click(item.querySelector('.day-job-open')!)

    const dialog = await screen.findByRole('dialog', { name: '영상 만든거 보고해' })
    const timeline = within(dialog).getByRole('list', { name: '진행 상태 타임라인' })
    expect([...timeline.querySelectorAll('li')].map((li) => li.textContent)).toEqual([
      '1접수2026-12-27 17:02 KST',
      '2진행2026-12-27 17:20 KST',
      '3완료2026-12-27 17:20 KST',
    ])
    expect(within(dialog).getByLabelText('담당·분류')).toHaveTextContent('영상·미디어부')
    expect(within(dialog).getByLabelText('담당·분류')).toHaveTextContent('Google Flow Veo 3.1 Lite')
    expect(within(dialog).getByLabelText('담당·분류')).toHaveTextContent('클로드 듀엣')
    expect(within(dialog).getByLabelText('담당·분류')).toHaveTextContent('뮤즈')
    // 결과 보고 전문이 잘리지 않고 그대로 들어 있다.
    const note = dialog.querySelector('.detail-note')!
    expect(note.textContent).toBe(LONG_NOTE)
    expect(note.textContent!.length).toBeGreaterThan(120)

    fireEvent.click(within(dialog).getByRole('button', { name: '보고 복사' }))
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(LONG_NOTE))
    expect(await within(dialog).findByText('보고를 복사했습니다.')).toBeVisible()

    // 결과물 버튼은 상세 창 위에 영상 미리보기만 따로 연다(상세가 겹쳐 새로 열리지 않는다).
    fireEvent.click(within(dialog).getByRole('button', { name: `영상 결과물 열기: ${nkArtifact.title}` }))
    const videoDialog = await screen.findByRole('dialog', { name: nkArtifact.title })
    expect(videoDialog.querySelector('iframe')).toBeNull()
    expect(videoDialog.querySelector('video')!.getAttribute('src')).toBe(`/api/artifact/media?id=${DRIVE_ID}`)
    expect(screen.getAllByRole('dialog')).toHaveLength(2)
    fireEvent.click(within(videoDialog).getByRole('button', { name: '결과물 닫기' }))
    await waitFor(() => expect(screen.getAllByRole('dialog')).toHaveLength(1))

    fireEvent.click(within(dialog).getByRole('button', { name: '비서실 채팅으로 이어가기' }))
    await waitFor(() => expect(screen.getByRole('heading', { level: 2, name: '비서실 채팅' })).toBeVisible())
    await waitFor(() => expect(location.hash).toBe('#/chat'))
  })

  it('CEO 명령창의 각 항목에서 전체 전문 보기를 열고, 비서실 채팅으로 이어가는 동선이 있다', async () => {
    mockServer(async (url) => Response.json({ configured: true, commands: url.includes('limit=100') ? [nkCommand] : [] }))
    await openSigned('security')
    fireEvent.click(within(screen.getByRole('banner')).getByRole('button', { name: '명령창 열기' }))
    const panel = await screen.findByRole('dialog', { name: 'CEO 명령창' })
    await within(panel).findByText('영상 만든거 보고해')
    expect(within(panel).getByRole('link', { name: '비서실 채팅으로 이어가기' })).toHaveAttribute('href', '#/chat')
    fireEvent.click(within(panel).getByRole('button', { name: `‘영상 만든거 보고해’ 전체 전문 보기` }))
    const detail = await screen.findByRole('dialog', { name: '영상 만든거 보고해' })
    expect(within(detail).getByRole('list', { name: '진행 상태 타임라인' })).toBeVisible()
    expect(detail.querySelector('.detail-note')!.textContent).toBe(LONG_NOTE)
    fireEvent.click(within(detail).getByRole('button', { name: '닫기' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: '영상 만든거 보고해' })).toBeNull())
    expect(panel).toBeVisible()
  })

  it('비서실 채팅의 지시·보고 말풍선도 누르면 같은 상세 창을 연다', async () => {
    mockServer(
      async (url) =>
        url === '/api/chat'
          ? Response.json({ configured: true, messages: [{ id: 'm1', at, role: 'secretary', kind: 'reply', via: 'instant', text: '실행 완료 · 즉시 처리 — 배포 앱 9곳 헬스 체크: 정상 9/9 · 장애 0건' }] })
          : Response.json({ configured: true, commands: [nkCommand] }),
    )
    await openSigned('chat')
    const log = await screen.findByRole('list', { name: '비서실 채팅 대화' })
    await within(log).findByText('실행 완료 · 즉시 처리 — 배포 앱 9곳 헬스 체크: 정상 9/9 · 장애 0건')
    expect(log).toHaveTextContent('실행 완료 · 즉시 처리 · 0원 서버')
    // v2.26.2 짧은 말풍선에는 ‘전체 전문 보기’ 버튼이 없으므로 말풍선 자체를 누른다.
    fireEvent.click(within(log).getByRole('article', { name: '대표 말풍선' }))
    const detail = await screen.findByRole('dialog', { name: '영상 만든거 보고해' })
    expect(detail.querySelector('.detail-note')!.textContent).toBe(LONG_NOTE)
    fireEvent.click(within(detail).getByRole('button', { name: '닫기' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    // 채팅 말풍선 안의 결과물 버튼은 상세를 열지 않고 영상 창만 연다.
    fireEvent.click(within(log).getByRole('button', { name: `영상 결과물 열기: ${nkArtifact.title}` }))
    expect(await screen.findByRole('dialog', { name: nkArtifact.title })).toBeVisible()
    expect(screen.queryByRole('dialog', { name: '영상 만든거 보고해' })).toBeNull()
  })
})

describe('v2.20.0 제안·개선함 + 모니터링', () => {
  it('로그인하지 않았으면 로그인 폼만 두고 서버를 부르지 않는다', () => {
    const server = mockServer()
    open('proposals')
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('제안·개선함')
    expect(screen.getByRole('form', { name: '제안·개선함 로그인' })).toBeVisible()
    expect(server).not.toHaveBeenCalled()
  })

  it('로그인하면 제안 요약·목록·상태 1탭 전환·새 제안 추가·부서별 모니터링을 보여 준다', async () => {
    let proposals = [...SEED_PROPOSALS]
    const posts: Record<string, unknown>[] = []
    mockServer(
      async (url, init) => {
        if (url === '/api/proposals' && init?.method === 'POST') {
          const body = JSON.parse(String(init.body)) as Record<string, unknown>
          posts.push(body)
          if (body.id) proposals = proposals.map((p) => (p.id === body.id ? { ...p, status: body.status as Proposal['status'], updatedAt: '2026-12-27T09:00:00.000Z' } : p))
          else proposals = [...proposals, { id: 'new1', title: String(body.title), category: body.category, dept: body.dept, impact: body.impact, cost: '0원', summary: body.summary, status: '제안', createdAt: '2026-12-27T09:00:00.000Z', updatedAt: '2026-12-27T09:00:00.000Z' } as Proposal]
          return Response.json({ configured: true, ok: true, proposals, counts: { 제안: 0, 채택: 0, 보류: 0, 완료: 0 }, summary: '' })
        }
        if (url === '/api/proposals') return Response.json({ configured: true, proposals, counts: { 제안: 3, 채택: 0, 보류: 0, 완료: 1 }, summary: '제안 3 · 채택 0 · 보류 0 · 완료 1' })
        if (url.startsWith('/api/commands')) return Response.json({ configured: true, commands: [nkCommand] })
        return Response.json({ configured: true })
      },
    )
    await openSigned('proposals')
    const summary = await screen.findByRole('region', { name: '제안·개선함 요약' })
    await waitFor(() => expect(summary).toHaveTextContent('제안 3 · 채택 0 · 보류 0 · 완료 1'))
    const list = await screen.findByRole('list', { name: '제안 목록' })
    expect(within(list).getAllByRole('listitem')).toHaveLength(4)
    expect(list).toHaveTextContent('공개 저장소(ai-company-hq) Private 전환 여부 결정 (P1-8)')
    expect(list).toHaveTextContent('비서실 채팅 → 0원 즉시 실행 트리거 확대')
    expect(list).toHaveTextContent('어사이드(Aside) MCP 최종 연결 및 24시간 OAuth 자동 갱신 UX')
    expect(list).toHaveTextContent('0원')

    // 상태 1탭 전환
    const card = within(list).getByText('공개 저장소(ai-company-hq) Private 전환 여부 결정 (P1-8)').closest('li')!
    fireEvent.click(within(card).getByRole('button', { name: '채택' }))
    await waitFor(() => expect(posts[0]).toEqual({ id: 'seed-private-repo', status: '채택' }))
    await waitFor(() => expect(within(list).getByText('공개 저장소(ai-company-hq) Private 전환 여부 결정 (P1-8)').closest('li')).toHaveTextContent('채택'))

    // 새 제안 추가
    const form = screen.getByRole('form', { name: '새 제안 추가' })
    fireEvent.change(within(form).getByLabelText('제안 제목'), { target: { value: '다음 주 교대 미리보기' } })
    fireEvent.change(within(form).getByLabelText('분류'), { target: { value: '조직' } })
    fireEvent.change(within(form).getByLabelText('담당 부서'), { target: { value: '일정관리부' } })
    fireEvent.change(within(form).getByLabelText('요약'), { target: { value: '다음 주 근무를 한눈에 봅니다.' } })
    fireEvent.click(within(form).getByRole('button', { name: '제안 추가' }))
    await waitFor(() => expect(posts[1]).toEqual({ title: '다음 주 교대 미리보기', category: '조직', dept: '일정관리부', impact: '보통', summary: '다음 주 근무를 한눈에 봅니다.' }))
    await waitFor(() => expect(within(screen.getByRole('list', { name: '제안 목록' })).getAllByRole('listitem')).toHaveLength(5))

    // 부서별 가동률·최근 응답 상태 (11개 부서·실)
    const monitor = screen.getByRole('list', { name: '부서별 모니터링' })
    expect(within(monitor).getAllByRole('listitem')).toHaveLength(11)
    const media = within(monitor).getByText('영상·미디어부').closest('li')!
    expect(media).toHaveTextContent('완료율 100% (1/1)')
    expect(media).toHaveTextContent('최근 응답: 완료 · 2026-12-27 17:02')
    expect(within(monitor).getByText('개발부').closest('li')!).toHaveTextContent('최근 응답 없음')
  })
})

describe('v2.20.0 실시간 연결과 무관한 기본 화면', () => {
  it('기존 실시간 연결 의사 기억은 그대로다', () => {
    expect(LIVE_PREF).toBe('ceo-hq.live.v1')
  })
})
