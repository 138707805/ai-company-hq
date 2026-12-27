import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { signSession } from '../functions/api/hq'
import { AIS, ASSISTANTS, MCP_AIS, MCP_PATH, TASK_AIS, aiName, guide, isAi, isAssistant, isMcpAi, mcpGuide } from './agents'
import App from './App'
import { saveKey } from './storage'
import { LIVE_PREF } from './useLive'
import { TOKEN, jar, mockServer } from './test-session'

const at = '2026-12-27T05:00:00.000Z'
const open = (tab = 'overview') => {
  location.hash = `#/${tab}`
  return render(<App />)
}
async function openSigned(tab = 'overview') {
  jar.cookie = `hq_session=${(await signSession(TOKEN, Date.now())).value}`
  return open(tab)
}
const live = () => within(screen.getByRole('region', { name: '실시간 현황' }))
const mcpList = () => live().getByRole('list', { name: 'MCP 비서 AI' })
const rankList = () => live().getByRole('list', { name: '연결할 AI' })
afterEach(() => vi.unstubAllGlobals())

function liveServer(agents: { id: string; seen: string | null }[], commands: object[] = []) {
  localStorage.setItem(LIVE_PREF, '1')
  return mockServer(
    async (url) => {
      if (url === '/api/live') return Response.json({ rev: 0, items: [], at, events: [], agents, checks: [], acting: null })
      if (url === '/api/agent/key') return Response.json({ ok: true, code: 'a'.repeat(64) })
      return Response.json({ configured: true, commands })
    },
    undefined,
    (url) => Response.json(url.startsWith('/api/push/') ? { configured: true, count: 0 } : { configured: true, commands }),
  )
}

describe('비서 AI 5종', () => {
  it('서열 3종은 그대로 두고, 어사이드·GPT 닷츠는 MCP로만 더한다', () => {
    expect(AIS.map((a) => a.id)).toEqual(['pickle', 'claude', 'muse'])
    expect(MCP_AIS.map((a) => a.id)).toEqual(['aside', 'dots'])
    expect(ASSISTANTS.map((a) => a.name)).toEqual(['피클', '클로드 듀엣', '뮤즈', '어사이드', 'GPT 닷츠'])
    expect(ASSISTANTS.map((a) => a.title)).toEqual(['피클 총괄 비서실', '클로드 듀엣 (Claude Duet)', '뮤즈 (Muse)', '어사이드 (Aside)', 'GPT 닷츠 (ChatGPT Dots)'])
    expect(TASK_AIS.map((a) => a.id)).toEqual(['pickle', 'claude', 'muse', 'aside', 'dots', 'gemini'])
    expect(aiName('aside')).toBe('어사이드')
    expect(aiName('dots')).toBe('GPT 닷츠')
    expect([isAi('aside'), isMcpAi('aside'), isAssistant('aside'), isAssistant('gemini'), isAi('dots'), isMcpAi('pickle')]).toEqual([false, true, true, false, false, false])
    expect(MCP_PATH).toBe('/mcp')
  })

  it('MCP 안내문에는 주소와 도구 3개만 있고, 연결 키는 들어가지 않는다. 기존 서열 3종 안내문은 그대로다', () => {
    const text = mcpGuide('https://hq.example', 'aside')
    for (const part of ['https://hq.example/mcp', 'Authorization: Bearer <MCP 키>', 'hq_list_commands', 'hq_get_status', 'hq_submit_report', '어사이드 (Aside)', '삭제·결제·외부 발송·전화·설정 변경 도구는 없어']) expect(text).toContain(part)
    expect(mcpGuide('https://hq.example', 'dots')).toContain('GPT 닷츠 (ChatGPT Dots)')
    const old = guide('https://hq.example')
    expect(old).toContain('/api/agent/work')
    expect(old).toContain('1순위 피클 → 2순위 클로드 듀엣 → 3순위 뮤즈')
    expect(old).not.toContain('/mcp')
  })
})

