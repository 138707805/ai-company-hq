import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { onRequest, type Env } from '../functions/api/hq'
import App from './App'
import type { Command } from './commands'
import { loadState, saveKey } from './storage'

const TOKEN = 'test-token'
const T = Date.now()
const iso = (minutes: number) => new Date(T + minutes * 60_000).toISOString()
const local = (id: string, text: string, minutes: number, more: Partial<Command> = {}): Command => ({ id, at: iso(minutes), text, division: 'dev', done: false, ...more })
const sent = (id: string, text: string, minutes: number, more: object = {}) => ({ id, at: iso(minutes), action: 'instruct', text, ...more })
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
const panel = () => within(screen.getByRole('dialog', { name: 'CEO 명령창' }))
const row = (text: string) => panel().getByText(text).closest('li')!
const badge = (text: string) => within(row(text)).queryByRole('img')?.getAttribute('aria-label')

let store: Map<string, string>
let env: Env
let ip = 0
let calls: { method: string; path: string; auth: string | null }[]
/** 응답을 보내기 전에 부른다. 던지면 끊긴 연결이 된다. */
let before: (path: string) => unknown
const commands = () => JSON.parse(store.get('hq:commands') ?? '[]')
const put = (...items: object[]) => store.set('hq:commands', JSON.stringify(items))
const reads = () => calls.filter((c) => c.path === '/api/commands?limit=100')

/** 실제 서버 처리기를 메모리 KV에 붙인다. */
beforeEach(() => {
  store = new Map()
  env = { CEO_TOKEN: TOKEN, HQ_KV: { get: async (key) => store.get(key) ?? null, put: async (key, value) => void store.set(key, value) } }
  calls = []
  before = () => {}
  ip++
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
    const headers = new Headers(init?.headers)
    calls.push({ method: init?.method ?? 'GET', path: String(url), auth: headers.get('Authorization') })
    await before(String(url))
    headers.set('CF-Connecting-IP', `198.51.100.${ip}`)
    return onRequest({ request: new Request(`https://hq.example${url}`, { method: init?.method, headers, body: init?.body }), env })
  })
})

async function connect() {
  location.hash = '#/security'
  render(<App />)
  fireEvent.change(screen.getByLabelText(/CEO 토큰/), { target: { value: TOKEN } })
  click('지금 동기화')
  await screen.findByText('KV 연결됨')
  calls = []
}
function say(text: string) {
  fireEvent.change(screen.getByLabelText('화면 명령 또는 업무 지시'), { target: { value: text } })
  click('실행')
}

