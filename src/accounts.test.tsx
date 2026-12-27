import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { ACCOUNTS, isAccounts, isOwnApps } from './accounts'
import { APPS, MORE_APPS } from './data'
import { handover } from './handover'
import { DEFAULTS, LOCAL_ONLY, PREFIX, exportJson, loadState, parseImport, saveKey, type State } from './storage'
import { jar, logIn, mockServer } from './test-session'

const now = Date.parse('2026-12-25T17:10:00+09:00')
beforeEach(() => {
  vi.useFakeTimers({ now, toFake: ['Date'] })
})
function open() {
  location.hash = '#/security'
  return render(<App />)
}
const card = (name: string) => within(screen.getByRole('article', { name: `${name} 계정` }))
const rows = () => within(screen.getByRole('list', { name: '관리자 앱' })).getAllByRole('listitem')
const add = (name: string, url = '', admin = '') => {
  const form = within(screen.getByRole('form', { name: '앱 직접 추가' }))
  fireEvent.change(form.getByLabelText('앱 이름'), { target: { value: name } })
  fireEvent.change(form.getByLabelText('주소(선택)'), { target: { value: url } })
  fireEvent.change(form.getByLabelText('관리자 주소(선택)'), { target: { value: admin } })
  fireEvent.click(form.getByRole('button', { name: '추가' }))
}

describe('계정 점검표', () => {
  it('확인한 날과 키 만료일을 저장하고, 다시 열어도 남고, 풀면 지운다', () => {
    const { unmount } = open()
    expect(ACCOUNTS.map((a) => a.name)).toEqual(['Google', 'GitHub', 'Cloudflare', 'Supabase', 'OpenAI'])
    for (const { name } of ACCOUNTS) for (const box of card(name).getAllByRole('checkbox')) expect(box).not.toBeChecked() // 기본값에 결과를 적어 두지 않는다.
    fireEvent.click(card('GitHub').getByRole('checkbox', { name: /2단계 인증/ }))
    fireEvent.click(card('GitHub').getByRole('checkbox', { name: /연결된 앱/ }))
    fireEvent.change(card('OpenAI').getByLabelText(/키 만료일/), { target: { value: '2026-12-30' } })
    expect(card('GitHub').getByRole('checkbox', { name: '2단계 인증 켜짐 2026-12-25 확인' })).toBeChecked()
    expect(card('OpenAI').getByText('D-5')).toBeVisible()
    expect(loadState().state.accounts).toEqual({ github: { mfa: '2026-12-25', apps: '2026-12-25' }, openai: { key: '2026-12-30' } })
    unmount()
    open()
    expect(card('OpenAI').getByLabelText(/키 만료일/)).toHaveValue('2026-12-30')
    fireEvent.click(card('GitHub').getByRole('checkbox', { name: /2단계 인증/ }))
    fireEvent.change(card('OpenAI').getByLabelText(/키 만료일/), { target: { value: '' } })
    expect(loadState().state.accounts).toEqual({ github: { apps: '2026-12-25' }, openai: {} })
  })

  it('체크와 날짜 말고는 적을 칸이 없다', () => {
    open()
    const inputs = [...screen.getByRole('region', { name: '계정 점검표' }).querySelectorAll('input, textarea, [contenteditable]')]
    expect(new Set(inputs.map((i) => i.getAttribute('type')))).toEqual(new Set(['checkbox', 'date']))
  })
})

