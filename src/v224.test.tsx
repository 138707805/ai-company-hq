import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { signSession } from '../functions/api/hq'
import App from './App'
import { ORG_STAFF, aiStateOf } from './org'
import { GROQ_MODELS, OPENROUTER_FREE_MODELS, PROVIDERS, isFreeOpenRouterModel, readProviders } from './providers'
import { TOKEN, jar, mockServer } from './test-session'
import { DUTY_PREF, LIVE_PREF } from './useLive'

const at = '2026-12-27T05:00:00.000Z'
const ALL_ON: Record<string, boolean> = { 'workers-ai': true, groq: true, openrouter: true, gemini: true, gamma: true }
const DUTY = { acting: 'pickle', auto: true, transitions: [] }
const open = (tab = 'org') => {
  location.hash = `#/${tab}`
  return render(<App />)
}
async function openSigned(tab = 'org') {
  jar.cookie = `hq_session=${(await signSession(TOKEN, Date.now())).value}`
  return open(tab)
}
afterEach(() => void vi.unstubAllGlobals())
beforeEach(() => {
  localStorage.clear()
})

/** 서버의 `/api/providers`·`/api/live`를 정한 답으로 돌려주고, 나머지는 빈 성공 답을 준다. */
function server(providers: Record<string, boolean> | null = ALL_ON, live: object | 'pending' = DUTY) {
  return mockServer(async (url) => {
    if (url === '/api/providers') return Response.json(providers ? { configured: true, providers } : { configured: false })
    if (url === '/api/live') {
      if (live === 'pending') return new Promise<Response>(() => {})
      return Response.json({ rev: 0, items: [], at, events: [], agents: [{ id: 'pickle', seen: at }], checks: [], ...live })
    }
    return Response.json({ configured: true, commands: [], messages: [] })
  })
}