describe('연결했을 때', () => {
  it('열면 토큰으로 한 번 읽어, 지시마다 처리 상태와 메모를 보여 준다', async () => {
    saveKey('commands', [local('1', '예전 지시', -50), local('2', '하는 일', -40, { remoteId: 'b' }), local('3', '끝난 일', -30, { remoteId: 'c' }), local('4', '막힌 일', -20, { remoteId: 'd' }), local('5', '서버에 없는 일', -10)])
    put(sent('a', '예전 지시', -50), sent('b', '하는 일', -40, { status: 'running', note: '초안 작성 중' }), sent('c', '끝난 일', -30, { status: 'done' }), sent('d', '막힌 일', -20, { status: 'blocked', note: '<b>승인</b> 필요' }), { id: 'e', at: iso(-5), action: 'approve', name: '승인 기록' })
    await connect()
    click('명령창 열기')
    await waitFor(() => expect(badge('하는 일')).toBe('처리 상태: 진행 중'))
    expect(calls).toEqual([{ method: 'GET', path: '/api/commands?limit=100', auth: `Bearer ${TOKEN}` }])
    expect(['예전 지시', '하는 일', '끝난 일', '막힌 일', '서버에 없는 일'].map(badge)).toEqual(['처리 상태: 대기', '처리 상태: 진행 중', '처리 상태: 완료', '처리 상태: 보류', undefined])
    expect(['예전 지시', '하는 일', '끝난 일', '막힌 일'].map((t) => within(row(t)).getByRole('img').className)).toEqual(['badge wait', 'badge review', 'badge on', 'badge warn'])
    expect(row('하는 일')).toHaveTextContent('초안 작성 중')
    expect(row('막힌 일')).toHaveTextContent('<b>승인</b> 필요') // 태그로 그리지 않는다.
    expect(panel().getAllByRole('listitem')).toHaveLength(5)
    expect(panel().getByText(/15분 이내 자동 수거 · 대기\/진행\/완료 상태가 여기에 반영됩니다/)).toBeVisible()
    expect(JSON.stringify([{ ...localStorage }]) + screen.getByRole('dialog').outerHTML).not.toContain(TOKEN)
  })

  it('다른 기기에서 보낸 지시는 시각 순서에 맞춰 읽기만 하는 줄로 보여 준다', async () => {
    saveKey('commands', [local('1', '여기서 보낸 일', -30, { remoteId: 'a' })])
    put(sent('z', '더 예전 일', -60, { status: 'cancelled' }), sent('a', '여기서 보낸 일', -30), sent('b', '폰에서 보낸 일', -10, { status: 'running', note: '메모' }))
    await connect()
    click('명령창 열기')
    await panel().findByText('폰에서 보낸 일')
    expect(panel().getAllByRole('listitem').map((li) => li.querySelector('span')!.textContent)).toEqual(['폰에서 보낸 일', '여기서 보낸 일', '더 예전 일'])
    expect(row('폰에서 보낸 일')).toHaveTextContent(/KST 진행 중 서버 기록메모$/)
    expect(within(row('폰에서 보낸 일')).queryAllByRole('checkbox')).toEqual([])
    expect(within(row('폰에서 보낸 일')).queryAllByRole('button')).toEqual([])
    expect(badge('더 예전 일')).toBe('처리 상태: 대기(cancelled)')
    expect(panel().getByRole('heading', { name: '업무 지시 3' })).toBeVisible()
    expect(loadState().state.commands).toHaveLength(1)
  })

  it('보낸 지시에 서버의 id를 기억하고, 상태를 다시 읽어 바로 보여 준다', async () => {
    await connect()
    click('명령창 열기')
    await waitFor(() => expect(reads()).toHaveLength(1))
    say('보고서 다듬어 줘')
    await waitFor(() => expect(badge('보고서 다듬어 줘')).toBe('처리 상태: 대기'))
    expect(reads()).toHaveLength(2)
    expect(loadState().state.commands).toMatchObject([{ text: '보고서 다듬어 줘', remoteId: commands()[0].id }])
    expect(panel().getAllByRole('listitem')).toHaveLength(1)

    // 감시기가 상태를 바꾸면 새로고침 버튼으로 받는다.
    const { id } = commands()[0]
    const changed = await onRequest({ request: new Request('https://hq.example/api/command/status', { method: 'POST', headers: { Authorization: `Bearer ${TOKEN}` }, body: JSON.stringify({ id, status: 'done', note: '링크를 남겼어요' }) }), env })
    expect(changed.status).toBe(200)
    expect(badge('보고서 다듬어 줘')).toBe('처리 상태: 대기')
    const { length } = history
    click('상태 새로고침')
    await waitFor(() => expect(badge('보고서 다듬어 줘')).toBe('처리 상태: 완료'))
    expect(row('보고서 다듬어 줘')).toHaveTextContent('링크를 남겼어요')
    expect(history.length).toBe(length)
  })

  it('답을 기다리는 동안 지운 지시를 되살리지 않는다', async () => {
    await connect()
    click('명령창 열기')
    let go = () => {}
    before = (path) => path === '/api/command' && new Promise<void>((resolve) => (go = resolve))
    say('첫 지시')
    click('‘첫 지시’ 삭제')
    click('확인')
    expect(loadState().state.commands).toEqual([])
    go()
    await screen.findByText(/KV에도 기록했어요/)
    await panel().findByText('첫 지시') // 서버에는 남아 있어 읽기만 하는 줄로 보인다.
    expect(loadState().state.commands).toEqual([])
  })

  it('읽지 못하면 알리지 않고 보던 상태를 그대로 둔다', async () => {
    saveKey('commands', [local('1', '하는 일', -1, { remoteId: 'a' })])
    put(sent('a', '하는 일', -1, { status: 'running' }))
    await connect()
    click('명령창 열기')
    await waitFor(() => expect(badge('하는 일')).toBe('처리 상태: 진행 중'))
    for (const fail of [() => Promise.reject(new TypeError('failed')), () => void (env.CEO_TOKEN = 'changed'), () => void (env.HQ_KV = undefined)]) {
      before = fail
      const { length } = calls
      click('상태 새로고침')
      await waitFor(() => expect(calls).toHaveLength(length + 1))
      await new Promise((resolve) => setTimeout(resolve, 20))
      expect(badge('하는 일')).toBe('처리 상태: 진행 중')
      expect(screen.queryByRole('alert')?.textContent ?? '').toBe('')
    }
  })

  it('늦게 온 예전 답이 새 상태를 덮지 않는다', async () => {
    saveKey('commands', [local('1', '하는 일', -1, { remoteId: 'a' })])
    put(sent('a', '하는 일', -1))
    await connect()
    let release = () => {}
    vi.mocked(fetch).mockImplementationOnce(() => new Promise((resolve) => (release = () => resolve(Response.json({ configured: true, commands: [sent('a', '하는 일', -1, { status: 'queued' })] })))))
    click('명령창 열기')
    put(sent('a', '하는 일', -1, { status: 'done' }))
    click('상태 새로고침')
    await waitFor(() => expect(badge('하는 일')).toBe('처리 상태: 완료'))
    release()
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(badge('하는 일')).toBe('처리 상태: 완료')
  })
})

describe('연결하지 않았을 때', () => {
  const offline = () => {
    expect(screen.queryByRole('button', { name: '상태 새로고침' })).toBeNull()
    expect(panel().getByText(/정적 웹앱이라 이 앱에 남긴 업무 지시는 ‘복사’ 버튼으로 비서 채팅에 붙여넣으면 실행돼요/)).toBeVisible()
    expect(panel().queryByText(/15분 이내/)).toBeNull()
  }

  it('서버를 부르지 않고 예전 안내를 보여 준다', () => {
    render(<App />)
    click('명령창 열기')
    say('일')
    offline()
    expect(loadState().state.commands![0]).not.toHaveProperty('remoteId')
    expect(calls).toEqual([])
  })

  it('토큰 없이 연결을 확인하면 연결되지 않으므로 처리 상태를 부르지 않는다', async () => {
    location.hash = '#/security'
    render(<App />)
    click('연결 확인')
    await screen.findByText(/CEO 토큰이 맞지 않습니다/)
    click('명령창 열기')
    offline()
    expect(calls).toEqual([{ method: 'GET', path: '/api/state', auth: null }])
  })
})
