import { fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { signSession } from '../functions/api/hq'
import App from './App'
import { TOKEN, jar, mockServer } from './test-session'

const open = (tab = '') => {
  location.hash = tab ? `#/${tab}` : ''
  return render(<App />)
}
const messages = [
  { id: 'm1', at: '2026-12-28T00:00:00Z', role: 'user', kind: 'question', text: '지난밤 보고 정리해 줘' },
  { id: 'm2', at: '2026-12-28T00:00:01Z', role: 'secretary', kind: 'reply', via: 'rule', text: '정리했습니다.' },
]
async function openChat(extra: (url: string, init?: RequestInit) => Response | undefined = () => undefined) {
  mockServer(async (url, init) => {
    const custom = extra(url, init)
    if (custom) return custom
    if (url === '/api/chat' && (!init?.method || init.method === 'GET')) return Response.json({ configured: true, messages })
    if (url === '/api/chat' && init?.method === 'POST') return Response.json({ configured: true, ok: true, instruction: false, reply: { id: 'r1', at: '2026-12-28T00:00:02Z', role: 'secretary', kind: 'reply', text: '네.' } })
    return Response.json({ configured: true, commands: [] })
  }, undefined, (url) => Response.json(url.startsWith('/api/push/') ? { configured: false, count: 0 } : { configured: true, commands: [] }))
  jar.cookie = `hq_session=${(await signSession(TOKEN, Date.now())).value}`
  open('chat')
  await screen.findByRole('list', { name: '비서실 채팅 대화' })
}
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('v2.25.2 카톡형 채팅방 미니멀 UI', () => {
  it('채팅 기본 화면: 제목은 숨기고 상단 한 줄에 미니 바·검색·안내 아이콘만 둔다', async () => {
    await openChat()
    const top = document.querySelector<HTMLElement>('.chat-top')!
    const mini = screen.getByRole('link', { name: /— 상황판 열기$/ })
    expect(mini).toHaveClass('chat-mini')
    expect(mini.parentElement).toBe(top)
    const search = within(top).getByRole('button', { name: '대화 검색' })
    const info = within(top).getByRole('button', { name: '채팅 안내' })
    expect(search).toHaveAttribute('aria-expanded', 'false')
    expect(info).toHaveAttribute('aria-expanded', 'false')
    // 제목(h2)은 화면 읽기용으로 남기고 눈에는 띄지 않는다.
    const heading = screen.getByRole('heading', { level: 2, name: '비서실 채팅' })
    expect(heading).toHaveClass('sr')
    expect(top.querySelector('.head')).toBeNull()
  })

  it('기본 화면에는 검색 바·AI 배지·기술 설명이 없다', async () => {
    await openChat()
    expect(screen.queryByRole('searchbox', { name: '대화 검색' })).toBeNull()
    expect(screen.queryByRole('search')).toBeNull()
    expect(screen.queryByRole('list', { name: '0원 AI 폴백 순서' })).toBeNull()
    expect(screen.queryByText(/대화는 서버 KV\(hq:chat\)에 최근 60건/)).toBeNull()
    expect(screen.queryByRole('region', { name: '채팅 안내' })).toBeNull()
    expect(screen.queryByText('지시로 보내기')).toBeNull()
    expect(document.querySelector('.chat-form .note')).toBeNull()
    expect(document.querySelector('.chat-form .provider-chain')).toBeNull()
  })

  it('상단 검색 아이콘은 검색 바를 접고 펴고, 안내 아이콘은 AI 배지·기술 설명을 펴고 접는다', async () => {
    await openChat()
    const search = screen.getByRole('button', { name: '대화 검색' })
    fireEvent.click(search)
    expect(search).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('searchbox', { name: '대화 검색' })).toBeVisible()
    fireEvent.click(search)
    expect(search).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('searchbox', { name: '대화 검색' })).toBeNull()

    const info = screen.getByRole('button', { name: '채팅 안내' })
    fireEvent.click(info)
    expect(info).toHaveAttribute('aria-expanded', 'true')
    const panel = screen.getByRole('region', { name: '채팅 안내' })
    expect(within(panel).getByRole('list', { name: '0원 AI 폴백 순서' }).querySelectorAll('li')).toHaveLength(4)
    expect(panel).toHaveTextContent('대화는 서버 KV(hq:chat)에 최근 60건까지 저장합니다.')
    fireEvent.click(info)
    expect(info).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('region', { name: '채팅 안내' })).toBeNull()
  })

  it('하단은 한 줄 입력창(메시지 입력...) + 보내기 + 작은 지시 토글만 두고, 안내 문구는 입력할 때만 뜬다', async () => {
    await openChat()
    const form = screen.getByRole('form', { name: '비서실 채팅 보내기' })
    const row = form.querySelector<HTMLElement>('.chat-send-row')!
    const input = within(form).getByLabelText('메시지')
    expect(input).toHaveAttribute('placeholder', '메시지 입력...')
    const send = within(form).getByRole('button', { name: '보내기' })
    expect(send).toHaveClass('chat-send')
    const toggle = within(form).getByRole('checkbox', { name: '지시로 보내기' })
    expect(row.contains(input) && row.contains(send) && row.contains(toggle)).toBe(true)
    // 화면에 보이는 라벨은 짧은 ‘지시’ 하나다(긴 ‘지시로 보내기’ 줄바꿈 라벨 없음).
    expect(within(form).getByText('지시')).toBeInTheDocument()
    expect(form.querySelector('label[for="chat-input"]')).toBeNull()
    expect(form.querySelector('.assign')).toBeNull()

    fireEvent.change(input, { target: { value: '오늘 뉴스 정리해' } })
    expect(form.querySelector('.assign')).toHaveTextContent('실행 지시로 접수돼요 · 담당: 정보부')
    fireEvent.change(input, { target: { value: '' } })
    expect(form.querySelector('.assign')).toBeNull()

    fireEvent.change(input, { target: { value: '이번 주 일정' } })
    fireEvent.click(toggle)
    expect(toggle).toBeChecked()
    expect(screen.queryByText('지시로 보내기')).toBeNull() // 짧은 ‘지시’ 라벨만 보인다
  })

  it('말풍선 영역은 남는 높이를 채우는 안팎 스크롤 상자이고, 입력창은 탭바 바로 위 하단에 고정된다', async () => {
    const { readFileSync } = (await import('node:' + 'fs')) as { readFileSync: (path: string, encoding: string) => string }
    const styles = readFileSync('src/styles.css', 'utf8')
    await openChat()
    const room = document.querySelector('.chat-room')!
    const card = screen.getByRole('region', { name: '비서실 채팅 말풍선' })
    expect(room.contains(card)).toBe(true)
    expect(room.contains(screen.getByRole('form', { name: '비서실 채팅 보내기' }))).toBe(true)
    // CSS: 방은 세로 flex 상자, 말풍선 칸은 flex:1 + overflow-y:auto, 하단 폼은 flex:none
    expect(styles).toMatch(/\.chat-room\s*\{[^}]*display:\s*flex[^}]*flex-direction:\s*column[^}]*height:\s*calc\(100dvh/)
    expect(styles).toMatch(/\.chat-room \.chat-card\s*\{[^}]*flex:\s*1 1 auto[^}]*overflow-y:\s*auto/)
    expect(styles).toMatch(/\.chat-room \.chat-form\s*\{[^}]*flex:\s*none/)
    expect(styles).toMatch(/\.chat-send\s*\{[^}]*white-space:\s*nowrap/)
  })

  it('저장소 카드 새로고침 버튼은 줄바꿈 없이 한 줄로 남는다(no-shrink)', async () => {
    const { readFileSync } = (await import('node:' + 'fs')) as { readFileSync: (path: string, encoding: string) => string }
    const styles = readFileSync('src/styles.css', 'utf8')
    const card = await import('./ReposCard')
    expect(card.default).toBeTypeOf('function')
    expect(styles).toMatch(/\.no-shrink\s*\{[^}]*flex:\s*none[^}]*white-space:\s*nowrap/)
    const source = readFileSync('src/ReposCard.tsx', 'utf8')
    expect(source).toContain('className="no-shrink"')
  })
})
