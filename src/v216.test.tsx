import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { signSession } from '../functions/api/hq'
import App from './App'
import { LIVE_PREF } from './useLive'
import { TOKEN, jar, mockServer } from './test-session'

const at = '2026-12-27T01:23:00.000Z'
const open = (tab = 'overview') => {
  location.hash = `#/${tab}`
  return render(<App />)
}
const day = () => within(screen.getByRole('region', { name: '최근 보고' }))
const push = () => within(screen.getByRole('region', { name: 'BY 알림 (Web Push)' }))
const job = (id: string, more: object = {}) => ({ id, action: 'instruct', at, text: `지시 ${id}`, status: 'done', ...more })
async function openSigned(tab = 'overview') {
  jar.cookie = `hq_session=${(await signSession(TOKEN, Date.now())).value}`
  return open(tab)
}
afterEach(() => {
  vi.unstubAllGlobals()
  Reflect.deleteProperty(navigator, 'serviceWorker')
})

describe('결과물 미리보기', () => {
  const drive = { title: '북한 미사일 브리프', kind: 'video', url: 'https://drive.google.com/file/d/abc123/view', mime: 'video/mp4', sizeBytes: 7846345 }
  const direct = { title: '현장 영상', kind: 'video', url: '/api/files/nk.mp4', mime: 'video/mp4' }
  const image = { title: '발사 궤적', kind: 'image', url: 'https://cdn.example.com/map.png' }
  const doc = { title: '보고서 PDF', kind: 'pdf', url: 'https://drive.google.com/file/d/doc1/view' }
  let commands: unknown[]
  const server = () => mockServer(undefined, undefined, (url) => (url.startsWith('/api/push/') ? Response.json({ configured: true, count: 0 }) : Response.json({ configured: true, commands })))

  it('홈 보고의 결과물을 누르면 앱 안 창에서 허용 목록 영상은 같은 사이트 스트림 video로, 목록 밖 드라이브 영상은 안내만, 직접 영상은 video로, 이미지는 확대로 보여 준다', async () => {
    const streamed = { title: '북한 미사일 최신 현황 브리프 (영상)', kind: 'video', url: 'https://drive.google.com/file/d/1Kpqw_uZEaUKfhzuoUqdLf0znS4sN1xp8/view', mime: 'video/mp4', sizeBytes: 7846345 }
    commands = [job('1', { artifacts: [drive, streamed, direct, image, doc, { title: '원문', kind: 'link', url: 'https://example.com/news' }] })]
    server()
    await openSigned()
    await waitFor(() => expect(day().getByText('지시 1')).toBeVisible())
    // 최근 보고 3줄에서는 한 줄만 보이고, 누르면 공통 상세 창에서 결과물을 연다.
    expect(day().queryByRole('group', { name: '결과물' })).toBeNull()
    fireEvent.click(day().getByRole('button', { name: '‘지시 1’ 전체 전문 보기' }))
    const detail = await screen.findByRole('dialog', { name: '지시 1' })
    await waitFor(() => expect(within(detail).getByRole('group', { name: '결과물' })).toBeVisible())
    expect(within(detail).getAllByRole('button').filter((b) => /결과물 열기/.test(b.getAttribute('aria-label') ?? '')).map((b) => b.getAttribute('aria-label'))).toEqual([
      '영상 결과물 열기: 북한 미사일 브리프',
      '영상 결과물 열기: 북한 미사일 최신 현황 브리프 (영상)',
      '영상 결과물 열기: 현장 영상',
      '이미지 결과물 열기: 발사 궤적',
      'PDF 결과물 열기: 보고서 PDF',
      '링크 결과물 열기: 원문',
    ])
    const top = () => screen.getAllByRole('dialog').at(-1)!

    // 허용 목록 밖의 드라이브 영상은 iframe 미리보기 틀을 쓰지 않고 새 창 안내만 남긴다.
    fireEvent.click(within(detail).getByRole('button', { name: '영상 결과물 열기: 북한 미사일 브리프' }))
    let dialog = await screen.findByRole('dialog', { name: '북한 미사일 브리프' })
    expect(within(dialog).getByRole('heading', { name: '북한 미사일 브리프' })).toBeVisible()
    expect(dialog.querySelector('iframe')).toBeNull()
    expect(within(dialog).getByText(/이 영상은 앱 안에서 바로 재생할 수 없어요/)).toBeVisible()
    const out = within(dialog).getByRole('link', { name: '새 창 열기' })
    expect([out.getAttribute('href'), out.getAttribute('target')]).toEqual([drive.url, '_blank'])
    expect(dialog).toHaveTextContent('7.5 MB')
    fireEvent.click(within(dialog).getByRole('button', { name: '결과물 닫기' }))
    expect(screen.getAllByRole('dialog')).toHaveLength(1)

    // 허용 목록의 드라이브 영상은 같은 사이트 스트림 주소로 네이티브 <video>가 재생한다.
    fireEvent.click(within(detail).getByRole('button', { name: '영상 결과물 열기: 북한 미사일 최신 현황 브리프 (영상)' }))
    dialog = await screen.findByRole('dialog', { name: '북한 미사일 최신 현황 브리프 (영상)' })
    expect(dialog.querySelector('iframe')).toBeNull()
    const streamVideo = dialog.querySelector('video')!
    expect([streamVideo.getAttribute('src'), streamVideo.controls, streamVideo.hasAttribute('playsinline'), streamVideo.getAttribute('preload')]).toEqual(['/api/artifact/media?id=1Kpqw_uZEaUKfhzuoUqdLf0znS4sN1xp8', true, true, 'metadata'])
    expect(streamVideo.getAttribute('poster')).toBe('/media/nk-missile-brief-20261227-poster.jpg')
    expect(within(dialog).getByRole('link', { name: '새 창 열기' })).toHaveAttribute('href', streamed.url)
    fireEvent.click(within(dialog).getByRole('button', { name: '결과물 닫기' }))
    expect(screen.getAllByRole('dialog')).toHaveLength(1)

    fireEvent.click(within(detail).getByRole('button', { name: '영상 결과물 열기: 현장 영상' }))
    dialog = await screen.findByRole('dialog', { name: '현장 영상' })
    const video = dialog.querySelector('video')!
    expect([video.getAttribute('src'), video.controls, video.hasAttribute('playsinline'), video.getAttribute('preload')]).toEqual(['/api/files/nk.mp4', true, true, 'metadata'])
    fireEvent.click(within(dialog).getByRole('button', { name: '결과물 닫기' }))

    fireEvent.click(within(detail).getByRole('button', { name: '이미지 결과물 열기: 발사 궤적' }))
    dialog = await screen.findByRole('dialog', { name: '발사 궤적' })
    expect(dialog.querySelector('img')!.getAttribute('src')).toBe('https://cdn.example.com/map.png')
    fireEvent.keyDown(dialog, { key: 'Escape' })
    fireEvent(dialog, new Event('close'))
    await waitFor(() => expect(screen.getAllByRole('dialog')).toHaveLength(1))

    fireEvent.click(within(detail).getByRole('button', { name: 'PDF 결과물 열기: 보고서 PDF' }))
    dialog = await screen.findByRole('dialog', { name: '보고서 PDF' })
    expect(dialog.querySelector('iframe')!.getAttribute('src')).toBe('https://drive.google.com/file/d/doc1/preview')
    fireEvent.click(within(dialog).getByRole('button', { name: '결과물 닫기' }))

    fireEvent.click(within(detail).getByRole('button', { name: '링크 결과물 열기: 원문' }))
    dialog = await screen.findByRole('dialog', { name: '원문' })
    expect(dialog.querySelector('iframe')).toBeNull()
    expect(within(dialog).getByText(/앱 안 미리보기를 지원하지 않는 주소/)).toBeVisible()
    expect(top()).toBe(dialog)
  })

  it('위험한 주소의 결과물은 그리지 않는다', async () => {
    commands = [job('1', { artifacts: [{ title: '위험', kind: 'video', url: 'javascript:alert(1)' }, { title: '데이터', kind: 'image', url: 'data:image/png;base64,AA' }] })]
    server()
    await openSigned()
    await waitFor(() => expect(day().getByText('지시 1')).toBeVisible())
    expect(day().queryByRole('group', { name: '결과물' })).toBeNull()
    fireEvent.click(day().getByRole('button', { name: '‘지시 1’ 전체 전문 보기' }))
    const detail = await screen.findByRole('dialog', { name: '지시 1' })
    expect(within(detail).queryByRole('group', { name: '결과물' })).toBeNull()
  })

  it('CEO 명령창에도 서버 기록의 결과물을 보여 준다', async () => {
    const record = job('r1', { text: '북한 미사일 영상만들어와', note: '[총괄 비서실 · 협업: 정보부 × 영상·미디어부] 완성', artifacts: [drive] })
    mockServer(
      async (url) => (url === '/api/commands?limit=100' ? Response.json({ configured: true, commands: [record] }) : Response.json({ configured: true, commands: [] })),
      undefined,
      (url) => (url === '/api/commands?action=instruct&limit=5' ? Response.json({ configured: true, commands: [record] }) : Response.json(url.startsWith('/api/push/') ? { configured: true, count: 0 } : { configured: true, commands: [] })),
    )
    await openSigned()
    await waitFor(() => expect(day().getByText('북한 미사일 영상만들어와')).toBeVisible())
    fireEvent.click(within(screen.getByRole('banner')).getByRole('button', { name: '명령창 열기' }))
    const dialog = await screen.findByRole('dialog', { name: 'CEO 명령창' })
    const button = await within(dialog).findByRole('button', { name: '영상 결과물 열기: 북한 미사일 브리프' })
    fireEvent.click(button)
    expect(screen.getByRole('dialog', { name: '북한 미사일 브리프' })).toBeVisible()
  })
})

