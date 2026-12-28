import { expect } from '@playwright/test'
import { go, logIn, openBoardDetails, test } from './fixtures'

const at = '2026-12-27T05:00:00.000Z'
const DUTY = { acting: 'pickle', auto: true, transitions: [] }
const liveJson = { rev: 0, items: [], at, events: [], agents: [{ id: 'pickle', seen: at }], checks: [], ...DUTY }

test('v2.24.0 조직도: 로그인하면 0원 AI 5곳의 서버 등록 상태(/api/providers)가 "독립 연동됨" 배지로 바뀐다', async ({ page }) => {
  await page.goto('/#/security')
  await logIn(page)
  await go(page, 'org')
  const tree = page.getByRole('list', { name: '전사 조직도' })
  const card = (name: string) => tree.locator('.node').filter({ has: page.getByRole('link', { name: `${name}, 화면 열기` }) })
  await expect(card('정보부').locator('.ai-badge')).toHaveText(['Claude· 도구', 'Workers AI· 도구', 'Gemini· 독립 연동됨', 'Groq· 독립 연동됨', '클로드 듀엣· 연결됨'])
  await expect(card('검수실').locator('.ai-badge')).toHaveText(['GPT 닷츠· 연결됨', 'Workers AI· 도구', 'OpenRouter :free· 독립 연동됨', '어사이드· 미연결', '클로드 듀엣· 연결됨'])
  await expect(card('영상·미디어부').locator('.ai-badge')).toHaveText(['클로드 코드· 도구', '내장 AI· 도구', 'Google Flow· 수동', 'Groq· 독립 연동됨'])
  await expect(card('공모전·전략부').locator('.ai-badge')).toHaveText(['Claude Code· 도구', 'Gamma· 독립 연동됨', '클로드 듀엣· 연결됨'])
  await expect(card('커리어·학습부').locator('.ai-badge')).toHaveText(['Claude Code· 도구', '피클· 연결됨', 'Gamma· 독립 연동됨'])
  await expect(tree.locator('.ai-badge.independent')).toHaveCount(6) // Groq 2 · OpenRouter 1 · Gemini 1 · Gamma 2
  // 배지 색 안내에 독립 연동이 있다
  const legend = page.getByRole('list', { name: '담당 AI 배지 안내' })
  await expect(legend).toContainText('독립 연동')
  await expect(legend.locator('li')).toHaveCount(5)
})

test('v2.24.0 AI 연결 화면: 무료 AI 5곳의 독립 연동 상태·시크릿 이름만 보여 주고, Venice는 비로그인 새 탭 링크만 둔다', async ({ page }) => {
  await page.goto('/#/security')
  await logIn(page)
  await page.route('**/api/live', (route) => route.fulfill({ json: liveJson }))
  await go(page, 'overview')
  await openBoardDetails(page)
  const list = page.getByRole('list', { name: '무료 AI 독립 연동 상태' })
  await expect(list).toBeVisible()
  await expect(list.locator(':scope > li')).toHaveCount(5)
  await expect(list).toContainText('독립 연동됨')
  for (const text of ['Groq', 'OpenRouter :free', 'Gemini', 'Gamma', 'GROQ_API_KEY', 'OPENROUTER_API_KEY', 'GEMINI_API_KEY', 'GAMMA_API_KEY', '채팅 폴백 2순위', '채팅 폴백 3순위', '채팅 폴백 4순위']) await expect(list).toContainText(text)
  await expect(list.locator('[data-provider="gamma"]')).not.toContainText('채팅 폴백')

  const venice = page.getByRole('group', { name: 'Venice AI 비로그인 보조' })
  await expect(venice).toBeVisible()
  await expect(venice).toContainText('비로그인 전용 · 공개 정보만')
  await expect(venice).toContainText('로그인·API 연동 없음')
  const link = venice.getByRole('link', { name: 'Venice 열기 (비로그인 · 공개 정보 전용)(새 탭)' })
  await expect(link).toHaveAttribute('href', 'https://venice.ai')
  await expect(link).toHaveAttribute('target', '_blank')
  await expect(link).toHaveAttribute('rel', 'noopener noreferrer')
  await expect(venice.locator('input, textarea')).toHaveCount(0) // 로그인·키 입력칸 없음
})