describe('AI 연결: 어사이드·GPT 닷츠 카드', () => {
  it('두 카드는 연결 전에는 연동 준비됨 (미연결)로만 보이고, MCP URL과 연결 절차를 적으며, 주소를 복사한다', async () => {
    const copied: string[] = []
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (text: string) => void copied.push(text) } })
    liveServer([{ id: 'pickle', seen: at }, { id: 'claude', seen: null }])
    await openSigned()
    await waitFor(() => expect(screen.getByRole('list', { name: 'MCP 비서 AI' })).toBeVisible())
    expect(rankList().querySelectorAll(':scope > li')).toHaveLength(3)
    const rows = mcpList().querySelectorAll(':scope > li')
    expect(rows).toHaveLength(2)
    expect(rows[0]).toHaveTextContent('MCP 어사이드 (Aside) 연동 준비됨 (미연결)')
    expect(rows[1]).toHaveTextContent('MCP GPT 닷츠 (ChatGPT Dots) 연동 준비됨 (미연결)')
    const url = `${location.origin}/mcp`
    for (const row of rows) {
      expect(row).toHaveTextContent(`MCP URL: ${url}`)
      expect(row).toHaveTextContent('연결 절차:')
      expect(row).toHaveTextContent('Authorization: Bearer <MCP 키>')
    }
    expect(rows[0]).toHaveTextContent('Authorization: Bearer <토큰>')
    expect(rows[1]).toHaveTextContent(/OAuth 2\.1 \+ PKCE 지원/)
    expect(mcpList()).not.toHaveTextContent('MCP 연결됨')

    fireEvent.click(within(rows[0] as HTMLElement).getByRole('button', { name: '어사이드 MCP URL 복사' }))
    await waitFor(() => expect(copied).toEqual([url]))
    expect(screen.getByText('MCP URL을 복사했습니다.')).toBeVisible()
  })

  it('실제로 MCP 키로 접속한 기록(seen)이 있을 때만 MCP 연결됨으로 바뀐다', async () => {
    liveServer([{ id: 'pickle', seen: at }, { id: 'aside', seen: at }])
    await openSigned()
    await waitFor(() => expect(mcpList()).toHaveTextContent('어사이드 (Aside) MCP 연결됨'))
    const rows = mcpList().querySelectorAll(':scope > li')
    expect(rows[0]).toHaveTextContent('MCP 연결됨')
    expect(rows[0]).not.toHaveTextContent('연동 준비됨 (미연결)')
    expect(rows[0]).toHaveTextContent(/마지막 접속 2026-12-27 14:00 KST/)
    expect(rows[1]).toHaveTextContent('연동 준비됨 (미연결)')
  })

  it('MCP 키 만들기는 한 번만 보여 주는 키를 띄우고, 저장소에 남기지 않으며, 안내문에 키를 넣지 않는다', async () => {
    const copied: string[] = []
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (text: string) => void copied.push(text) } })
    const server = liveServer([{ id: 'pickle', seen: at }])
    await openSigned()
    await waitFor(() => expect(mcpList()).toBeVisible())
    fireEvent.click(within(mcpList()).getByRole('button', { name: '어사이드 MCP 키 만들기' }))
    const box = await screen.findByLabelText<HTMLInputElement>('어사이드 MCP 키')
    expect(box.value).toBe('a'.repeat(64))
    const call = server.mock.calls.find(([url]) => url === '/api/agent/key')
    expect(JSON.parse(String(call?.[1]?.body))).toEqual({ ai: 'aside', on: true })
    expect(JSON.stringify({ ...localStorage })).not.toContain('a'.repeat(64))
    expect(screen.getByText(/지금 한 번만 보입니다.*Authorization: Bearer 값에 넣고/)).toBeVisible()

    fireEvent.click(screen.getByRole('button', { name: '안내문 복사' }))
    await waitFor(() => expect(copied).toHaveLength(1))
    expect(copied[0]).toContain(`${location.origin}/mcp`)
    expect(copied[0]).toContain('어사이드 (Aside)')
    expect(copied[0]).not.toContain('a'.repeat(64))
    fireEvent.click(screen.getByRole('button', { name: '키 복사' }))
    await waitFor(() => expect(copied).toEqual([copied[0], 'a'.repeat(64)]))
    fireEvent.click(screen.getByRole('button', { name: '닫기' }))
    expect(screen.queryByLabelText('어사이드 MCP 키')).toBeNull()
  })

  it('어사이드·GPT 닷츠를 맡긴 지시는 업무 게시판에 그 이름과 대기·보고 상태로 보인다', async () => {
    saveKey('commands', [{ id: 'c1', at, text: '해외 소식 정리', division: 'intel', done: false, ai: ['aside', 'dots'] }] as never)
    liveServer([{ id: 'pickle', seen: at }], [{ id: 'c1', action: 'instruct', at, text: '해외 소식 정리', division: 'intel', status: 'queued', ai: ['aside', 'dots'] }])
    await openSigned()
    await waitFor(() => expect(screen.getByRole('list', { name: '‘해외 소식 정리’ 결과' })).toBeVisible())
    expect(screen.getByRole('list', { name: '‘해외 소식 정리’ 결과' })).toHaveTextContent(/^어사이드 대기.*GPT 닷츠 대기$/)
  })
})

