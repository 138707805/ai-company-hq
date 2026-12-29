// 순수 고정 벽 public/wall.html — React 앱과 완전히 분리된 단일 HTML. 어떤 터치·새로고침·캐시에서도 흰 탭으로 넘어가지 않는다.
import { describe, expect, it } from 'vitest'
import headers from '../public/_headers?raw'
import redirects from '../public/_redirects?raw'
import swCode from '../public/sw.js?raw'
import html from '../public/wall.html?raw'

const script = /<script>([\s\S]*?)<\/script>/.exec(html)?.[1] ?? ''
const buttons = [...html.matchAll(/<button\b[\s\S]*?<\/button>/g)].map((m) => m[0])
const styles = /<style>([\s\S]*?)<\/style>/.exec(html)?.[1] ?? ''

async function sha256(text: string) {
  const { createHash } = (await import('node:' + 'crypto')) as { createHash: (alg: string) => { update(s: string, enc: string): { digest(enc: string): string } } }
  return `sha256-${createHash('sha256').update(text, 'utf8').digest('base64')}`
}

describe('순수 고정 벽 /wall.html', () => {
  it('React 번들·서비스 워커·같은 창 이동이 없다', () => {
    expect(html).not.toMatch(/\/assets\//)
    expect(html).not.toContain('src/main')
    expect(html).not.toContain('serviceWorker')
    expect(html).not.toContain('location.href')
    expect(html).not.toContain('location.assign')
    expect(html).not.toContain('location.replace')
    expect(html).not.toContain('location.reload')
    expect(html).not.toMatch(/<a\b/)
    expect(html).not.toContain('onclick=')
    // 새 창은 target 없이 window.open(..., '_blank', 'noopener')로만 연다.
    expect(script.match(/window\.open\(/g)?.length).toBe(1)
    expect(script).toContain("window.open(path, '_blank', 'noopener,noreferrer')")
    expect(script).toContain("openNew('/#/overview?wall=0')")
    expect(script).toContain("openNew('/#/security?wall=0')")
  })

  it('배경은 영구 #060608 · 다크 고정 · 테마색', () => {
    expect(html).toContain('<meta name="color-scheme" content="dark">')
    expect(html).toContain('<meta name="theme-color" content="#060608">')
    expect(styles).toContain(':root{color-scheme:dark}')
    expect(styles.match(/background:#060608/g)?.length).toBeGreaterThanOrEqual(2) // html · body
  })

  it('위 22dvh 비움 · 아래 max(env(safe-area-inset-bottom), 68px) 여백', () => {
    expect(styles).toContain('height:22dvh')
    expect(styles).toContain('max(env(safe-area-inset-bottom), 68px)')
  })

  it('실시간 API 3개를 30초마다(보일 때만) 안전하게 읽는다', () => {
    for (const path of ["'/api/handover'", "'/api/commands?limit=15'", "'/api/relay?status=unread'"]) expect(script).toContain(path)
    expect(script).toContain('var EVERY = 30000')
    expect(script).toContain("credentials: 'same-origin'")
    expect(script).toContain("cache: 'no-store'")
    expect(script).toContain("document.addEventListener('visibilitychange', tick)")
  })

  it('401이면 검은 화면에 새 창에서 로그인하기 버튼만 보여 준다', () => {
    expect(script).toContain('=== 401')
    expect(script).toContain("el('app').hidden = flag")
    expect(script).toContain("el('gate').hidden = !flag")
    expect(html).toContain('새 창에서 로그인하기')
  })

  it('모든 버튼은 1.2초 안 두 번 탭(더블탭)만 실행한다', () => {
    expect(script).toContain('var TAP_MS = 1200')
    expect(script).toContain("var HINT = '한 번 더 누르면 실행됩니다'")
    expect(script).toContain("btn.classList.add('armed')")
    expect(styles).toContain('.tap.armed .again{display:inline}')
    expect(buttons.length).toBe(4)
    for (const b of buttons) {
      const open = /<button\b[^>]*>/.exec(b)?.[0] ?? ''
      expect(open).toContain('class="tap')
      expect(open).toContain('type="button"')
      expect(open).toContain('data-key=')
      expect(b).toContain('<span class="again"')
      expect(b).toContain('한 번 더')
    }
    // 모든 버튼이 tapTwice에 연결된다.
    expect(script.match(/tapTwice\(el\(/g)?.length).toBe(4)
  })

  it('4AI 2×2 칩과 3칸 카드, 필요한 라벨이 있다', () => {
    expect(html).toContain('grid-template-columns:1fr 1fr')
    for (const id of ['pickle', 'claude', 'muse', 'dots']) expect(html).toContain(`data-ai="${id}"`)
    for (const name of ['피클', '듀엣', '뮤즈', '닷츠']) expect(html).toContain(`<b>${name}</b>`)
    expect(html.match(/class="card"/g)?.length).toBe(3)
    for (const label of ['내 결재 대기', '진행 중', '오늘 실적 · AI 쪽지함', 'AI 쪽지함', '대행 ON · ', '수동 · ', '총괄', '작업 중', '확인 중']) expect(html).toContain(label)
  })

  it('무거운 그림자·애니메이션·외부 폰트·외부 요청이 없다', () => {
    expect(html).not.toMatch(/box-shadow|@keyframes|animation:|transition:|backdrop-filter/)
    expect(html).not.toMatch(/https?:\/\//)
    expect(html).not.toMatch(/fonts\.googleapis|@font-face|@import/)
  })

  it('_headers: /wall.html no-store · CSP가 이 인라인 스크립트 해시를 허용한다', async () => {
    expect(headers).toContain('/wall.html\n  Cache-Control: no-cache, no-store, must-revalidate')
    // index.html의 해시는 그대로 남는다.
    expect(headers).toContain("'sha256-3KRvtocQVYTvECR/RCPLADdVMY9Id72xr6h+z8L0p1k='")
    const hash = await sha256(script)
    expect(headers).toContain(`'${hash}'`)
    // 헤더 규칙은 경로마다 한 블록이어야 한다.
    const keys = headers.trim().split(/\n\n/).map((block) => block.split('\n')[0])
    expect(new Set(keys).size).toBe(keys.length)
  })

  it('_redirects: /wall.html을 /wall로 308 대신 200으로 그 자리에서 내준다', () => {
    const rules = redirects.split('\n').filter((line) => line.trim() && !line.trim().startsWith('#'))
    expect(rules).toContain('/wall.html /wall 200')
  })

  it('서비스 워커는 /wall · /wall/ · /wall.html을 가로채지 않는다', () => {
    const bypass = swCode.indexOf("pathname === '/wall' || pathname === '/wall/' || pathname === '/wall.html'")
    expect(bypass).toBeGreaterThan(-1)
    expect(bypass).toBeLessThan(swCode.indexOf("request.mode === 'navigate'"))
  })
})