describe('관리자 앱 목록', () => {
  it('claude-approver가 맨 앞이고, 대시보드에 있는 앱과 겹치지 않으며, 공개 앱만 지시로 넘긴다', () => {
    open()
    expect(rows().map((r) => r.querySelector('b')!.textContent)).toEqual(MORE_APPS.map((a) => a.name))
    expect(rows()[0]).toHaveTextContent(/^claude-approver 공개/)
    for (const { repo } of MORE_APPS) expect(APPS.map((a) => a.repo)).not.toContain(repo)
    fireEvent.click(screen.getByRole('button', { name: 'claude-approver 지시' }))
    expect(screen.getByLabelText('화면 명령 또는 업무 지시')).toHaveValue('[claude-approver] ')
  })

  it('직접 추가한 앱은 끝에 붙고 지시 버튼이 없으며, 확인을 거쳐 지운다', async () => {
    open()
    add('  내 비공개 앱 ', 'https://private.example')
    add('주소 없는 앱')
    const row = within(rows().at(-2)!)
    expect(row.getByRole('link', { name: '내 비공개 앱(새 탭)' })).toHaveAttribute('href', 'https://private.example')
    expect(row.queryByRole('button', { name: /지시/ })).toBeNull()
    expect(loadState().state.ownApps).toMatchObject([{ name: '내 비공개 앱', url: 'https://private.example' }, { name: '주소 없는 앱' }])
    fireEvent.click(row.getByRole('button', { name: '내 비공개 앱 삭제' }))
    expect(rows()).toHaveLength(MORE_APPS.length + 2)
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '확인' }))
    expect(loadState().state.ownApps).toMatchObject([{ name: '주소 없는 앱' }])
    await waitFor(() => expect(screen.getByLabelText('앱 이름')).toHaveFocus())
  })

  it('관리자 주소를 함께 적고, 잠금은 직접 확인한 날을 적기 전까지 미확인이다', () => {
    open()
    add('내 앱', 'https://a.example', 'https://a.example/admin')
    const row = within(rows().at(-1)!)
    expect(row.getByText('보안 미확인')).toBeVisible()
    expect(row.getByRole('link', { name: '내 앱 관리자(새 탭)' })).toHaveAttribute('href', 'https://a.example/admin')
    fireEvent.click(row.getByRole('checkbox', { name: '내 앱 로그인 잠금 확인' }))
    expect(rows().at(-1)).toHaveTextContent(/로그인 잠금 확인.*2026-12-25 확인/)
    expect(loadState().state.ownApps).toMatchObject([{ admin: 'https://a.example/admin', locked: '2026-12-25' }])
    fireEvent.click(row.getByRole('checkbox'))
    expect(row.getByText('보안 미확인')).toBeVisible()
    for (const li of rows().slice(0, MORE_APPS.length)) expect(li).toHaveTextContent('보안 미확인')
  })

  it('여러 개를 한꺼번에 넣되 이름이 겹치면 건너뛰고, 한 줄이라도 틀리면 아무것도 넣지 않는다', () => {
    open()
    add('있던 앱')
    const paste = (value: string) => {
      const form = within(screen.getByRole('form', { name: '앱 여러 개 추가', hidden: true }))
      fireEvent.change(form.getByLabelText('한 줄에 하나씩'), { target: { value } })
      fireEvent.click(form.getByRole('button', { name: '모두 추가', hidden: true }))
    }
    paste('첫째 | https://one.example\n둘째 | http://two.example')
    expect(screen.getByText(/^2번째 줄을 읽지 못해 아무것도/)).toBeVisible()
    expect(loadState().state.ownApps).toHaveLength(1)
    paste('첫째 | https://one.example | https://one.example/admin\n\n 있던 앱 \n둘째 | | https://two.example/admin\n둘째')
    expect(screen.getByText('앱 2개를 넣었습니다. 이름이 이미 있는 2개는 건너뛰었습니다.')).toBeVisible()
    expect(loadState().state.ownApps!.map(({ id: _, ...a }) => a)).toEqual([{ name: '있던 앱' }, { name: '첫째', url: 'https://one.example', admin: 'https://one.example/admin' }, { name: '둘째', admin: 'https://two.example/admin' }])
  })

  it('빈 이름이나 https가 아닌 주소는 받지 않는다', () => {
    open()
    add('   ')
    add('나쁜 앱', '', 'javascript:alert(1)')
    for (const url of ['http://a.example', 'javascript:alert(1)']) add('나쁜 앱', url)
    expect(loadState().state.ownApps).toBeUndefined()
  })
})

