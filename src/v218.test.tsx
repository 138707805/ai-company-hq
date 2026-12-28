import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { signSession } from '../functions/api/hq'
import { MCP_AIS } from './agents'
import App from './App'
import { APPROVAL_NOTICE, chatBubbles, chatMessages, instructAck, isInstruction, riskyIntent, type ChatMessage } from './chat'
import { TRACK2_GATE, contestGate, gateFor, gateList } from './gates'
import { pickupEtaLine } from './pickup'
import { TOKEN, jar, mockServer } from './test-session'
import { LIVE_PREF } from './useLive'

const at = '2026-12-27T05:00:00.000Z'
const open = (tab = 'overview') => {
  location.hash = `#/${tab}`
  return render(<App />)
}
async function openSigned(tab = 'chat') {
  jar.cookie = `hq_session=${(await signSession(TOKEN, Date.now())).value}`
  return open(tab)
}
const driveArtifact = { title: '북한 미사일 최신 현황 브리프 (영상)', kind: 'video', url: 'https://drive.google.com/file/d/1Kpqw_uZEaUKfhzuoUqdLf0znS4sN1xp8/view', sizeBytes: 7_500_000 }
const commands = [
  { id: 'nk', at: '2026-12-27T05:10:15.574Z', updatedAt: '2026-12-27T05:10:15.574Z', action: 'instruct', status: 'done', text: '북한 미사일 영상만들어와. 최신 현황 보고로', division: 'media', note: '[총괄 비서실 · 협업: 정보부 × 영상·미디어부] 합참: 올해 탄도미사일 21회', artifacts: [driveArtifact] },
  { id: 'queued', at: '2026-12-27T04:00:00Z', action: 'instruct', status: 'queued', text: '공모전 제안서 마감 점검해 줘', division: 'contest' },
  { id: 'blocked', at: '2026-12-27T03:00:00Z', updatedAt: '2026-12-27T03:30:00Z', action: 'instruct', status: 'blocked', text: '계약서 검토해 줘', division: 'legal', note: '[법무실] 대표 확인이 필요합니다' },
]
const messages: ChatMessage[] = [
  { id: 'm1', at: '2026-12-27T06:00:00Z', role: 'user', kind: 'question', text: '권한 대행 모드를 켜면 어떻게 되는가?' },
  { id: 'm2', at: '2026-12-27T06:00:01Z', role: 'secretary', kind: 'reply', via: 'rule', text: '규칙 기반 요약입니다(Workers AI 미사용). 지시 대기 1건입니다.' },
  { id: 'm4', at: '2026-12-27T04:00:00Z', role: 'secretary', kind: 'instruct', commandId: 'queued', text: instructAck('contest') },
]
afterEach(() => vi.unstubAllGlobals())

function chatServer(extra: (url: string, init?: RequestInit) => Response | undefined = () => undefined) {
  return mockServer(async (url, init) => {
    const custom = extra(url, init)
    if (custom) return custom
    if (url === '/api/chat' && (!init?.method || init.method === 'GET')) return Response.json({ configured: true, messages })
    if (url === '/api/commands?action=instruct&limit=60') return Response.json({ configured: true, commands })
    return Response.json({ configured: true, commands: [] })
  })
}

const log = () => screen.getByRole('list', { name: '비서실 채팅 대화' })
/** 말풍선만 센다. 말풍선 안 결과물 목록의 li는 빼고. */
const rows = () => [...log().querySelectorAll<HTMLElement>(':scope > li.chat-row')]