describe('v2.24.0 0원 무료 AI 4종 독립 연동 상태', () => {
  it('providers.ts: OpenRouter는 :free 모델만 허용하고 Venice 변형·유료 모델은 막는다', () => {
    expect(OPENROUTER_FREE_MODELS).toEqual(['google/gemma-4-31b-it:free', 'google/gemma-4-26b-a4b-it:free'])
    expect(OPENROUTER_FREE_MODELS.every(isFreeOpenRouterModel)).toBe(true)
    expect(isFreeOpenRouterModel('cognitivecomputations/dolphin-mistral-24b-venice-edition')).toBe(false)
    expect(isFreeOpenRouterModel('anthropic/claude-opus-5.6')).toBe(false)
    expect(GROQ_MODELS.length).toBeGreaterThan(0)
    expect(PROVIDERS.map((p) => p.id)).toEqual(['workers-ai', 'groq', 'openrouter', 'gemini', 'gamma'])
    expect(PROVIDERS.filter((p) => p.secret).map((p) => p.secret)).toEqual(['GROQ_API_KEY', 'OPENROUTER_API_KEY', 'GEMINI_API_KEY', 'GAMMA_API_KEY'])
    expect(PROVIDERS.filter((p) => p.chat).map((p) => [p.id, p.chat])).toEqual([['workers-ai', 1], ['groq', 2], ['openrouter', 3], ['gemini', 4]])
    expect(PROVIDERS.find((p) => p.id === 'gamma')!.chat).toBeNull()
  })

  it('readProviders는 불리언 다섯 개가 다 있을 때만 읽고, 키 값이 섞여 있어도 불리언만 남긴다', () => {
    expect(readProviders({ configured: true, providers: ALL_ON })).toEqual(ALL_ON)
    expect(readProviders({ configured: true, providers: { ...ALL_ON, groq: false } })).toMatchObject({ groq: false, gemini: true })
    expect(readProviders({ configured: true, providers: { 'workers-ai': true, groq: true } })).toBeNull()
    expect(readProviders({ configured: true, providers: { ...ALL_ON, groq: 'yes' } })).toBeNull()
    expect(readProviders({ configured: false })).toBeNull()
    expect(readProviders(null)).toBeNull()
    expect(JSON.stringify(readProviders({ configured: true, providers: { ...ALL_ON, secret: 'nope' } }))).not.toContain('nope')
  })

  it('aiStateOf: 서버 등록 여부에 따라 독립 연동됨·미연결·확인 전으로 정직하게 바뀐다', () => {
    const groq = ORG_STAFF.intel.ais.find((a) => a.name === 'Groq')!
    expect(groq).toMatchObject({ kind: 'independent', provider: 'groq' })
    expect(aiStateOf(groq, [], ALL_ON as never)).toMatchObject({ kind: 'independent', label: '독립 연동됨' })
    expect(aiStateOf(groq, [], { ...ALL_ON, groq: false } as never)).toMatchObject({ kind: 'unconnected', label: '미연결' })
    expect(aiStateOf(groq, [], null)).toMatchObject({ kind: 'independent', label: '확인 전' })
    expect(aiStateOf(groq, [], null).note).toContain('로그인하면 서버 등록 상태를 확인합니다')
    // 담당 실·부 배치
    expect(ORG_STAFF.media.ais.find((a) => a.provider === 'groq')).toBeTruthy()
    expect(ORG_STAFF.qa.ais.find((a) => a.provider === 'openrouter')).toBeTruthy()
    for (const id of ['contest', 'career'] as const) expect(ORG_STAFF[id].ais.find((a) => a.provider === 'gamma')).toBeTruthy()
    expect(ORG_STAFF.intel.ais.find((a) => a.provider === 'gemini')).toBeTruthy()
  })

  it('조직도: 로그인해 /api/providers가 모두 true면 각 부 카드의 0원 AI 배지가 "독립 연동됨"으로 바뀐다', async () => {
    server(ALL_ON)
    await openSigned('org')
    const card = (name: string) => screen.getByRole('list', { name: '전사 조직도' }).querySelector(`a[aria-label="${name}, 화면 열기"]`)!.parentElement!
    const badges = (name: string) => [...within(card(name)).getByRole('group', { name: `${name} 담당 AI` }).querySelectorAll('.ai-badge')].map((b) => b.textContent)
    // 가짜 서버에는 피클만 연결돼 있어 듀엣과 닷츠는 미연결이다.
    await waitFor(() => expect(badges('정보부')).toEqual(['Claude· 도구', 'Workers AI· 도구', 'Gemini· 독립 연동됨', 'Groq· 독립 연동됨', '클로드 듀엣· 미연결']))
    expect(badges('검수실')).toEqual(['GPT 닷츠· 미연결', 'Workers AI· 도구', 'OpenRouter :free· 독립 연동됨', '어사이드· 미연결', '클로드 듀엣· 미연결'])
    expect(badges('영상·미디어부')).toEqual(['클로드 코드· 도구', '내장 AI· 도구', 'Google Flow· 수동', 'Groq· 독립 연동됨'])
    expect(badges('공모전·전략부')).toEqual(['Claude Code· 도구', 'Gamma· 독립 연동됨', '클로드 듀엣· 미연결'])
    expect(badges('커리어·학습부')).toEqual(['Claude Code· 도구', '피클· 연결됨', 'Gamma· 독립 연동됨'])
    for (const name of ['정보부', '검수실', '영상·미디어부', '공모전·전략부', '커리어·학습부']) {
      expect(card(name).querySelector('.ai-badge.independent')).toBeTruthy()
    }
  })

  it('조직도: 서버에 키가 없는 0원 AI는 "미연결"로 적는다', async () => {
    server({ 'workers-ai': true, groq: false, openrouter: true, gemini: true, gamma: false })
    await openSigned('org')
    const card = (name: string) => screen.getByRole('list', { name: '전사 조직도' }).querySelector(`a[aria-label="${name}, 화면 열기"]`)!.parentElement!
    await waitFor(() => expect(within(card('정보부')).getByRole('group', { name: '정보부 담당 AI' })).toHaveTextContent('Groq· 미연결'))
    expect(within(card('커리어·학습부')).getByRole('group', { name: '커리어·학습부 담당 AI' })).toHaveTextContent('Gamma· 미연결')
    expect(within(card('검수실')).getByRole('group', { name: '검수실 담당 AI' })).toHaveTextContent('OpenRouter :free· 독립 연동됨')
  })

  it('부 상세 화면(정보부) 머리말에도 독립 연동 상태가 반영된다', async () => {
    server(ALL_ON)
    await openSigned('intel')
    const staff = screen.getByRole('heading', { level: 2, name: '정보부' }).parentElement!.querySelector('.unit-staff')!
    await waitFor(() => expect(staff.querySelector('.unit-ai-list')!.textContent).toContain('Gemini· 독립 연동됨'))
    expect(staff.querySelector('.unit-ai-list')!.textContent).toContain('Groq· 독립 연동됨')
  })

  it('AI 연결 화면: 무료 AI 5곳의 독립 연동 상태와 시크릿 이름만 보여 주고, Venice는 비로그인 새 탭 링크만 둔다', async () => {
    server(ALL_ON)
    await openSigned('overview')
    const list = await screen.findByRole('list', { name: '무료 AI 독립 연동 상태' })
    await waitFor(() => expect(list).toHaveTextContent('독립 연동됨'))
    const rows = [...list.querySelectorAll(':scope > li')]
    expect(rows.map((r) => r.getAttribute('data-provider'))).toEqual(['workers-ai', 'groq', 'openrouter', 'gemini', 'gamma'])
    for (const row of rows) expect(row.textContent).toContain('독립 연동됨')
    expect(rows[1]).toHaveTextContent('Cloudflare 시크릿 GROQ_API_KEY')
    expect(rows[1]).toHaveTextContent('채팅 폴백 2순위')
    expect(rows[2]).toHaveTextContent('Venice 대체 오픈웨이트 백업')
    expect(rows[2]).toHaveTextContent('OPENROUTER_API_KEY')
    expect(rows[3]).toHaveTextContent('GEMINI_API_KEY')
    expect(rows[4]).toHaveTextContent('GAMMA_API_KEY')
    expect(rows[4]).not.toHaveTextContent('채팅 폴백')
    expect(rows[0]).toHaveTextContent('Workers AI 바인딩 (시크릿 없음)')

    const venice = screen.getByRole('group', { name: 'Venice AI 비로그인 보조' })
    expect(venice).toHaveTextContent('비로그인 전용 · 공개 정보만')
    expect(venice).toHaveTextContent('로그인·API 연동 없음')
    expect(venice).toHaveTextContent('로그인·계정 생성·API 연동 없음')
    const link = within(venice).getByRole('link', { name: 'Venice 열기 (비로그인 · 공개 정보 전용)(새 탭)' })
    expect(link).toHaveAttribute('href', 'https://venice.ai')
    expect(link).toHaveAttribute('target', '_blank')
    expect(link).toHaveAttribute('rel', 'noopener noreferrer')
    // Venice는 로그인·API 연동이 없다: 연동 목록(5곳)에 없고 입력칸·키 저장이 없다.
    expect(rows.some((r) => /^Venice/.test(r.querySelector('b')?.textContent ?? ''))).toBe(false) // Venice는 연동 목록(5곳)에 없다
    expect(within(venice).queryByRole('textbox')).toBeNull()
  })

  it('채팅 화면: 0원 AI 폴백 순서와 각 AI의 답한 곳 표시(ProviderChain·bubble-via)', async () => {
    const messages = [
      { id: 'm1', at: '2026-12-27T04:00:00.000Z', role: 'user', kind: 'question', text: '어느 AI가 답했어?' },
      { id: 'm2', at: '2026-12-27T04:00:01.000Z', role: 'secretary', kind: 'reply', via: 'ai', provider: 'groq', model: 'openai/gpt-oss-120b', text: 'Groq가 답했습니다.' },
      { id: 'm3', at: '2026-12-27T04:00:02.000Z', role: 'secretary', kind: 'reply', via: 'ai', model: '@cf/google/gemma-4-26b-a4b-it', text: '예전 기록입니다.' },
    ]
    mockServer(async (url) => {
      if (url === '/api/providers') return Response.json({ configured: true, providers: ALL_ON })
      if (url === '/api/live') return Response.json({ rev: 0, items: [], at, events: [], agents: [], checks: [], acting: null })
      if (url.startsWith('/api/chat')) return Response.json({ configured: true, messages })
      return Response.json({ configured: true, commands: [] })
    })
    await openSigned('chat')
    // v2.25.2: AI 배지와 기술 안내는 채팅 기본 화면에 없고, 상단 안내 아이콘을 눌러야 펼쳐진다.
    const info = await screen.findByRole('button', { name: '채팅 안내' })
    expect(info).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('list', { name: '0원 AI 폴백 순서' })).toBeNull()
    expect(screen.queryByText(/대화는 서버 KV\(hq:chat\)/)).toBeNull()
    fireEvent.click(info)
    expect(info).toHaveAttribute('aria-expanded', 'true')
    const chain = await screen.findByRole('list', { name: '0원 AI 폴백 순서' })
    await waitFor(() => expect(chain.textContent).toContain('1순위Workers AI연동됨'))
    expect(chain.textContent).toContain('2순위Groq연동됨')
    expect(chain.textContent).toContain('3순위OpenRouter :free연동됨')
    expect(chain.textContent).toContain('4순위Gemini연동됨')
    expect(await screen.findByText('Groq openai/gpt-oss-120b')).toBeVisible()
    expect(screen.getByText('Workers AI @cf/google/gemma-4-26b-a4b-it')).toBeVisible() // 예전 기록은 Workers AI로 본다
  })
})

