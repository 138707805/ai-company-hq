// 순수 고정 벽 public/wall.html — React 앱과 완전히 분리된 단일 HTML. 어떤 터치·새로고침·캐시에서도 흰 탭으로 넘어가지 않는다.
import { afterEach, describe, expect, it, vi } from 'vitest'
import headers from '../public/_headers?raw'
import manifest from '../public/manifest.webmanifest?raw'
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

  it('위 27dvh 비움 · 아래 max(env(safe-area-inset-bottom), 68px) 여백', () => {
    expect(styles).toContain('height:27dvh')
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

  it('모든 버튼은 0.5~2.5초 사이의 두 번째 탭에만 실행한다', () => {
    expect(script).toContain('var TAP_MS = 2500')
    expect(script).toContain('var GAP_MS = 500')
    expect(script).toContain("var HINT = '한 번 더 누르면 실행됩니다'")
    expect(script).toContain("btn.classList.add('armed')")
    expect(styles).toContain('.tap.armed .again{display:inline}')
    expect(buttons.length).toBe(10)
    for (const b of buttons) {
      const open = /<button\b[^>]*>/.exec(b)?.[0] ?? ''
      expect(open).toContain('class="tap')
      expect(open).toContain('type="button"')
      expect(open).toContain('data-key=')
      expect(b).toContain('<span class="again"')
      expect(b).toContain('한 번 더')
    }
    // 모든 버튼이 tapTwice에 연결된다(전환 버튼 셋과 조직도 칩 넷은 PICKS·CHIPS로 한 번에).
    expect(script.match(/tapTwice\(el\(/g)?.length).toBe(3)
    expect(script).toContain('PICKS.forEach(function (btn) { tapTwice(btn, ')
    expect(script).toContain('CHIPS.forEach(function (btn) { tapTwice(btn, ')
    // 정의 1 + el() 3 + PICKS·CHIPS 2
    expect(script.match(/tapTwice\(/g)?.length).toBe(6)
  })

  it('조직도 트리: CEO · 범용 → 지휘 체계 → 4AI 노드와 CSS 연결선', () => {
    expect(html).toContain('CEO · 범용')
    expect(html).toContain('id="lead-node"')
    expect(html).toContain('id="lead-name"')
    expect(html).toContain('id="lead-mode"')
    // 헤더 노드는 지휘 체계 상태만 말한다. 총괄 AI의 이름은 4AI 칩에서만 보인다.
    const leadNode = /<div class="node lead[\s\S]*?<\/div>/.exec(html)?.[0] ?? ''
    expect(leadNode).toContain('지휘 체계')
    expect(leadNode).not.toMatch(/총괄|피클|듀엣|뮤즈|닷츠/)
    // 4AI는 한 줄 4열 노드
    expect(styles).toContain('grid-template-columns:repeat(4,1fr)')
    for (const id of ['pickle', 'claude', 'muse', 'dots']) expect(html).toContain(`data-ai="${id}"`)
    for (const name of ['피클', '듀엣', '뮤즈', '닷츠']) expect(html).toContain(`<b>${name}</b>`)
    // 4AI 칩은 누를 수 있는 버튼이다(두 번 탭 → 그 AI로 총괄 고정). 연결선 CSS는 그대로다.
    expect(html).not.toMatch(/<div class="ai"/)
    for (const [id, name] of [['pickle', '피클'], ['claude', '듀엣'], ['muse', '뮤즈'], ['dots', '닷츠']] as const) {
      const chip = new RegExp(`<button type="button" class="tap ai" data-ai="${id}"[^>]*>`).exec(html)?.[0] ?? ''
      expect(chip).toContain(`data-key="${name}"`)
      expect(chip).toContain('aria-pressed="false"')
      expect(chip).toContain(`aria-label="${name}${id === 'pickle' || id === 'claude' ? '을' : '를'} 총괄로 고정 (두 번 탭)"`)
    }
    // 연결선: 세로 줄(.line) + 가로 분기선(.ais::before) + 각 노드 세로선(.ai::before)
    expect(styles).toContain('.line{display:block;width:2px;')
    expect(styles).toContain('.ais::before{content:\'\';position:absolute;')
    expect(styles).toContain('.ai::before{content:\'\';position:absolute;')
    expect(html.match(/class="line"/g)?.length).toBe(2)
    // 현재 총괄은 초록 테두리(lead-active), 상태 라벨
    expect(styles).toContain('.ai.lead-active{border-color:#4fd495')
    // 클로드 코드는 칩이 아니라 실무 바의 일이다. 칩에는 주황 상태가 없다.
    expect(styles).not.toMatch(/\.ai\.code|\.st \.run/)
    expect(styles).toMatch(/\.ai \.st\{[^}]*white-space:nowrap/)
    for (const label of ['총괄', '작업 중', '대기', '확인 중']) expect(script).toContain(`'${label}'`)
  })

  it('실무 바는 4AI 줄과 부서 카운트 사이에 있고, 지휘 체계에서 내려오는 세로 연결선으로 이어진다', () => {
    const body = new DOMParser().parseFromString(html, 'text/html')
    const exec = body.getElementById('exec-code')!
    expect(exec.previousElementSibling?.className).toBe('ais')
    expect(exec.nextElementSibling?.className).toBe('units')
    // 분기선(top:-10px)에서 나와 칩 줄을 지나 실무 바 윗변(바깥 여백 8px)까지 닿는다.
    expect(styles).toContain(".ais::after{content:'';position:absolute;top:-10px;bottom:-8px;left:50%;margin-left:-1px;width:2px;background:#3a3a48}")
    expect(styles).toMatch(/\.exec\{[^}]*min-height:24px;margin-top:8px/)
    // 로딩 전 문구는 칩과 같다.
    expect(exec.textContent).toBe('실무 · 클로드 코드 · 확인 중')
    expect(exec.getAttribute('role')).toBe('status')
    expect(exec.getAttribute('aria-label')).toBe('실무 클로드 코드')
  })

  it('실무 바는 버튼도 탭 대상도 아니다', () => {
    const exec = new DOMParser().parseFromString(html, 'text/html').getElementById('exec-code')!
    expect(exec.tagName).toBe('DIV')
    expect(exec.closest('button, .tap')).toBeNull()
    expect(exec.querySelector('button, a, .tap, .again, [tabindex]')).toBeNull()
    for (const name of ['tabindex', 'data-ai', 'data-pick', 'data-key']) expect(exec.hasAttribute(name)).toBe(false)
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

  it('진행 중 담당 AI 배지: 누구에게 시킨 일인지 색상 배지로 보여 준다', () => {
    expect(script).toContain('function ownerOf(c)')
    expect(script).toContain("who.className = 'who ' + owner.tone")
    expect(script).toContain("who.setAttribute('aria-label', '담당 ' + owner.name)")
    expect(script).toContain("return { name: '클로드 코드', tone: 'code' }")
    expect(styles).toContain('.who.code{color:#f0a44a')
    expect(script).toContain("return { name: '미지정', tone: 'none' }")
    for (const tone of ['pickle', 'claude', 'muse', 'dots', 'code', 'none']) expect(styles).toContain(`.who.${tone}{`)
    // 진행 중 목록 줄: 상태 태그 뒤에 담당 배지를, 이름 앞에 넣는다.
    expect(script).toContain('row.appendChild(tag);\n        row.appendChild(who);\n        row.appendChild(name);\n        row.appendChild(tm);')
    // 대기 목록에는 담당 배지를 달지 않는다.
    expect(script.match(/row\.appendChild\(who\)/g)?.length).toBe(1)
  })

  it('권한대행 전환: 위젯에 가리지 않는 자리에 붙고, 홈 화면 앱 아이콘의 바로가기로도 열린다', () => {
    expect(styles).toContain('.switch{position:sticky;top:27dvh;z-index:5;width:70vw')
    expect(html.indexOf('id="switch"')).toBeLessThan(html.indexOf('class="org"'))
    expect(JSON.parse(manifest).shortcuts).toMatchObject([{ name: '권한대행 전환', url: '/wall' }])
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

describe('권한대행 전환 동작', () => {
  type Duty = { ai: string; auto: boolean }
  const T0 = Date.parse('2027-01-01T00:10:00+09:00')
  const flush = async () => {
    for (let i = 0; i < 30; i++) await Promise.resolve()
  }
  const text = () => document.getElementById('acting-text')?.textContent
  const pressed = () => [...document.querySelectorAll<HTMLElement>('[data-pick][aria-pressed="true"]')].map((b) => b.dataset.pick)
  const tap = (pick: string) => document.querySelector<HTMLElement>(`[data-pick="${pick}"]`)!.click()
  const chipEl = (ai: string) => document.querySelector<HTMLElement>(`.ais .ai[data-ai="${ai}"]`)!
  const tapChip = (ai: string) => chipEl(ai).click()
  const pressedChips = () => [...document.querySelectorAll<HTMLElement>('.ais .ai[aria-pressed="true"]')].map((b) => b.dataset.ai)
  async function chipTwice(ai: string) {
    tapChip(ai)
    vi.setSystemTime(Date.now() + 800)
    tapChip(ai)
    await flush()
  }

  /** 서버의 지금 총괄(duty)을 흉내 내고 벽을 연다. */
  async function open(duty: Duty, pin: (ai: string | null) => Response | Promise<Response> = (ai) => {
    Object.assign(duty, ai ? { ai, auto: false } : { auto: true })
    return Response.json({ ok: true, acting: duty.ai, auto: duty.auto })
  }) {
    vi.useFakeTimers({ now: T0 })
    const sent: unknown[] = []
    const fetched = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/agent/acting') {
        const body = JSON.parse(String(init?.body)) as { ai: string | null }
        sent.push(body)
        return pin(body.ai)
      }
      return Response.json(url === '/api/handover' ? { packet: { acting: { ...duty } } } : { commands: [] })
    })
    vi.stubGlobal('fetch', fetched)
    const listen = vi.spyOn(document, 'addEventListener').mockImplementation(() => {}) // 앞 시험의 벽이 함께 깨지 않게 한다.
    document.body.innerHTML = /<body>([\s\S]*?)<script>/.exec(html)![1]
    new Function(script)()
    await flush()
    return { sent, fetched, wake: () => (listen.mock.calls.at(-1)![1] as () => void)() }
  }
  async function pickTwice(pick: string) {
    tap(pick)
    vi.setSystemTime(Date.now() + 800)
    tap(pick)
    await flush()
  }

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    document.body.innerHTML = ''
  })

  it('지금 상태를 보여 주고, 듀엣 고정 → 대행 ON 순서로 바꾸면 바뀐 상태가 버튼 위에 뜬다', async () => {
    const { sent } = await open({ ai: 'pickle', auto: false })
    expect(text()).toBe('○ 권한대행 OFF · 수동 고정')
    expect(pressed()).toEqual(['pickle'])
    await pickTwice('claude')
    expect(sent).toEqual([{ ai: 'claude' }])
    expect(text()).toBe('✓ 바꿨습니다 · 듀엣 고정')
    expect(pressed()).toEqual(['claude'])
    await pickTwice('auto')
    expect(sent).toEqual([{ ai: 'claude' }, { ai: null }])
    expect(text()).toBe('✓ 바꿨습니다 · 권한대행 ON · 듀엣')
    expect(pressed()).toEqual(['auto'])
  })

  it('조직도 4AI 칩을 두 번 탭하면 그 AI로 고정되고, 칩과 상단 버튼의 aria-pressed가 함께 맞는다', async () => {
    const { sent } = await open({ ai: 'pickle', auto: false })
    expect(pressedChips()).toEqual(['pickle'])
    await chipTwice('muse')
    expect(sent).toEqual([{ ai: 'muse' }])
    expect(text()).toBe('✓ 바꿨습니다 · 뮤즈 고정')
    expect(pressedChips()).toEqual(['muse'])
    expect(pressed()).toEqual([])
    expect(chipEl('muse').classList.contains('lead-active')).toBe(true)
    expect(chipEl('muse').querySelector('.st')?.textContent).toBe('총괄')
    await chipTwice('dots')
    expect(sent).toEqual([{ ai: 'muse' }, { ai: 'dots' }])
    expect(text()).toBe('✓ 바꿨습니다 · 닷츠 고정')
    expect(pressedChips()).toEqual(['dots'])
    await pickTwice('claude')
    expect(sent).toEqual([{ ai: 'muse' }, { ai: 'dots' }, { ai: 'claude' }])
    expect(pressedChips()).toEqual(['claude'])
    expect(pressed()).toEqual(['claude'])
    await pickTwice('auto')
    expect(pressed()).toEqual(['auto'])
    expect(pressedChips()).toEqual([])
  })

  it('칩도 첫 탭은 무장만 하고, 빠른 두 번째 탭이나 시간이 지난 탭으로는 바뀌지 않는다', async () => {
    const { sent } = await open({ ai: 'pickle', auto: false })
    tapChip('dots')
    expect(sent).toEqual([])
    expect(chipEl('dots').classList.contains('armed')).toBe(true)
    expect(chipEl('dots').dataset.armed).toBe('닷츠')
    expect(chipEl('dots').querySelector('.again')?.textContent).toBe('한 번 더')
    expect(document.getElementById('toast')?.textContent).toBe('한 번 더 누르면 실행됩니다')
    vi.setSystemTime(Date.now() + 200)
    tapChip('dots')
    await flush()
    expect(sent).toEqual([])
    expect(chipEl('dots').classList.contains('armed')).toBe(true)
  })

  it('이미 그 AI로 고정돼 있으면 서버를 다시 부르지 않고 이미 고정됐다고 알려 준다', async () => {
    const { sent } = await open({ ai: 'muse', auto: false })
    expect(pressedChips()).toEqual(['muse'])
    await chipTwice('muse')
    expect(sent).toEqual([])
    expect(text()).toBe('이미 뮤즈 고정')
    expect(pressedChips()).toEqual(['muse'])
  })

  it('한 번 탭이나 화면 끄기용 빠른 두 번 탭으로는 바뀌지 않는다', async () => {
    const { sent } = await open({ ai: 'pickle', auto: false })
    tap('claude')
    vi.setSystemTime(Date.now() + 200)
    tap('claude')
    await flush()
    expect(sent).toEqual([])
    expect(document.querySelector('[data-pick="claude"]')?.classList.contains('armed')).toBe(true)
  })

  it('서버가 거절하면 바뀐 것처럼 보이지 않고, 401이면 로그인 화면을 연다', async () => {
    await open({ ai: 'pickle', auto: false }, () => Response.json({ error: 'db_missing' }, { status: 501 }))
    await pickTwice('claude')
    expect(text()).toBe('못 바꿨습니다 · db_missing')
    expect(pressed()).toEqual(['pickle'])
    vi.useRealTimers()
    await open({ ai: 'pickle', auto: false }, () => Response.json({ error: 'unauthorized' }, { status: 401 }))
    await pickTwice('claude')
    expect(document.getElementById('gate')?.hidden).toBe(false)
    expect(document.getElementById('app')?.hidden).toBe(true)
  })

  /** 인수인계 패킷과 명령 목록을 정해 연다. */
  async function openWall(packet: Record<string, unknown>, commands: unknown[]) {
    vi.useFakeTimers({ now: T0 })
    const fetched = vi.fn(async (url: string) => {
      if (url === '/api/handover') return Response.json({ packet })
      if (url.startsWith('/api/commands')) return Response.json({ commands })
      return Response.json({ unread: { count: 0 } })
    })
    vi.stubGlobal('fetch', fetched)
    vi.spyOn(document, 'addEventListener').mockImplementation(() => {})
    document.body.innerHTML = /<body>([\s\S]*?)<script>/.exec(html)![1]
    new Function(script)()
    await flush()
    return fetched
  }
  const goingRows = () =>
    [...document.querySelectorAll('#going-list li')].map((li) => ({
      name: li.querySelector('.name')?.textContent,
      who: li.querySelector('.who')?.textContent,
      cls: li.querySelector('.who')?.className,
      label: li.querySelector('.who')?.getAttribute('aria-label'),
      tag: li.querySelector('.tag')?.textContent,
    }))

  it('진행 중 항목마다 맡긴 AI의 색상 배지를 보여 준다(인수인계 패킷·명령 목록 모두)', async () => {
    const packet = {
      acting: { ai: 'pickle', auto: true },
      inProgress: [{ id: 'p1', status: 'running', text: '인수인계 패킷 작업', ai: ['pickle'], tool: '피클 직접 수정', division: 'dev', at: '2027-01-02T05:00:00.000Z', updatedAt: '2027-01-02T05:04:00.000Z' }],
      recentBlocked: [],
      recentDone: [],
    }
    const commands = [
      { id: 'c1', action: 'instruct', status: 'running', text: '공모전 초안 다듬기', ai: ['claude'], updatedAt: '2027-01-02T05:03:00.000Z' },
      { id: 'c2', action: 'instruct', status: 'queued', text: '두 AI 합동 점검', ai: ['muse', 'dots'], at: '2027-01-02T05:02:00.000Z' },
    ]
    await openWall(packet, commands)
    // 진행 중 칸은 최신 3건까지 보여 준다.
    expect(goingRows()).toEqual([
      { tag: '진행 중', name: '인수인계 패킷 작업', who: '피클', cls: 'who pickle', label: '담당 피클' },
      { tag: '진행 중', name: '공모전 초안 다듬기', who: '듀엣', cls: 'who claude', label: '담당 듀엣' },
      { tag: '대기', name: '두 AI 합동 점검', who: '뮤즈·닷츠', cls: 'who muse', label: '담당 뮤즈·닷츠' },
    ])
  })

  const chipSt = (ai: string) => chipEl(ai).querySelector('.st')?.textContent
  const execEl = () => document.getElementById('exec-code')!
  const execText = () => execEl().textContent
  /** 실제 스타일을 입혔을 때의 램프 색. */
  const lampOf = (box: Element) => {
    const sheet = document.createElement('style')
    sheet.textContent = styles
    document.head.append(sheet)
    const color = getComputedStyle(box.querySelector('.lamp')!).backgroundColor
    sheet.remove()
    return color
  }
  const ORANGE = 'rgb(240, 164, 74)' // #f0a44a
  const GRAY = 'rgb(60, 60, 70)' // #3c3c46
  const GREEN = 'rgb(79, 212, 149)' // #4fd495
  const leadText = () => document.getElementById('lead-node')!.textContent
  const packetOf = (acting: unknown, inProgress: unknown[] = []) => ({ acting, inProgress, recentBlocked: [], recentDone: [] })
  const ON = { ai: 'pickle', auto: true }
  /** 운영 API에 실제로 있는 모양: 맡긴 AI는 claude지만 도구가 클로드 코드다. */
  const codeJob = (id: string, status = 'running') => ({ id, action: 'instruct', status, text: id, ai: ['claude'], tool: 'Claude Code Opus 5.6 엑스트라', division: 'dev', by: 'pickle', at: '2027-01-02T05:00:00.000Z' })
  const duetJob = (id: string) => ({ id, action: 'instruct', status: 'running', text: id, ai: ['claude'], division: 'intel', at: '2027-01-02T05:00:00.000Z' })

  it.each([
    ['도구 Claude Code', { ai: ['claude'], tool: 'Claude Code Opus 5.6 엑스트라', division: 'dev', by: 'pickle' }],
    ['도구 소문자', { ai: ['claude'], tool: 'claude code' }],
    ['도구 한글', { ai: ['claude'], tool: '클로드 코드' }],
    ['도구 OPUS', { ai: ['claude'], tool: 'OPUS 5.6' }],
    ['메모 세션 주소', { ai: ['claude'], note: '세션 https://Claude.ai/code/session_1' }],
    ['메모 한글', { ai: ['claude'], tool: '', note: '클로드 코드에서 진행' }],
    ['ai 배열', { ai: ['claude', 'Claude Code'] }],
  ])('클로드 코드 신호는 ai:[claude]보다 먼저다 — %s', async (_name, job) => {
    await openWall(packetOf(ON, [{ id: 's1', status: 'running', text: '일', at: '2027-01-02T05:00:00.000Z', ...job }]), [])
    expect(goingRows()).toEqual([{ tag: '진행 중', name: '일', who: '클로드 코드', cls: 'who code', label: '담당 클로드 코드' }])
    expect(chipSt('claude')).toBe('대기')
    expect(execText()).toBe('실무 · 클로드 코드 · 1건 실행 중')
  })

  it.each([
    ['개발부', { ai: ['claude'], division: 'dev' }],
    ['다른 도구·메모', { ai: ['claude'], tool: '클로드 듀엣 채팅', note: 'octopus 자료 조사' }],
  ])('신호가 없는 ai:[claude]는 듀엣 그대로다 — %s', async (_name, job) => {
    await openWall(packetOf(ON, [{ id: 's1', status: 'running', text: '일', at: '2027-01-02T05:00:00.000Z', ...job }]), [])
    expect(goingRows()).toEqual([{ tag: '진행 중', name: '일', who: '듀엣', cls: 'who claude', label: '담당 듀엣' }])
    expect(chipSt('claude')).toBe('작업 중')
    expect(execText()).toBe('실무 · 클로드 코드 · 대기')
  })

  it('클로드 코드가 2건 돌아도 듀엣 칩은 회색 대기이고, 실무 바가 주황으로 2건을 보여 준다', async () => {
    await openWall(packetOf(ON, [codeJob('a')]), [codeJob('b'), codeJob('q', 'queued')])
    expect(document.getElementById('going-count')?.textContent).toBe('3건')
    expect(chipSt('claude')).toBe('대기')
    expect(chipEl('claude').textContent).not.toContain('클로드 코드')
    expect(chipEl('claude').className).toBe('tap ai')
    expect(lampOf(chipEl('claude'))).toBe(GRAY)
    expect(execText()).toBe('실무 · 클로드 코드 · 2건 실행 중')
    expect(execEl().querySelector('.exec-st')?.textContent).toBe('2건 실행 중')
    expect(lampOf(execEl())).toBe(ORANGE)
  })

  it('실행 중인 클로드 코드가 없으면(대기뿐이면) 실무 바는 회색 대기다', async () => {
    await openWall(packetOf(ON), [codeJob('q', 'queued')])
    expect(chipSt('claude')).toBe('대기')
    expect(execText()).toBe('실무 · 클로드 코드 · 대기')
    expect(execEl().className).toBe('exec')
    expect(lampOf(execEl())).toBe(GRAY)
  })

  it('듀엣의 일은 듀엣 칩에, 클로드 코드의 일은 실무 바에 따로 센다', async () => {
    await openWall(packetOf(ON, [codeJob('a'), duetJob('d')]), [])
    expect(chipSt('claude')).toBe('작업 중')
    expect(lampOf(chipEl('claude'))).toBe(GREEN)
    expect(execText()).toBe('실무 · 클로드 코드 · 1건 실행 중')

    await openWall(packetOf({ ai: 'claude', auto: false }, [codeJob('a')]), [])
    expect(chipSt('claude')).toBe('총괄')
    expect(chipEl('claude').classList.contains('lead-active')).toBe(true)
    expect(execText()).toBe('실무 · 클로드 코드 · 1건 실행 중')
  })

  it('피클과 총괄은 4AI 칩 줄에서 한 번만 보인다', async () => {
    await openWall(packetOf(ON, [codeJob('a')]), [])
    expect(text()).toBe('● 권한대행 ON')
    expect(leadText()).toBe('지휘 체계 · 권한대행 ON')
    expect(document.getElementById('lead-node')?.classList.contains('tone-on')).toBe(true)
    expect(document.querySelector('.org')!.textContent!.match(/피클/g)).toHaveLength(1)
    expect(document.querySelector('.org')!.textContent!.match(/총괄/g)).toHaveLength(1)
    expect(chipEl('pickle').querySelector('b')?.textContent).toBe('피클')
    expect(chipSt('pickle')).toBe('총괄')
    expect(chipEl('pickle').classList.contains('lead-active')).toBe(true)

    await openWall(packetOf({ ai: 'pickle', auto: false }), [])
    expect(text()).toBe('○ 권한대행 OFF · 수동 고정')
    expect(leadText()).toBe('지휘 체계 · 직접 고정')
    expect(document.getElementById('lead-node')?.classList.contains('tone-manual')).toBe(true)

    await openWall(packetOf(null), [])
    expect(text()).toBe('○ 권한대행 확인 중')
    expect(leadText()).toBe('지휘 체계 · 확인 중')
  })

  it('맡긴 AI가 없으면 도구·부(클로드 코드) → by → 지금 총괄 순서로 담당을 정한다', async () => {
    await openWall({ acting: { ai: 'pickle', auto: true }, inProgress: [], recentBlocked: [], recentDone: [] }, [
      { id: 'c3', action: 'instruct', status: 'queued', text: '웹 빌드 고치기', tool: 'claude.ai/code Opus 5.6 엑스트라', division: 'dev', updatedAt: '2027-01-02T05:03:00.000Z' },
      { id: 'c4', action: 'instruct', status: 'running', text: '동향 조사', division: 'intel', by: 'dots', updatedAt: '2027-01-02T05:02:00.000Z' },
      { id: 'c5', action: 'instruct', status: 'queued', text: '분류 전 메모', division: 'intel', updatedAt: '2027-01-02T05:01:00.000Z' },
    ])
    expect(goingRows()).toEqual([
      { tag: '대기', name: '웹 빌드 고치기', who: '클로드 코드', cls: 'who code', label: '담당 클로드 코드' },
      { tag: '진행 중', name: '동향 조사', who: '닷츠', cls: 'who dots', label: '담당 닷츠' },
      { tag: '대기', name: '분류 전 메모', who: '피클', cls: 'who pickle', label: '담당 피클' },
    ])
  })

  it('AI도 도구도 총괄도 알 수 없으면 담당 배지에 미지정으로 적는다', async () => {
    await openWall({ acting: null, inProgress: [], recentBlocked: [], recentDone: [] }, [
      { id: 'u1', action: 'instruct', status: 'queued', text: '누가 맡았지', division: 'intel', at: '2027-01-02T05:00:00.000Z' },
    ])
    expect(goingRows()).toEqual([{ tag: '대기', name: '누가 맡았지', who: '미지정', cls: 'who none', label: '담당 미지정' }])
  })

  it('바꾸기 전에 떠난 읽기가 늦게 와도 옛 총괄로 되돌아가 보이지 않는다', async () => {
    const duty = { ai: 'pickle', auto: false }
    const { fetched, wake } = await open(duty)
    const real = fetched.getMockImplementation()!
    const held: (() => void)[] = []
    fetched.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url !== '/api/handover' || held.length) return real(url, init)
      const old = Response.json({ packet: { acting: { ...duty } } })
      return new Promise<Response>((done) => held.push(() => done(old)))
    })
    wake() // 읽기 시작
    await flush()
    await pickTwice('claude')
    held[0]()
    await flush()
    expect(pressed()).toEqual(['claude'])
  })
})
