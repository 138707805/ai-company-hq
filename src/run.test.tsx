import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import type { Command } from './commands'
import { loadState, parseImport, saveKey, type State } from './storage'

const SESSION = 'https://claude.ai/code/session_test'
const command = (id: string, text: string, more: Partial<Command> = {}): Command => ({ id, at: '2027-01-04T00:00:00.000Z', text, division: 'dev', done: false, ...more })
const calls: { path: string; body: unknown }[] = []
let answer: () => Response | Promise<Response>

beforeEach(() => {
  calls.length = 0
  answer = () => Response.json({ configured: true, ok: true, url: SESSION })
  vi.stubGlobal('fetch', async (path: string, init?: RequestInit) => {
    if (path !== '/api/run') return Response.json({ configured: true, ok: true, state: null })
    calls.push({ path, body: JSON.parse(String(init!.body)) })
    return answer()
  })
})

/** KV에 연결하고 명령창을 연다. */
async function openPanel(mode: State['mode'], commands: Command[]) {
  saveKey('mode', mode)
  saveKey('commands', commands)
  location.hash = '#/security'
  render(<App />)
  fireEvent.click(screen.getByRole('button', { name: '연결 확인' }))
  await screen.findByText('KV 연결됨')
  fireEvent.click(screen.getByRole('button', { name: /명령창 열기/ }))
  return within(screen.getByRole('dialog', { name: 'CEO 명령창' }))
}
const RUN = '‘버그 고쳐줘’ 클로드로 실행'

describe('클로드로 실행', () => {
  it('누르면 지시를 한 번 보내고, 받은 링크를 지시에 저장한다', async () => {
    const panel = await openPanel('claude', [command('1', '버그 고쳐줘', { projectId: 'ironfront' })])
    const button = panel.getByRole('button', { name: RUN })
    fireEvent.click(button)
    fireEvent.click(button)
    expect(await panel.findByRole('link', { name: '‘버그 고쳐줘’ Claude 작업 열기(새 탭)' })).toHaveAttribute('href', SESSION)
    expect(panel.queryByRole('button', { name: RUN })).toBeNull()
    expect(calls).toEqual([{ path: '/api/run', body: { id: '1', text: '버그 고쳐줘', projectId: 'ironfront' } }])
    expect(loadState().state.commands).toMatchObject([{ id: '1', run: SESSION }])
  })

  it('피클 총괄 모드, CEO HQ 지시, 완료한 지시에는 버튼이 없다', async () => {
    const panel = await openPanel('claude', [command('1', '화면 고쳐줘', { projectId: 'ceo-hq' }), command('2', '끝난 일', { done: true }), command('3', '버그 고쳐줘')])
    expect(panel.getAllByRole('button', { name: /클로드로 실행/ })).toHaveLength(1)
    fireEvent.click(panel.getByRole('button', { name: '명령창 닫기' }))
    fireEvent.click(screen.getByRole('link', { name: '개요' }))
    fireEvent.click(await screen.findByRole('radio', { name: /피클 총괄 모드/ }))
    fireEvent.click(screen.getByRole('button', { name: /명령창 열기/ }))
    expect(screen.queryByRole('button', { name: /클로드로 실행/ })).toBeNull()
    expect(screen.queryByText(/Anthropic에 보내/)).toBeNull()
  })

  it('실패하면 까닭을 알리고, 버튼을 남기고, 명령창을 닫아도 볼 수 있다', async () => {
    answer = () => Response.json({ error: 'run_refused', status: 429 }, { status: 502 })
    const panel = await openPanel('duet', [command('1', '버그 고쳐줘')])
    fireEvent.click(panel.getByRole('button', { name: RUN }))
    expect(await panel.findByText(/거절했습니다\(429\)/)).toBeVisible()
    expect(panel.getByRole('button', { name: RUN })).toBeVisible()
    fireEvent.click(panel.getByRole('button', { name: '명령창 닫기' }))
    expect(screen.getByRole('alert')).toHaveTextContent(/거절했습니다\(429\)/)
    expect(loadState().state.commands![0]).not.toHaveProperty('run')
  })

  it('기다리는 동안 남긴 지시를 잃지 않는다', async () => {
    let finish!: (r: Response) => void
    answer = () => new Promise((resolve) => (finish = resolve))
    const panel = await openPanel('claude', [command('1', '버그 고쳐줘')])
    fireEvent.click(panel.getByRole('button', { name: RUN }))
    fireEvent.change(panel.getByLabelText('화면 명령 또는 업무 지시'), { target: { value: '제안서 초안 써줘' } })
    fireEvent.click(panel.getByRole('button', { name: '실행' }))
    await panel.findByText('제안서 초안 써줘')
    finish(Response.json({ configured: true, ok: true, url: SESSION }))
    await waitFor(() => expect(loadState().state.commands).toMatchObject([{ id: '1', run: SESSION }, { text: '제안서 초안 써줘' }]))
  })

  it('가져온 파일의 링크는 claude.ai만 받는다', () => {
    const file = (run: string) => JSON.stringify({ app: 'ai-company-hq', schemaVersion: 1, data: { ...loadState().state, commands: [command('1', '일', { run })] } })
    expect(parseImport(file(SESSION)).commands![0].run).toBe(SESSION)
    for (const bad of ['javascript:alert(1)', 'https://claude.ai.evil.example/', 'http://claude.ai/code']) expect(() => parseImport(file(bad))).toThrow('commands')
  })
})