describe('v2.24.0 실시간 연결 자동 ON · 안내 없음 · 총괄 깜빡임 없음', () => {
  it('로그인 세션이면 새로 열 때 스스로 켜고 /api/live를 바로 부르며, "실시간 연결을 켰습니다"를 알리지 않는다', async () => {
    const paths: string[] = []
    mockServer(
      async (url) => {
        paths.push(url)
        if (url === '/api/providers') return Response.json({ configured: true, providers: ALL_ON })
        if (url === '/api/live') return Response.json({ rev: 0, items: [], at, events: [], agents: [{ id: 'pickle', seen: at }], checks: [], ...DUTY })
        return Response.json({ configured: true, commands: [] })
      },
      undefined,
      (url) => Response.json(url.startsWith('/api/push/') ? { configured: true, count: 0 } : { configured: true, commands: [] }),
    )
    await openSigned('overview')
    await waitFor(() => expect(paths).toContain('/api/live'))
    expect(screen.queryByText('실시간 연결을 켰습니다.')).toBeNull()
    await waitFor(() => expect(document.querySelector('.mode-now')).toHaveTextContent('대행 ON · 피클'))
  })

  it('직접 OFF로 끈 기기는 새로 열어도 꺼져 있고, 직접 ON을 누를 때만 짧게 알린다', async () => {
    localStorage.setItem(LIVE_PREF, '0')
    const paths: string[] = []
    mockServer(
      async (url) => {
        paths.push(url)
        if (url === '/api/providers') return Response.json({ configured: true, providers: ALL_ON })
        if (url === '/api/live') return Response.json({ rev: 0, items: [], at, events: [], agents: [{ id: 'pickle', seen: at }], checks: [], ...DUTY })
        return Response.json({ configured: true, commands: [] })
      },
      undefined,
      (url) => Response.json(url.startsWith('/api/push/') ? { configured: true, count: 0 } : { configured: true, commands: [] }),
    )
    await openSigned('overview')
    const button = await screen.findByRole('button', { name: '실시간 연결 켜기' })
    expect(paths).not.toContain('/api/live')
    fireEvent.click(button)
    expect(await screen.findByText('실시간 연결을 켰습니다.')).toBeVisible()
    await waitFor(() => expect(paths).toContain('/api/live'))
    expect(localStorage.getItem(LIVE_PREF)).toBe('1')
  })

  it('마지막으로 확인한 총괄을 기억해, 새로고침 직후 /api/live 답을 기다리지 않고 헤더에 바로 보여 준다(총괄 미확인 깜빡임 0)', async () => {
    localStorage.setItem(DUTY_PREF, JSON.stringify(DUTY))
    localStorage.setItem(LIVE_PREF, '1') // 예전 기기의 '1'도 그대로 ON으로 읽는다
    server(ALL_ON, 'pending')
    jar.cookie = `hq_session=${(await signSession(TOKEN, Date.now())).value}`
    open('overview')
    // 첫 렌더부터 (응답 전) 캐시한 총괄을 보여 준다.
    expect(document.querySelector('.mode-now')).toHaveTextContent('대행 ON · 피클')
    expect(document.querySelector('.mode-now')).not.toHaveTextContent('총괄 미확인')
    expect(document.body).not.toHaveTextContent('실시간 연결을 켜면 확인합니다')
  })
})