describe('권한대행 설정과 CEO 명령창', () => {
  it('권한대행 설정에 비서 AI 5종 연동 현황을 정직하게 적는다', async () => {
    mockServer(undefined, undefined, (url) => Response.json(url.startsWith('/api/push/') ? { configured: true, count: 0 } : { configured: true, commands: [] }))
    await openSigned()
    const group = screen.getByRole('group', { name: '비서 AI 5종 연동 현황' })
    const items = within(group).getByRole('list', { name: '비서 AI 5종' }).querySelectorAll(':scope > li')
    expect(items).toHaveLength(5)
    expect(items[0]).toHaveTextContent('1순위 피클 총괄 비서실 실시간 자동 연동')
    expect(items[1]).toHaveTextContent('2순위 클로드 듀엣 (Claude Duet) 수동 연결 코드')
    expect(items[2]).toHaveTextContent('3순위 뮤즈 (Muse) 수동 연결 코드')
    expect(items[3]).toHaveTextContent('4순위 GPT 닷츠 (ChatGPT Dots)')
    expect(items[3]).toHaveTextContent('MCP OAuth')
    expect(items[3]).toHaveTextContent('연동 준비됨 (미연결)')
    expect(items[3]).toHaveTextContent('OAuth 2.1 + PKCE 지원')
    expect(items[4]).toHaveTextContent('MCP · 서열 밖 어사이드 (Aside)')
    expect(items[4]).toHaveTextContent('연동 준비됨 (미연결)')
    expect(group).toHaveTextContent(`MCP 주소 ${location.origin}/mcp`)
    expect(group).not.toHaveTextContent('연결됨')
  })

  it('CEO 명령창의 맡길 AI에 5종과 Gemini가 있고, 고른 AI가 지시에 저장된다', async () => {
    mockServer(undefined, undefined, (url) => Response.json(url.startsWith('/api/push/') ? { configured: true, count: 0 } : { configured: true, commands: [] }))
    await openSigned()
    fireEvent.click(within(screen.getByRole('banner')).getByRole('button', { name: '명령창 열기' }))
    const panel = await screen.findByRole('dialog', { name: 'CEO 명령창' })
    const boxes = within(panel).getAllByRole('checkbox').filter((b) => b.closest('.command-ai'))
    expect(boxes.map((b) => b.closest('label')!.textContent?.trim())).toEqual(['피클', '클로드 듀엣', '뮤즈', '어사이드', 'GPT 닷츠', 'Gemini'])
    fireEvent.click(within(panel).getByRole('checkbox', { name: '어사이드' }))
    fireEvent.click(within(panel).getByRole('checkbox', { name: 'GPT 닷츠' }))
    fireEvent.change(within(panel).getByLabelText('화면 명령 또는 업무 지시'), { target: { value: '해외 소식 정리해 줘' } })
    fireEvent.click(within(panel).getByRole('button', { name: '실행' }))
    await waitFor(() => expect(panel.querySelector('.command-log')).toHaveTextContent('해외 소식 정리해 줘'))
    const { loadState } = await import('./storage')
    expect(loadState().state.commands!.at(-1)!.ai).toEqual(['aside', 'dots'])
    expect(panel.querySelector('.command-log')).toHaveTextContent('어사이드')
    expect(panel.querySelector('.command-log')).toHaveTextContent('GPT 닷츠')
    expect(panel).toHaveTextContent(/어사이드·GPT 닷츠는 MCP로 연결한 뒤에 가져가며, 연결 전에는 ‘연동 준비됨 \(미연결\)’/)
  })
})
