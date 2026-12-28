import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { signSession } from '../functions/api/hq'
import App from './App'
import { UNITS } from './data'
import { ORG_STAFF } from './org'
import { TOKEN, jar, mockServer } from './test-session'
import { DUTY_PREF } from './useLive'

const at = '2026-12-27T15:10:00.000Z'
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

/** ai-company/ORG.md `## 부서별 실제 사용 도구` (2026-12-27 23:30) 그대로. */
const ORG_MD_TOOLS: Record<string, string[]> = {
  보안실: ['Vault', 'GitHub Webhook', 'Chrome 원격 데스크톱', 'privacy.test.ts'],
  검수실: ['Playwright', 'vitest', '탈AI 5대 게이트', 'FFmpeg 오디오/프레임 확인'],
  법무실: ['국가법령정보센터 무료 API', '로톡 공개 검색 링크'],
  개발부: ['GitHub', 'Cloudflare Pages/Workers/KV/D1', 'Playwright', 'TypeScript'],
  '공모전·전략부': ['HWP/HWPX·PDF 생성기', 'Google Form', 'YouTube Studio', '투명 서명 PNG'],
  '영상·미디어부': ['FFmpeg', 'Python(Pillow·NumPy)', 'Google Flow(수동)', 'Google Drive'],
  '커리어·학습부': ['Cloudflare Pages', 'PDF 생성기', '공식 대학원 요강 링크', 'SpeakFlow'],
  정보부: ['RSS·공개 뉴스', '기상청·재난문자', '공개 OSINT', 'Apple Weather·AirKorea'],
  일정관리부: ['Google Calendar', 'NAVER Calendar', 'TimeTree (Wonderful 3)', 'Maps'],
  비용관리부: ['Cloudflare 한도 알림', 'GitHub Actions 사용량', '0원 모드 게이트'],
  실익관리부: ['무료·할인·청년/안양시 혜택 추적', '공모전 상금 기대값 표'],
}

/** 서버 답을 정한 대로 돌려주고 나머지는 빈 성공 답을 준다. push는 auto에서 따로 정한다. */
function server(handler: (url: string, init?: RequestInit) => Response | Promise<Response>, push: object = { configured: false, count: 0 }) {
  return mockServer(handler, undefined, (url) => Response.json(url.startsWith('/api/push/') ? push : { configured: true, commands: [] }))
}
const base = async (url: string) => {
  if (url === '/api/providers') return Response.json({ configured: true, providers: ALL_ON })
  if (url === '/api/live') return Response.json({ rev: 0, items: [], at, events: [], agents: [{ id: 'pickle', seen: at }], checks: [], ...DUTY })
  if (url === '/api/agent/acting') return Response.json({ ok: true, ...DUTY })
  return Response.json({ configured: true, commands: [], messages: [] })
}

describe('v2.25.0 조직도 실제 사용 도구 태그', () => {
  it('ORG_STAFF의 11개 실·부 도구는 ORG.md의 ‘부서별 실제 사용 도구’와 글자까지 같다', () => {
    expect(UNITS).toHaveLength(11)
    for (const unit of UNITS) expect([...ORG_STAFF[unit.id].tools], unit.name).toEqual(ORG_MD_TOOLS[unit.name])
  })

  it('조직도 카드 11개 모두에 실제 사용 도구 태그가 붙고, 담당 AI·산하 팀과 겹치지 않는다', async () => {
    server(base)
    await openSigned('org')
    const tree = screen.getByRole('list', { name: '전사 조직도' })
    for (const unit of UNITS) {
      const tools = within(tree).getByRole('group', { name: `${unit.name} 실제 사용 도구` })
      expect([...tools.querySelectorAll('.tool-tag')].map((t) => t.textContent), unit.name).toEqual(ORG_MD_TOOLS[unit.name])
    }
    expect(tree.querySelectorAll('.org-tools')).toHaveLength(11)
    // 기존 배지·칩 수는 그대로다.
    expect(tree.querySelectorAll('.ai-badge')).toHaveLength(30)
    expect(tree.querySelectorAll('.team-chip')).toHaveLength(13 + 3)
  })

  it('부 상세 머리말(정보부)에도 실제 사용 도구 줄이 있다', async () => {
    server(base)
    await openSigned('intel')
    const head = screen.getByRole('heading', { level: 2, name: '정보부' }).parentElement!
    const staff = within(head).getByRole('group', { name: '산하 팀과 담당 AI' })
    const list = within(staff).getByRole('list', { name: '정보부 실제 사용 도구' })
    expect([...list.querySelectorAll('.tool-tag')].map((t) => t.textContent)).toEqual(ORG_MD_TOOLS['정보부'])
    expect(staff).toHaveTextContent('실제 도구')
  })
})

