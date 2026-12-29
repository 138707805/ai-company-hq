import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import RelayInboxCard from './RelayInboxCard'

const signed = { connected: true, token: '', session: true }
const message = { id: 'm1', from: 'claude', to: 'pickle', topic: '직통 쪽지 확인', body: '읽어 줘', needsReply: true, status: 'unread', createdAt: '2026-12-29T05:00:00.000Z' }

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('v2.26.7 AI 간 쪽지 접기 카드(RelayInboxCard)', () => {
  it('로그인하면 미읽음 N건을 보여 주고, 펼치면 쪽지를 보여 주며, 처리 완료를 누르면 PATCH /api/relay/:id로 done이 된다', async () => {
    const calls: { url: string; method?: string }[] = []
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      calls.push({ url, method: init?.method })
      if (String(url).startsWith('/api/relay?')) return Response.json({ configured: true, count: 1, messages: [message], unread: { count: 1, total: 1, latest: [] } })
      if (String(url) === '/api/relay/m1') return Response.json({ configured: true, ok: true, message: { ...message, status: 'done' } })
      return new Response('{}', { status: 404 })
    })
    render(<RelayInboxCard kv={signed} setKv={() => {}} />)
    expect(await screen.findByText('AI 간 쪽지 (미읽음 1건)')).toBeInTheDocument()
    // 접힌 details의 summary만 먼저 보이고 쪽지 본문은 펼쳐야 보인다.
    expect(screen.queryByText('읽어 줘')).not.toBeVisible()
    fireEvent.click(screen.getByText('AI 간 쪽지 (미읽음 1건)'))
    expect(await screen.findByText('직통 쪽지 확인')).toBeVisible()
    expect(screen.getByText('읽어 줘')).toBeVisible()
    expect(screen.getByText('답장 필요')).toBeInTheDocument()
    expect(screen.getByText(/클로드 듀엣 → 피클/)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '‘직통 쪽지 확인’ 쪽지 처리 완료' }))
    expect(await screen.findByText('미읽음 쪽지가 없습니다.')).toBeInTheDocument()
    expect(screen.getByText('AI 간 쪽지 (미읽음 0건)')).toBeInTheDocument()
    await waitFor(() => expect(calls.some((c) => c.url === '/api/relay/m1' && c.method === 'PATCH')).toBe(true))
  })

  it('로그인 전에는 로그인 필요로 적고 서버를 부르지 않으며, 실패하면 안내만 보여 준다', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const first = render(<RelayInboxCard kv={{ connected: false, token: '', session: false }} setKv={() => {}} />)
    expect(screen.getByText('AI 간 쪽지 (로그인 필요)')).toBeInTheDocument()
    expect(fetchMock).not.toHaveBeenCalled()
    first.unmount()

    vi.stubGlobal('fetch', async () => {
      throw new TypeError('failed')
    })
    render(<RelayInboxCard kv={signed} setKv={() => {}} />)
    expect(await screen.findByText('쪽지함을 불러오지 못했습니다. 잠시 뒤 다시 열어 주세요.')).toBeInTheDocument()
    expect(screen.getByText('AI 간 쪽지 (확인 중)')).toBeInTheDocument()
  })
})