describe('파일, 인수인계 글, KV로 나가지 않는 값', () => {
  const secret: Partial<State> = { accounts: { google: { key: '2027-03-03' } }, ownApps: [{ id: '1', name: '숨긴앱', url: 'https://hidden.example', admin: 'https://hidden.example/admin' }] }
  const leaked = (text: string) => ['2027-03-03', '숨긴앱', 'hidden.example', ...LOCAL_ONLY].filter((s) => text.includes(s))

  it('내보낸 파일, 인수인계 글, 서버로 보내는 요청에 들어가지 않는다', async () => {
    const sent: string[] = []
    mockServer(async (path, init) => {
      // 로그인한 세션에서 스스로 도는 실시간 연결·0원 AI 등록 확인은 명시 요청 기록에서 뺀다.
      if (!['/api/live', '/api/providers'].includes(path)) sent.push(`${path} ${String(init?.body)}`)
      if (!jar.cookie) return Response.json({ error: 'unauthorized' }, { status: 401 })
      return Response.json({ configured: true, ok: true, state: null, updatedAt: '2026-12-25T00:00:00.000Z' })
    })
    for (const key of LOCAL_ONLY) saveKey(key, secret[key])
    const { state } = loadState()
    expect(state).toMatchObject(secret)
    expect(leaked(exportJson(state, now))).toEqual([])
    expect(leaked(handover(state, now))).toEqual([])
    open()
    expect(screen.getByText('숨긴앱')).toBeVisible()
    await logIn()
    for (const name of ['연결 확인', '지금 동기화', '현황 브리핑']) {
      const before = sent.length
      fireEvent.click(screen.getByRole('button', { name }))
      await waitFor(() => expect(sent.length).toBe(before + 1))
    }
    await screen.findByText('KV 연결됨')
    expect(sent.map((s) => s.split(' ')[0])).toEqual(['/api/state', '/api/command', '/api/ask'])
    expect(leaked(sent.join('\n'))).toEqual([])
  })

  it('파일에 들어 있어도 받지 않아, 가져온 뒤에도 지금 값이 남는다', () => {
    const file = JSON.stringify({ app: 'ai-company-hq', schemaVersion: 1, data: { ...DEFAULTS, ...secret, ownApps: 'x' } })
    expect(Object.keys(parseImport(file))).not.toEqual(expect.arrayContaining(['accounts']))
    expect(parseImport(file)).not.toHaveProperty('ownApps')
  })

  it('초기화하면 함께 지우고, 내보낸 파일에 없다는 것을 먼저 알린다', () => {
    for (const key of LOCAL_ONLY) saveKey(key, secret[key])
    open()
    fireEvent.click(screen.getByRole('button', { name: '전체 데이터 초기화', hidden: true }))
    expect(screen.getByRole('dialog')).toHaveTextContent('계정 점검표, 직접 추가한 앱, 개인 현황은 내보낸 파일에 들어가지 않습니다.')
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '확인' }))
    for (const key of LOCAL_ONLY) expect(localStorage.getItem(PREFIX + key)).toBeNull()
  })

  it.each<[string, (v: unknown) => boolean, unknown]>([
    ['배열인 점검표', isAccounts, []],
    ['없는 날짜', isAccounts, { google: { mfa: '2026-02-31' } }],
    ['날짜가 아닌 값', isAccounts, { google: { key: 'abc' } }],
    ['이름 없는 앱', isOwnApps, [{ id: '1' }]],
    ['스크립트 주소', isOwnApps, [{ id: '1', name: 'x', url: 'javascript:alert(1)' }]],
    ['스크립트 관리자 주소', isOwnApps, [{ id: '1', name: 'x', admin: 'javascript:alert(1)' }]],
    ['날짜가 아닌 잠금 확인', isOwnApps, [{ id: '1', name: 'x', locked: 'yes' }]],
  ])('%s은 손상으로 본다', (_, valid, value) => expect(valid(value)).toBe(false))
})
