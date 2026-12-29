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
    expect(script).toContain("var ACTING_HINT = '한 번 더 누르면 권한대행을 전환합니다'")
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
    // 권한대행 버튼만 전용 안내 문구로 무장한다.
    expect(script).toContain("tapTwice(el('acting-btn'), toggleActing, ACTING_HINT)")
  })

  it('조직도 트리: CEO · 범용 → 총괄 → 4AI 노드와 CSS 연결선', () => {
    expect(html).toContain('CEO · 범용')
    expect(html).toContain('id="lead-node"')
    expect(html).toContain('id="lead-name"')
    expect(html).toContain('id="lead-mode"')
    expect(html).toContain('총괄 · ')
    // 4AI는 한 줄 4열 노드
    expect(styles).toContain('grid-template-columns:repeat(4,1fr)')
    for (const id of ['pickle', 'claude', 'muse', 'dots']) expect(html).toContain(`data-ai="${id}"`)
    for (const name of ['피클', '듀엣', '뮤즈', '닷츠']) expect(html).toContain(`<b>${name}</b>`)
    // 연결선: 세로 줄(.line) + 가로 분기선(.ais::before) + 각 노드 세로선(.ai::before)
    expect(styles).toContain('.line{display:block;width:2px;')
    expect(styles).toContain('.ais::before{content:\'\';position:absolute;')
    expect(styles).toContain('.ai::before{content:\'\';position:absolute;')
    expect(html.match(/class="line"/g)?.length).toBe(2)
    // 현재 총괄은 초록 테두리(lead-active), 상태 라벨
    expect(styles).toContain('.ai.lead-active{border-color:#4fd495')
    for (const label of ['총괄', '작업 중', '대기', '확인 중']) expect(script).toContain(`'${label}'`)
  })

  it('부서 진행 칩: 개발 · 공모전 · 실익 · 보안을 commands에서 실시간 반영(0건 어둡게, 활성 밝게)', () => {
    for (const [unit, label] of [['dev', '개발'], ['contest', '공모전'], ['benefits', '실익'], ['security', '보안']] as const) {
      expect(html).toContain(`data-unit="${unit}">${label} <b id="unit-${unit}">`)
    }
    expect(script).toContain("var UNITS = ['dev', 'contest', 'benefits', 'security']")
    expect(script).toContain('state.unitCounts[key]')
    expect(script).toContain("classList.toggle('hot', state.loaded && n > 0)")
    expect(styles).toContain('.unit.hot{border-color:#22493a')
  })

  it('권한대행 전용 큰 버튼: ON/OFF 라벨·끄기/켜기 힌트·실제 전환 호출', () => {
    const acting = buttons.find((b) => b.includes('id="acting-btn"')) ?? ''
    expect(acting).toContain('class="tap acting')
    expect(acting).toContain('id="acting-text"')
    expect(acting).toContain('id="acting-hint"')
    // ON: ● 권한대행 ON · 피클 (끄기 힌트, 초록) / OFF: ○ 권한대행 OFF (수동) (켜기 힌트, 노랑)
    expect(script).toContain("'● 권한대행 ON · '")
    expect(script).toContain("'○ 권한대행 OFF (수동)'")
    expect(script).toContain("hint = '끄기'")
    expect(script).toContain("hint = '켜기'")
    expect(styles).toContain('.acting.tone-on{border-color:#4fd495')
    expect(styles).toContain('.acting.tone-manual{border-color:#f0a44a')
    expect(script).toContain("fetch('/api/agent/acting'")
    expect(script).toContain('method: \'POST\'')
    expect(script).toContain("var body = turningOn ? { ai: null } : { ai: state.acting.ai }")
  })

  it('3칸 카드(내 결재 대기 · 진행 중 · 오늘 실적 · AI 쪽지함)가 그대로 있다', () => {
    expect(html.match(/class="card"/g)?.length).toBe(3)
    for (const label of ['내 결재 대기', '진행 중', '오늘 실적 · AI 쪽지함', 'AI 쪽지함']) expect(html).toContain(label)
  })

  it('무거운 그림자·애니메이션·외부 폰트·외부 요청이 없다', () => {
    expect(html).not.toMatch(/box-shadow|@keyframes|animation:|transition:|backdrop-filter/)
    expect(html).not.toMatch(/https?:\/\//)
    expect(html).not.toMatch(/fonts\.googleapis|@font-face|@import/)
  })

  it('상태 줄에 무인 폴백 엔진의 마지막 실제 실행을 정직하게 보여 준다(OK · 시험 OK · 오류 · 대기)', () => {
    expect(script).toContain('h.data.failover')
    expect(script).toContain('function failoverLabel()')
    expect(script).toContain("if (!f || !f.last) return '무인엔진 대기'")
    expect(script).toContain("if (!f.last.ok) return '무인엔진 오류 · ' + tm")
    expect(script).toContain("'무인엔진 ' + (f.last.trigger === 'force-test' ? '시험 OK' : 'OK') + ' · ' + tm")
    expect(script).toContain("' · ' + failoverLabel()")
    // 30초 자동 갱신 문구를 빼서 상태 줄을 한 줄로 유지한다.
    expect(script).not.toContain('30초마다 자동 갱신')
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