test('v2.24.0 채팅: 0원 AI 폴백 순서(Workers AI → Groq → OpenRouter :free → Gemini)와 답한 AI 표시', async ({ page }) => {
  const messages = [
    { id: 'm1', at: '2026-12-27T04:00:00.000Z', role: 'user', kind: 'question', text: '어느 AI가 답했어?' },
    { id: 'm2', at: '2026-12-27T04:00:01.000Z', role: 'secretary', kind: 'reply', via: 'ai', provider: 'groq', model: 'openai/gpt-oss-120b', text: 'Groq가 답했습니다.' },
    { id: 'm3', at: '2026-12-27T04:00:02.000Z', role: 'secretary', kind: 'reply', via: 'ai', model: '@cf/google/gemma-4-26b-a4b-it', text: '예전 기록입니다.' },
  ]
  await page.route('**/api/chat', (route) => (route.request().method() === 'GET' ? route.fulfill({ json: { configured: true, messages } }) : route.continue()))
  await page.goto('/#/security')
  await logIn(page)
  await page.goto('/#/chat')
  // v2.25.2: AI 배지·기술 설명은 기본 화면에 없고, 상단 안내 아이콘을 누르면 펼쳐진다.
  const info = page.getByRole('button', { name: '채팅 안내' })
  await expect(info).toBeVisible()
  await expect(page.getByRole('list', { name: '0원 AI 폴백 순서' })).toHaveCount(0)
  await expect(info).toHaveAttribute('aria-expanded', 'false')
  await info.click()
  await expect(info).toHaveAttribute('aria-expanded', 'true')
  const chain = page.getByRole('list', { name: '0원 AI 폴백 순서' })
  await expect(chain).toBeVisible()
  for (const text of ['1순위', 'Workers AI', '2순위', 'Groq', '3순위', 'OpenRouter :free', '4순위', 'Gemini', '연동됨']) await expect(chain).toContainText(text)
  await expect(chain.locator('li')).toHaveCount(4)
  await expect(page.getByText('Groq openai/gpt-oss-120b')).toBeVisible()
  await expect(page.getByText('Workers AI @cf/google/gemma-4-26b-a4b-it')).toBeVisible()
})

test('v2.24.0 실시간 연결: 새로고침해도 스스로 켜지고, "실시간 연결을 켰습니다" 배너와 "총괄 미확인" 깜빡임이 없다', async ({ page }) => {
  await page.addInitScript(() => {
    const seen = { mode: [] as string[], notice: [] as string[] }
    ;(window as unknown as { __seen: typeof seen }).__seen = seen
    const snap = () => {
      const mode = document.querySelector('.mode-now')?.textContent?.trim()
      if (mode && seen.mode.at(-1) !== mode) seen.mode.push(mode)
      const notice = document.querySelector('.notice')?.textContent?.trim() ?? ''
      if (notice && seen.notice.at(-1) !== notice) seen.notice.push(notice)
    }
    const boot = () => {
      if (!document.documentElement) return void setTimeout(boot, 0)
      new MutationObserver(snap).observe(document.documentElement, { subtree: true, childList: true, characterData: true })
      snap()
    }
    boot()
  })
  let liveCalls = 0
  await page.route('**/api/live', (route) => {
    liveCalls++
    return route.fulfill({ json: liveJson })
  })
  await page.goto('/#/security')
  await logIn(page)
  await go(page, 'overview')
  await expect(page.locator('.mode-now')).toHaveText(/대행 ON · 피클/)
  await expect(page.locator('.notice')).not.toContainText('실시간 연결을 켰습니다')
  await openBoardDetails(page)
  const live = page.getByRole('region', { name: '실시간 현황' })
  await expect(live).toContainText('마지막으로 받은 시각')

  // 새로고침: 첫 화면부터 캐시한 총괄을 보여 주고, /api/live를 스스로 한 번 더 부른다.
  await page.evaluate(() => {
    const s = (window as unknown as { __seen: { mode: string[]; notice: string[] } }).__seen
    s.mode.length = 0
    s.notice.length = 0
  })
  const before = liveCalls
  await page.reload()
  await expect.poll(() => liveCalls).toBeGreaterThan(before)
  await expect(page.locator('.mode-now')).toHaveText(/대행 ON · 피클/)
  await openBoardDetails(page)
  await expect(page.getByRole('region', { name: '실시간 현황' })).toContainText('마지막으로 받은 시각')
  await expect(page.getByRole('region', { name: '실시간 현황' }).getByRole('button', { name: '실시간 연결 켜기' })).toHaveCount(0)
  const seen = await page.evaluate(() => (window as unknown as { __seen: { mode: string[]; notice: string[] } }).__seen)
  expect(seen.mode.length).toBeGreaterThan(0)
  expect(seen.mode.join(' | ')).not.toContain('총괄 미확인')
  expect(seen.notice.join(' | ')).not.toContain('실시간 연결을 켰습니다')
  expect(await page.locator('body').textContent()).not.toContain('실시간 연결을 켜면 확인합니다')
})