describe('v2.25.0 권한대행 설정: 총괄 AI 직접 선택 + 자동 교대 ON', () => {
  it('권한대행 설정 화면에 4순위 버튼과 자동 교대 ON이 있고, 누르면 채팅 없이 /api/agent/acting을 부른다', async () => {
    let duty: { acting: string; auto: boolean; transitions: { from: string; to: string; at: string; reason: string }[] } = { ...DUTY }
    const pins: unknown[] = []
    const paths: string[] = []
    server(async (url, init) => {
      paths.push(url)
      if (url === '/api/agent/acting') {
        const { ai } = JSON.parse(String(init?.body ?? '{}')) as { ai: string | null }
        pins.push(ai)
        const to = ai ?? 'pickle'
        duty = { acting: to, auto: ai === null, transitions: [{ from: duty.acting, to, at, reason: ai ? 'manual_override' : 'failback' }] }
        return Response.json({ ok: true, ...duty })
      }
      if (url === '/api/live') return Response.json({ rev: 0, items: [], at, events: [], agents: [{ id: 'pickle', seen: at }], checks: [], ...duty })
      return base(url)
    })
    await openSigned('overview')
    const region = screen.getByRole('region', { name: '권한대행 설정' })
    const picker = within(region).getByRole('group', { name: '총괄 AI 직접 선택' })
    await waitFor(() => expect(document.querySelector('.mode-now')).toHaveTextContent('대행 ON · 피클'))
    expect(picker).toHaveTextContent('자동 교대 ON')
    expect(within(picker).getByRole('button', { name: '자동 교대 ON' })).toHaveAttribute('aria-pressed', 'true')
    for (const name of ['피클 (1순위)', '클로드 듀엣 (2순위)', '뮤즈 (3순위)', 'GPT 닷츠 (4순위)']) expect(within(picker).getByRole('button', { name })).toHaveAttribute('aria-pressed', 'false')

    fireEvent.click(within(picker).getByRole('button', { name: '뮤즈 (3순위)' }))
    await waitFor(() => expect(document.querySelector('.mode-now')).toHaveTextContent('수동 · 뮤즈'))
    expect(pins).toEqual(['muse'])
    expect(JSON.parse(localStorage.getItem(DUTY_PREF)!)).toMatchObject({ acting: 'muse', auto: false })
    expect(within(picker).getByRole('button', { name: '뮤즈 (3순위)' })).toHaveAttribute('aria-pressed', 'true')
    expect(within(picker).getByRole('button', { name: '자동 교대 ON' })).toHaveAttribute('aria-pressed', 'false')
    expect(picker).toHaveTextContent('자동 교대 OFF')
    expect(picker).toHaveTextContent('지금: 자동 교대 OFF — 뮤즈 (3순위) 수동 고정')
    expect(screen.getByText(/총괄을 뮤즈로 고정했습니다/)).toBeVisible()
    // 채팅(AI 응답)은 부르지 않는다
    expect(paths).not.toContain('/api/chat')

    fireEvent.click(within(picker).getByRole('button', { name: '자동 교대 ON' }))
    await waitFor(() => expect(document.querySelector('.mode-now')).toHaveTextContent('대행 ON · 피클'))
    expect(pins).toEqual(['muse', null])
    await waitFor(() => expect(within(picker).getByRole('button', { name: '자동 교대 ON' })).toHaveAttribute('aria-pressed', 'true'))
    expect(picker).toHaveTextContent('지금: 자동 교대 ON')
  })

  it('로그인 전에는 버튼이 잠기고 안내를 적는다', async () => {
    server(base)
    open('overview')
    const picker = screen.getByRole('group', { name: '총괄 AI 직접 선택' })
    for (const name of ['피클 (1순위)', '클로드 듀엣 (2순위)', '뮤즈 (3순위)', 'GPT 닷츠 (4순위)', '자동 교대 ON']) expect(within(picker).getByRole('button', { name })).toBeDisabled()
    expect(picker).toHaveTextContent('로그인하면 앱 설정 화면에서 총괄 AI를 직접 고르고 자동 교대로 되돌릴 수 있어요')
  })
})

describe('v2.25.0 채팅 홈 잠금화면 완료 알림 1줄 권유', () => {
  const chatServer = (push: object) =>
    server(async (url) => {
      if (url.startsWith('/api/chat')) return Response.json({ configured: true, messages: [] })
      if (url.startsWith('/api/commands')) return Response.json({ configured: true, commands: [] })
      return base(url)
    }, push)

  it('구독 0대이고 서버가 보낼 수 있으면 채팅 홈에 1줄(잠금화면 완료 알림 받기 · 켜기)이 뜨고, 누르면 지원 안내를 보여 준다', async () => {
    chatServer({ configured: true, count: 0 })
    await openSigned('chat')
    const nudge = await screen.findByRole('region', { name: '잠금화면 완료 알림 안내' })
    expect(nudge).toHaveTextContent('잠금화면 완료 알림 받기 ·')
    const on = within(nudge).getByRole('button', { name: '켜기' })
    fireEvent.click(on)
    expect(await within(nudge).findByRole('status')).toHaveTextContent('이 브라우저는 알림을 지원하지 않아요')
  })

  it('구독 기기가 1대 이상이면 권유를 숨기고, 서버에 VAPID 키가 없어도 숨긴다', async () => {
    chatServer({ configured: true, count: 1 })
    await openSigned('chat')
    await screen.findByRole('heading', { name: '비서실 채팅' })
    await waitFor(() => expect(screen.queryByRole('region', { name: '잠금화면 완료 알림 안내' })).toBeNull())
  })

  it('서버가 알림을 보낼 수 없으면(configured:false) 구독 0대여도 권유하지 않는다', async () => {
    chatServer({ configured: false, count: 0 })
    await openSigned('chat')
    await screen.findByRole('heading', { name: '비서실 채팅' })
    await waitFor(() => expect(screen.queryByRole('region', { name: '잠금화면 완료 알림 안내' })).toBeNull())
  })

  it('로그인 전에는 권유를 띄우지 않는다', async () => {
    chatServer({ configured: true, count: 0 })
    open('chat')
    expect(await screen.findByRole('heading', { name: '비서실 채팅' })).toBeVisible()
    expect(screen.queryByRole('region', { name: '잠금화면 완료 알림 안내' })).toBeNull()
  })
})