describe('비서실 채팅 규칙', () => {
  it('실행 말투만 지시로 보고, 질문이나 지난 일을 묻는 말은 지시로 보지 않는다', () => {
    for (const text of ['공모전 제안서 마감 점검해 줘', '북한 미사일 영상만들어와. 최신 현황 보고로', '오늘 뉴스 정리해', '버그 찾아서 고쳐', '회의록 보고해', '파일 조사해']) expect(isInstruction(text), text).toBe(true)
    for (const text of ['권한 대행 모드를 켜면 어떻게 되는가?', '비서어플도 채팅으로 바로바로 얘기하고 보고받으면 어떨까?', '대회 출전도 알아서 하고 최종 승인본만 가져오나', '오늘 뭐 했어?', '그거 만들었어?', '안녕', '', '지금 어때?']) expect(isInstruction(text), text).toBe(false)
  })

  it('결제·전화·외부 발송·삭제·최종 제출은 위험한 의도로 잡는다', () => {
    for (const text of ['카드 결제해 줘', '전화 걸어 줘', '메일 보내 줘', '파일 삭제해', '공모전 최종 제출해', '유튜브에 업로드해']) expect(riskyIntent(text), text).toBe(true)
    for (const text of ['공모전 제안서 마감 점검해 줘', '승인 대기 뭐 있어?', '오늘 일정 정리해']) expect(riskyIntent(text), text).toBe(false)
    expect(APPROVAL_NOTICE).toContain('승인 필요')
    expect(instructAck('contest')).toBe('지시 접수됨 · 공모전·전략부 · 15분 자동 수거 대기')
    expect(instructAck(null)).toBe('지시 접수됨 · 자동 분류 대기 · 15분 자동 수거 대기')
    expect(instructAck('schedule', '내 근처 소주한잔 할 곳 알아봐')).toBe('지시 접수됨 · 일정관리부 · 대외협력·예약팀 · 15분 자동 수거 대기')
  })

  it('지시와 대화를 시간순 말풍선으로 합치고, 같은 지시에서 나온 대화는 건너뛴다', () => {
    const now = Date.parse('2026-12-28T05:05:00.000Z') // KST 14:05 → 다음 수거 14:14 (약 9분 후)
    const bubbles = chatBubbles(commands as never, messages, now)
    const ack = [instructAck('contest'), pickupEtaLine(now)].join('\n')
    expect(bubbles.map((b) => [b.side, b.kind, b.text])).toEqual([
      ['right', 'question', '계약서 검토해 줘'],
      ['left', 'report', '대표 확인이 필요합니다'],
      ['right', 'question', '공모전 제안서 마감 점검해 줘'],
      ['left', 'instruct', ack],
      ['right', 'question', '북한 미사일 영상만들어와. 최신 현황 보고로'],
      ['left', 'report', '합참: 올해 탄도미사일 21회'],
      ['right', 'question', '권한 대행 모드를 켜면 어떻게 되는가?'],
      ['left', 'reply', '규칙 기반 요약입니다(Workers AI 미사용). 지시 대기 1건입니다.'],
    ])
    const nk = bubbles.find((b) => b.key === 'c-nk-s')!
    expect(nk).toMatchObject({ status: '완료', sender: '총괄 비서실 · 협업: 정보부 × 영상·미디어부', department: '영상·미디어부', artifacts: [driveArtifact] })
    expect(bubbles.find((b) => b.key === 'c-queued-s')).toMatchObject({ kind: 'instruct', status: '대기', text: ack })
    expect(bubbles.find((b) => b.key === 'c-blocked-s')).toMatchObject({ status: '보류 · 승인 필요', sender: '법무실' })
    expect(bubbles.find((b) => b.key === 'm-m2')).toMatchObject({ via: 'rule', sender: '총괄 비서실' })
    expect(bubbles.some((b) => b.key === 'm-queue-d')).toBe(false)
  })

  it('대화 기록은 형식이 맞는 것만 고르고 최근 60건만 남긴다', () => {
    const many = Array.from({ length: 65 }, (_, i) => ({ id: `m${i}`, at, role: 'user', kind: 'question', text: `질문 ${i}` }))
    const kept = chatMessages([...many, null, { id: 'x' }, { ...many[0], id: 'bad', role: 'system' }, { ...many[0], id: 'long', text: '가'.repeat(2001) }])
    expect(kept).toHaveLength(60)
    expect([kept[0].text, kept.at(-1)!.text]).toEqual(['질문 5', '질문 64'])
    expect(chatMessages('nope')).toEqual([])
  })
})

