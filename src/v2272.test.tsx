// v2.27.2 `#` 없는 전용 벽 주소(/wall): WebView가 해시를 지워도 경로만으로 검은 벽을 연다.
import { render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { signSession } from '../functions/api/hq'
import App from './App'
import { TOKEN, jar, mockServer } from './test-session'
import { WALL_KEY } from './wallMode'

const GOING = '/api/commands?pending=1&limit=20&action=instruct'
const at = '2026-12-29T05:00:00.000Z'

async function openAt(url: string, signed = true) {
  mockServer(async (u) => {
    if (u === '/api/live') return Response.json({ rev: 0, items: [], at, events: [], agents: [], checks: [], acting: 'pickle', auto: true, transitions: [], autonomy: null })
    if (u === GOING) return Response.json({ configured: true, commands: [] })
    if (u.startsWith('/api/relay')) return Response.json({ configured: true, messages: [] })
    return Response.json({ configured: true, ok: true, commands: [], messages: [], providers: {} })
  })
  if (signed) jar.cookie = `hq_session=${(await signSession(TOKEN, Date.now())).value}`
  history.replaceState(null, '', url)
  return render(<App />)
}
const wall = () => screen.queryByTestId('wall')
const header = () => document.querySelector('header.top')

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  history.replaceState(null, '', '/')
})
afterEach(() => {
  sessionStorage.clear()
  history.replaceState(null, '', '/')
  vi.unstubAllGlobals()
})

describe('전용 벽 주소 /wall', () => {
  it('해시 없이 /wall만 열어도 벽 화면을 열고 hq:wall=1을 켠다', async () => {
    await openAt('/wall', false)
    expect(wall()).toBeVisible()
    expect(header()).toBeNull()
    await waitFor(() => expect(localStorage.getItem(WALL_KEY)).toBe('1'))
    expect(location.pathname).toBe('/wall')
    expect(location.hash).toBe('#/wall')
  })

  it.each(['/wall#/qa', '/wall#/projects?status=review', '/wall/', '/wall/#/qa'])('/wall 경로에 다른 해시·끝 슬래시(%s)가 붙어도 벽으로 연다', async (url) => {
    await openAt(url, false)
    expect(wall()).toBeVisible()
    expect(header()).toBeNull()
    expect(location.hash).toBe('#/wall')
  })

  it('루트(/)는 그대로다: 해시가 없거나 #/qa여도 벽으로 끌어가지 않는다', async () => {
    const first = await openAt('/', false)
    expect(wall()).toBeNull()
    expect(header()).not.toBeNull()
    first.unmount()
    vi.restoreAllMocks()

    await openAt('/#/qa', false)
    expect(wall()).toBeNull()
    expect(header()).not.toBeNull()
    expect(location.hash).toBe('#/qa')
  })
})

describe('새 창 안전장치 ?wall=0은 /wall 경로에서도 벽을 강제하지 않는다', () => {
  it('해시에 wall=0이 있으면 그 화면을 열고, 해시가 정리된 뒤 새로고침해도 이 창은 풀려 있다', async () => {
    const first = await openAt('/wall#/projects?status=review&wall=0', false)
    expect(wall()).toBeNull()
    expect(screen.getByRole('heading', { name: /실시간 프로젝트 보드/ })).toBeVisible()
    expect(screen.queryByRole('button', { name: '벽으로' })).toBeNull()
    await waitFor(() => expect(sessionStorage.getItem(WALL_KEY)).toBe('0'))
    first.unmount()
    vi.restoreAllMocks()

    // 주소 정리로 wall=0이 사라진 뒤 다시 열어도 sessionStorage hq:wall=0이 이 창을 지킨다.
    await openAt('/wall#/projects?status=review', false)
    expect(wall()).toBeNull()
    expect(screen.getByRole('heading', { name: /실시간 프로젝트 보드/ })).toBeVisible()
    expect(screen.queryByRole('button', { name: '벽으로' })).toBeNull()
  })

  it('주소 쿼리에 ?wall=0이 있으면 해시가 있어도 벽으로 열지 않는다', async () => {
    await openAt('/wall?wall=0#/qa', false)
    expect(wall()).toBeNull()
    expect(header()).not.toBeNull()
  })
})