describe('실시간 연결 의사 기억 (v2.24.0: 로그인 세션이면 기본 ON, 직접 끈 OFF만 기억)', () => {
  it('로그인 세션이 살아 있으면 새로 열어도 스스로 켜고, 연결 끊기를 누르면 OFF를 기억해 다시 열어도 꺼져 있다', async () => {
    localStorage.removeItem(LIVE_PREF)
    const lives: string[] = []
    mockServer(
      async (url) => {
        if (url !== '/api/live') return Response.json({ configured: true })
        lives.push(url)
        return Response.json({ rev: 0, items: [], at, events: [], agents: [], checks: [], acting: null })
      },
      undefined,
      (url) => Response.json(url.startsWith('/api/push/') ? { configured: true, count: 0 } : { configured: true, commands: [] }),
    )
    const first = await openSigned()
    await waitFor(() => expect(lives.length).toBeGreaterThan(0))
    expect(localStorage.getItem(LIVE_PREF)).toBe('1')
    const stop = await screen.findByRole('button', { name: '연결 끊기' })
    fireEvent.click(stop)
    expect(localStorage.getItem(LIVE_PREF)).toBe('0')
    expect(await screen.findByRole('button', { name: '실시간 연결 켜기' })).toBeVisible()
    // 직접 OFF로 꺼 둔 기기는 다시 열어도 스스로 켜지 않는다.
    const before = lives.length
    first.unmount()
    await openSigned()
    await act(async () => {})
    expect(lives).toEqual(new Array(before).fill('/api/live'))
    expect(await screen.findByRole('button', { name: '실시간 연결 켜기' })).toBeVisible()
  })

  it('처음 여는 기기도 로그인 쿠키가 살아 있으면 실시간 연결을 스스로 켜고, 자동 복구 때는 "실시간 연결을 켰습니다"를 알리지 않는다', async () => {
    localStorage.removeItem(LIVE_PREF)
    const lives: string[] = []
    mockServer(
      async (url) => {
        if (url === '/api/live') lives.push(url)
        return Response.json({ configured: true, commands: [] })
      },
      undefined,
      (url) => Response.json(url.startsWith('/api/push/') ? { configured: true, count: 0 } : { configured: true, commands: [] }),
    )
    await openSigned()
    await waitFor(() => expect(lives.length).toBeGreaterThan(0))
    expect(screen.queryByText('실시간 연결을 켰습니다.')).toBeNull()
  })
})