describe('비서실 채팅 화면', () => {
  it('로그인하지 않았으면 로그인 폼만 두고 서버를 부르지 않는다', () => {
    const server = mockServer()
    open('chat')
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('비서실 채팅')
    expect(screen.getByRole('form', { name: '비서실 채팅 로그인' })).toBeVisible()
    expect(screen.queryByRole('list', { name: '비서실 채팅 대화' })).toBeNull()
    expect(server).not.toHaveBeenCalled()
  })

  it('로그인했으면 지시와 대화를 말풍선으로 보여 주고, 결과물을 말풍선 안에서 앱 창으로 연다', async () => {
    chatServer()
    await openSigned('chat')
    await waitFor(() => expect(screen.getByRole('list', { name: '비서실 채팅 대화' })).toBeVisible())
    expect(rows()).toHaveLength(8)
    expect(rows()[0]).toHaveTextContent('대표')
    expect(rows()[0]).toHaveTextContent('계약서 검토해 줘')
    expect(rows()[1]).toHaveTextContent('법무실')
    expect(rows()[1]).toHaveTextContent('보류 · 승인 필요')
    expect(rows()[3]).toHaveTextContent('지시 접수됨 · 공모전·전략부 · 15분 자동 수거 대기')
    const nk = rows()[5]
    expect(nk).toHaveTextContent('총괄 비서실 · 협업: 정보부 × 영상·미디어부')
    expect(nk).toHaveTextContent('완료')
    expect(nk).toHaveTextContent('합참: 올해 탄도미사일 21회')

    fireEvent.click(within(nk).getByRole('button', { name: '영상 결과물 열기: 북한 미사일 최신 현황 브리프 (영상)' }))
    const dialog = await screen.findByRole('dialog', { name: '북한 미사일 최신 현황 브리프 (영상)' })
    expect(dialog.querySelector('.artifact-frame')).toBeNull()
    const streamVideo = dialog.querySelector('video')!
    expect(streamVideo.getAttribute('src')).toBe('/api/artifact/media?id=1Kpqw_uZEaUKfhzuoUqdLf0znS4sN1xp8')
    expect(streamVideo.getAttribute('poster')).toBe('/media/nk-missile-brief-20261227-poster.jpg')
    expect(streamVideo.hasAttribute('controls')).toBe(true)
    expect(streamVideo.hasAttribute('playsinline')).toBe(true)
    expect(within(dialog).getByRole('link', { name: '새 창 열기' })).toHaveAttribute('href', driveArtifact.url)
    expect(dialog).toHaveTextContent('7.2 MB')
    fireEvent.click(within(dialog).getByRole('button', { name: '결과물 닫기' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('질문은 그대로 보내고, 지시로 보내기를 켜면 instruct:true로 보낸다. 위험한 말은 승인 안내를 미리 보여 준다', async () => {
    const posts: unknown[] = []
    chatServer((url, init) => {
      if (url === '/api/chat' && init?.method === 'POST') {
        posts.push(JSON.parse(String(init.body)))
        return Response.json({ configured: true, ok: true, instruction: false, reply: { id: 'r1', at, role: 'secretary', kind: 'reply', text: '네, 확인했습니다.' } })
      }
      return undefined
    })
    await openSigned('chat')
    await waitFor(() => expect(screen.getByRole('list', { name: '비서실 채팅 대화' })).toBeVisible())
    const input = screen.getByLabelText('메시지')
    const hint = () => screen.getByText(/질문으로 바로 답해요|실행 지시로 접수돼요|승인 필요 · 결제|보류로 접수돼요/)
    fireEvent.change(input, { target: { value: '오늘 일정 어때?' } })
    expect(hint()).toHaveTextContent('질문으로 바로 답해요')
    fireEvent.click(screen.getByRole('button', { name: '보내기' }))
    await waitFor(() => expect(posts).toEqual([{ text: '오늘 일정 어때?' }]))
    await waitFor(() => expect(input).toHaveValue(''))

    fireEvent.change(input, { target: { value: '오늘 뉴스 정리해' } })
    expect(hint()).toHaveTextContent('실행 지시로 접수돼요 · 담당: 정보부')
    fireEvent.click(screen.getByRole('checkbox', { name: '지시로 보내기' }))
    fireEvent.change(input, { target: { value: '이번 주 일정' } })
    expect(hint()).toHaveTextContent('실행 지시로 접수돼요')
    fireEvent.click(screen.getByRole('button', { name: '보내기' }))
    await waitFor(() => expect(posts).toHaveLength(2))
    expect(posts[1]).toEqual({ text: '이번 주 일정', instruct: true })

    fireEvent.change(input, { target: { value: '카드 결제해 줘' } })
    expect(hint()).toHaveTextContent('보류로 접수돼요') // 지시로 보내기를 켠 채
    fireEvent.change(input, { target: { value: '결제 내역 어때?' } })
    fireEvent.click(screen.getByRole('checkbox', { name: '지시로 보내기' }))
    if (screen.getByRole<HTMLInputElement>('checkbox', { name: '지시로 보내기' }).checked) fireEvent.click(screen.getByRole('checkbox', { name: '지시로 보내기' }))
    expect(hint()).toHaveTextContent(APPROVAL_NOTICE)
  })
})

describe('공모전 최종 승인 게이트 배지', () => {
  it('0원·온라인, 소속기관 승인 필수·자동 제출 금지, 유료 불가, 마감 임박 대리제출 대상을 태그로 가른다', () => {
    expect(contestGate({ tags: ['0원', '승인 필요'] })).toEqual({ freeOnline: true, workApproval: true, paidBlocked: false, proxyTarget: false })
    expect(contestGate({ tags: ['0원', '재제출 가능'] })).toEqual({ freeOnline: true, workApproval: false, paidBlocked: false, proxyTarget: true })
    expect(contestGate({ tags: [] })).toEqual({ freeOnline: false, workApproval: false, paidBlocked: true, proxyTarget: false })
    expect(gateList(contestGate({ tags: [] })).map((g) => g.label)).toEqual(['유료 불가'])
    expect(gateList(TRACK2_GATE).map((g) => g.label)).toEqual(['0원 · 온라인', '소속기관 승인 필수 · 자동 제출 금지'])
    expect(gateFor('orbit-scientist', [])).toBe(TRACK2_GATE)
    expect(gateFor('cell-scientist-v3', [{ id: 'cell-scientist', tags: ['0원', '승인 필요'] }])?.workApproval).toBe(true)
    expect(gateFor('lovefruit-ab', [{ id: 'cell-scientist', tags: ['0원'] }])).toBeNull()
    expect(gateFor(undefined, [])).toBeNull()
  })

  it('공모전 화면의 카드와 수상 목록에서 Track 2(Cell-Scientist·Orbit-Scientist)는 소속기관 승인 필수·자동 제출 금지로 보인다', () => {
    const { unmount } = open('contests')
    const card = (name: string) => screen.getByRole('checkbox', { name: `${name} 완료` }).closest('li')!
    const gatesOf = (scope: HTMLElement, label: string) => within(within(scope).getByRole('group', { name: label })).getAllByText(/./).map((el) => el.textContent)
    expect(gatesOf(card('Cell-Scientist 사전제안서'), 'Cell-Scientist 사전제안서 승인 게이트')).toEqual(['0원 · 온라인', '소속기관 승인 필수 · 자동 제출 금지'])
    expect(gatesOf(card('상주시 대표축제'), '상주시 대표축제 승인 게이트')).toEqual(['0원 · 온라인', '소속기관 승인 필수 · 자동 제출 금지'])
    expect(gatesOf(card('대성 AI 광고'), '대성 AI 광고 승인 게이트')).toEqual(['0원 · 온라인', '소속기관 승인 필수 · 자동 제출 금지'])
    expect(gatesOf(card('GenRank 동네 호명부'), 'GenRank 동네 호명부 승인 게이트')).toEqual(['0원 · 온라인', '마감 임박 대리제출 대상'])
    const portfolio = screen.getByRole('region', { name: '포트폴리오 수상 기대값' })
    const row = (name: string) => within(portfolio).getByText(name, { selector: 'b' }).closest('li')!
    expect(gatesOf(row('Orbit-Scientist'), 'Orbit-Scientist 승인 게이트')).toEqual(['0원 · 온라인', '소속기관 승인 필수 · 자동 제출 금지'])
    expect(gatesOf(row('Cell-Scientist v3'), 'Cell-Scientist v3 승인 게이트')).toEqual(['0원 · 온라인', '소속기관 승인 필수 · 자동 제출 금지'])
    // 유료·온라인 여부를 모르는 공모전(태그 없음)에는 유료 불가 배지만 붙는다.
    unmount()
    localStorage.setItem('ai-company-hq:v1:contests', JSON.stringify({ items: [{ id: 'user-1', name: '직접 더한 대회', deadline: '2027-02-05T10:00', tags: [], memo: '' }], done: [], removed: [] }))
    open('contests')
    expect(gatesOf(screen.getByRole('checkbox', { name: '직접 더한 대회 완료' }).closest('li')!, '직접 더한 대회 승인 게이트')).toEqual(['유료 불가'])
  })

  it('검수실의 CEO 결재(승인 대기) 카드와 프로젝트 보드의 검수·승인 대기 카드에도 같은 배지가 붙는다', () => {
    const { unmount } = open('qa')
    const article = (name: string) => screen.getByRole('article', { name })
    expect(within(within(article('Cell-Scientist v3 폴리싱')).getByRole('group', { name: 'Cell-Scientist v3 폴리싱 승인 게이트' })).getAllByText(/./).map((e) => e.textContent)).toEqual(['0원 · 온라인', '소속기관 승인 필수 · 자동 제출 금지'])
    expect(within(within(article('Orbit-Scientist 폴리싱')).getByRole('group', { name: 'Orbit-Scientist 폴리싱 승인 게이트' })).getAllByText(/./).map((e) => e.textContent)).toEqual(['0원 · 온라인', '소속기관 승인 필수 · 자동 제출 금지'])
    expect(within(article('《윤초》 v2 1차')).queryByRole('group', { name: /승인 게이트/ })).toBeNull()
    unmount()

    open('projects')
    const project = (name: string) => screen.getByRole('article', { name })
    for (const name of ['Cell-Scientist', '대성 AI 광고 4편', '상주시 대표축제 HWPX']) expect(within(project(name)).getByRole('group', { name: `${name} 승인 게이트` }), name).toHaveTextContent('소속기관 승인 필수 · 자동 제출 금지')
    expect(within(project('IRONFRONT')).queryByRole('group', { name: /승인 게이트/ })).toBeNull() // 가동 중인 프로젝트에는 붙지 않는다.
  })
})

describe('어사이드 설명의 백틱 정리와 조직도 계통', () => {
  it('어사이드 설명에는 백틱 문자가 없고, Authorization 헤더만 코드 모양으로 보여 준다', async () => {
    expect(MCP_AIS[0].note).not.toContain('`')
    expect(MCP_AIS[1].note).not.toContain('`')
    localStorage.setItem(LIVE_PREF, '1')
    mockServer(
      async (url) => {
        if (url === '/api/live') return Response.json({ rev: 0, items: [], at, events: [], agents: [{ id: 'pickle', seen: at }], checks: [], acting: null })
        return Response.json({ configured: true, commands: [] })
      },
      undefined,
      (url) => Response.json(url.startsWith('/api/push/') ? { configured: true, count: 0 } : { configured: true, commands: [] }),
    )
    await openSigned('overview')
    const cards = await screen.findByRole('list', { name: 'MCP 비서 AI' })
    expect(cards.textContent).not.toContain('`')
    const codes = [...cards.querySelectorAll('code')].map((c) => c.textContent)
    expect(codes.filter((c) => c === 'Authorization: Bearer <토큰>')).toHaveLength(1)
    expect(cards).toHaveTextContent('Custom MCP(HTTP Header Authorization: Bearer <토큰>) 즉시 지원')
    const group = screen.getByRole('group', { name: '비서 AI 5종 연동 현황' })
    expect(group.textContent).not.toContain('`')
    expect([...group.querySelectorAll('code')].map((c) => c.textContent)).toContain('Authorization: Bearer <토큰>')
  })

  it('조직도는 직속 3실(독립 참모)과 실무 8부(총괄 비서실 직속)를 서로 다른 섹션으로 나눈다', () => {
    open('org')
    const tree = screen.getByRole('list', { name: '전사 조직도' })
    const captions = [...tree.querySelectorAll('.tree-caption')].map((c) => c.textContent)
    expect(captions).toEqual(['직속 3실 · 독립 참모 총괄 비서실 직속', '실무 8부 총괄 비서실 직속 · 검수실 산하 아님'])
    const direct = within(tree).getByRole('group', { name: '직속 3실 · 독립 참모 (총괄 비서실 직속)' })
    const branches = within(tree).getByRole('group', { name: '실무 8부 (총괄 비서실 직속)' })
    expect(direct.contains(branches)).toBe(false)
    expect([...direct.querySelectorAll('.direct .node > b')].map((b) => b.textContent)).toEqual(['보안실', '검수실', '법무실'])
    expect([...branches.querySelectorAll('.branches .node > b')].map((b) => b.textContent)).toEqual(['개발부', '공모전·전략부', '영상·미디어부', '커리어·학습부', '정보부', '일정관리부', '비용관리부', '실익관리부'])
    // 8부는 검수실 칸의 형제가 아니라 별도 섹션의 목록이다.
    expect(direct.querySelector('.branches')).toBeNull()
  })
})