describe('로그아웃 뒤 남은 구독', () => {
  function support() {
    const unsubscribe = vi.fn(async () => true)
    const own = { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', unsubscribe }
    const pushManager = { getSubscription: async () => own, subscribe: vi.fn() }
    const registration = { pushManager }
    Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: { ready: Promise.resolve(registration), getRegistration: async () => registration } })
    vi.stubGlobal('PushManager', class {})
    vi.stubGlobal('Notification', { requestPermission: async () => 'granted' })
    return unsubscribe
  }

  it('로그아웃 상태에서도 이 기기에 구독이 남았으면 그렇게 적고, 로그인 없이 끌 수 있다', async () => {
    const unsubscribe = support()
    mockServer(undefined, undefined, () => Response.json({ configured: true, count: 0 }))
    open()
    await waitFor(() => expect(push().getByText('로그인 필요 (기존 구독 유지)')).toBeVisible())
    expect(push().queryByText('알림 꺼짐')).toBeNull()
    expect(screen.queryByText('BY 알림 로그인 필요 (기존 구독 유지)')).toBeNull() // BY 알림은 이제 상황판 안 ‘BY 알림 (Web Push)’ 카드 한 곳에만 적는다.
    fireEvent.click(push().getByRole('button', { name: '알림 끄기' }))
    await waitFor(() => expect(unsubscribe).toHaveBeenCalledOnce())
    await waitFor(() => expect(push().getByText('알림 꺼짐')).toBeVisible())
    expect(push().getByRole('status')).toHaveTextContent('이 기기의 알림을 껐어요')
  })
})
