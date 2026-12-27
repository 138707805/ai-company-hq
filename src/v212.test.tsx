import { savePersonal } from './test-personal'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { APPS_CHECKED, DIRECTS, DIVISIONS, LAWS, PROJECTS, RULES, UNITS } from './data'
import { DIAGNOSED, ORGS, PERIOD, kpiOf, kpiText } from './diagnosis'
import { DISPATCH, DISPATCH_TITLE } from './dispatch'
import { TAB_IDS, parseHash } from './history'
import { CONSOLES, COST, MEASURED } from './ops'
import { OSINT_GROUPS } from './osint'
import { FEEDS_OF, INTEL_BOUNDS, INTEL_TEAMS } from './parts'
import { CHECKER, QA_HISTORY } from './qa'
import { mockServer } from './test-session'

const now = Date.parse('2026-12-27T04:30:00+09:00')
const open = (path: string) => {
  location.hash = `#/${path}`
  return render(<App />)
}
const region = (name: string) => screen.getByRole('region', { name })
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
/** 2.11까지의 이름. 붙여 적으면 이 파일도 옛 이름을 쓰는 것이 된다. */
const OLD = [['보안', '센터'], ['검수', '팀'], ['법무', '팀'], ['정보', '센터'], ['미디어제작', '부'], ['API 비용', '관리부']].map((w) => w.join(''))
/** 2.19에서 신설한 검수실 산하 3계층 팀 이름(~팀 규칙). 옛 1계층 이름과 달리 새 이름이므로 검사에서 뺀다. */
const NEW_TEAM = ['탈AI·자연스러움 검수', '팀'].join('')
/** 법무실 0원 법률 허브의 공공기관 이름(법제처 국가법령정보센터). 2.11까지의 부서 이름과 무관한 고유명사라 검사에서 뺀다. */
const LAW_CENTER = ['국가법령', '정보', '센터'].join('')
const withoutNewTeam = (text: string) => text.replaceAll(NEW_TEAM, '').replaceAll(LAW_CENTER, '')

beforeEach(() => void vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'], now }))
afterEach(() => void vi.restoreAllMocks())

describe('실 → 부 → 팀', () => {
  it('직속은 ~실, 실무 부는 ~부, 정보부 산하는 ~팀이다', () => {
    expect(DIRECTS.map((d) => [d.name, d.leader])).toEqual([['보안실', '보안실장 (직속)'], ['검수실', '검수실장 (직속)'], ['법무실', '법무실장 (직속)']])
    expect(DIVISIONS.map((d) => d.name)).toEqual(['개발부', '공모전·전략부', '영상·미디어부', '커리어·학습부', '정보부', '일정관리부', '비용관리부', '실익관리부'])
    for (const id of ['media', 'intel', 'cost']) {
      const u = DIVISIONS.find((d) => d.id === id)!
      expect(u.leader).toBe(`${u.name}장`)
    }
    for (const t of INTEL_TEAMS) expect(t.name).toMatch(/팀$/)
    expect(CHECKER).toBe('검수실(피클)')
  })

  it('열일곱 화면 어디에도 옛 이름이 없다', () => {
    expect(TAB_IDS).toHaveLength(17)
    for (const tab of TAB_IDS) {
      open(tab)
      for (const name of OLD) expect(withoutNewTeam(document.body.innerHTML), `${tab} ${name}`).not.toContain(name)
      cleanup()
    }
  })

  it('소스와 서버 문구에도 옛 이름은 주석 하나 말고 없다', () => {
    const files = import.meta.glob<string>(['/src/**/*.{ts,tsx,css}', '/functions/**/*.ts', '!/src/commands.test.ts'], { query: '?raw', import: 'default', eager: true })
    const code = (text: string) => text.replace(/\/\/.*$/gm, '')
    expect(Object.entries(files).filter(([, text]) => OLD.some((name) => withoutNewTeam(code(text)).includes(name))).map(([path]) => path)).toEqual([])
  })
})

describe('보안실 원격·인프라팀', () => {
  it('일곱째 콘솔은 Chrome 원격 데스크톱이고, 비밀번호나 PIN은 적지 않는다', () => {
    expect(CONSOLES).toHaveLength(7)
    expect(CONSOLES[6]).toEqual({ name: 'Chrome 원격 데스크톱', status: '온라인', check: '본인 Google 계정으로 직접 인증', links: [['원격 데스크톱', 'https://remotedesktop.google.com/access']] })
  })

  it('파트 버튼은 콘솔 허브로 초점을 옮기고, 화면을 열어도 아무 곳도 부르지 않는다', async () => {
    const fetched = mockServer()
    savePersonal()
    open('security')
    press('원격·인프라')
    const hub = region('관리자 콘솔 직행 허브')
    await vi.waitFor(() => expect(hub).toHaveFocus())
    expect(hub).toHaveClass('picked')
    expect(hub).toHaveTextContent('산하 원격·인프라팀: Chrome 원격 데스크톱(SAMPLE-PC)과 GitHub·Cloudflare·Google·Anthropic·Render·Naver Cloud/No-IP 관리자 콘솔 7곳 직행 허브를 관리합니다. 비밀번호·PIN·관리자 키는 웹앱에 저장하지 않으며 각 공식 페이지에서 본인 인증으로 직접 접속합니다.')
    const link = within(within(hub).getByRole('article', { name: 'Chrome 원격 데스크톱' })).getByRole('link')
    expect(['href', 'target', 'rel'].map((a) => link.getAttribute(a))).toEqual(['https://remotedesktop.google.com/access', '_blank', 'noopener noreferrer'])
    expect(fetched).not.toHaveBeenCalled()
  })
})

describe('정보부 4팀', () => {
  it('조직의 파트와 순서가 같고, 팀마다 공식 https 출처와 한계를 적는다', () => {
    expect(INTEL_TEAMS.map((t) => t.name)).toEqual(['OSINT팀', 'GEOINT·IMINT팀', '재난정보팀', '사이버방어팀'])
    expect(INTEL_TEAMS.map((t) => t.name)).toEqual(UNITS.find((u) => u.id === 'intel')!.parts)
    expect(INTEL_TEAMS.map((t) => t.output)).toEqual(['분쟁·위기징후 브리프', '공개 지형·영상 브리프', '재난·안전 알림 요약', '방어 대응 체크리스트'])
    expect(INTEL_TEAMS.map((t) => t.sources.length)).toEqual([4, 5, 5, 4])
    for (const t of INTEL_TEAMS) {
      for (const [name, url] of t.sources) expect([name.length > 0, new URL(url).protocol], url).toEqual([true, 'https:'])
      expect([t.role, t.collects, t.limit].every((text) => text.length > 10), t.name).toBe(true)
    }
    expect(INTEL_TEAMS[1].limit).toBe('무료 공개 자료만 다룹니다. 비공개·상업 정찰 영상, 실시간 추적·표적 식별은 절대 다루지 않습니다.')
    expect(INTEL_BOUNDS).toContain('비공개·상업 정찰 영상, 선제 공격·역공격·사이버전은 다루지 않습니다')
    expect(FEEDS_OF).toEqual({ 'OSINT팀': ['world', 'space', 'ai'], 'GEOINT·IMINT팀': ['space'], '재난정보팀': ['space'], '사이버방어팀': ['cyber'] })
    expect(OSINT_GROUPS).toHaveLength(4)
  })

  it('파트를 누르면 그 팀의 카드와 피드만 남고, 출처는 새 탭 링크다', () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ configured: false }))
    open('intel')
    expect(within(region('예하 4팀')).getAllByRole('article')).toHaveLength(4)
    for (const t of INTEL_TEAMS) {
      press(t.name)
      const [card, ...rest] = within(region('예하 4팀')).getAllByRole('article')
      expect([card.getAttribute('aria-label'), rest.length]).toEqual([t.name, 0])
      for (const text of [t.role, t.output, t.collects, '공식 출처', '한계', t.limit]) expect(card, t.name).toHaveTextContent(text)
      const links = within(within(card).getByRole('group', { name: `${t.name} 공식 출처` })).getAllByRole('link')
      expect(links.map((a) => [a.getAttribute('href'), a.getAttribute('target'), a.getAttribute('rel')])).toEqual(t.sources.map(([, url]) => [url, '_blank', 'noopener noreferrer']))
      const feeds = within(region(`공개 OSINT ${FEEDS_OF[t.name].length}묶음`)).getAllByRole('heading', { level: 3 })
      expect(feeds.map((h) => h.textContent)).toEqual(OSINT_GROUPS.filter((g) => FEEDS_OF[t.name].includes(g.id)).map((g) => g.title))
    }
  })
})

describe('업무 분배표와 RULES', () => {
  it('열한 행이 열한 조직을 한 번씩 맡고, 빈칸이 없으며, 담당은 새 이름으로 시작한다', () => {
    expect(DISPATCH.map((d) => d.no)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11])
    expect(new Set(DISPATCH.map((d) => d.unit))).toEqual(new Set(UNITS.map((u) => u.id)))
    for (const d of DISPATCH) {
      expect(d.keywords.length).toBeGreaterThan(0)
      expect([...d.keywords, d.automation, d.gate].every((text) => text.trim()), String(d.no)).toBe(true)
      expect(d.owner.startsWith(UNITS.find((u) => u.id === d.unit)!.name), d.owner).toBe(true)
    }
  })

  it.each([['org', DISPATCH_TITLE], ['charter', '업무 분배 매트릭스']])('#/%s의 ‘%s’는 네 열 열한 행의 표다', (tab, title) => {
    open(tab)
    const table = within(region(title)).getByRole('table', { name: DISPATCH_TITLE })
    expect(within(table).getAllByRole('columnheader').map((th) => th.textContent)).toEqual(['명령 키워드·유형', '담당 실·부·팀', '기본 자동화 경로', '승인 게이트'])
    const rows = within(table).getAllByRole('row').slice(1)
    expect(rows).toHaveLength(11)
    for (const [i, d] of DISPATCH.entries()) for (const text of [d.keywords.join('/'), d.owner, d.automation, d.gate]) expect(rows[i]).toHaveTextContent(text)
  })

  it('헌법 화면은 5대 헌법을 그대로 두고 제6조부터 제9조까지 잇는다', () => {
    expect(LAWS).toHaveLength(5)
    expect(RULES).toHaveLength(3)
    open('charter')
    const titles = screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)
    expect(titles.filter((t) => /^제\d조/.test(t!)).map((t) => t!.slice(0, 3))).toEqual(['제1조', '제2조', '제3조', '제4조', '제5조', '제7조', '제8조', '제9조'])
    expect(region('권한대행 서열과 자동 복귀')).toHaveTextContent('제6조')
    for (const [title, ...texts] of [
      ['제7조 무료 혜택·만료권 자동 소진(Use-It-or-Lose-It)', '비용 0원·계정 손실 0건', '04:10', '사후에 보고', '소속기관 승인', '예외는 없습니다'],
      ['제8조 신규 사이트 Google 로그인 우선 & 무응답 시 선행 처리', 'Google 로그인', '전체를 세우지 않고', '0원·안전 작업부터'],
      ['제9조 PC 의존 제거 & 클라우드 우선', 'claude.ai/code·GitHub·Cloudflare·볼트·클라우드 API', '[PC 대기]', '클라우드/워크스페이스'],
    ]) for (const text of texts) expect(screen.getByRole('heading', { level: 3, name: title }).closest('li'), title).toHaveTextContent(text)
  })

  it('조직진단과 명령창에서 업무 분배표로 간다', () => {
    open('diagnosis')
    expect(screen.getByRole('link', { name: '업무 분배표 보기' })).toHaveAttribute('href', '#/org')
    fireEvent.keyDown(document.body, { key: 'k', ctrlKey: true })
    const dialog = screen.getByRole('dialog')
    expect(dialog).toHaveTextContent('분류 기준: 전 부서 업무 분배표')
    expect(within(dialog).getByRole('link', { name: DISPATCH_TITLE })).toHaveAttribute('href', '#/org')
  })

  it('#/constitution은 헌법 화면의 다른 주소다', () => {
    expect(parseHash('#/constitution')).toBe('charter')
    expect(parseHash('#/charter')).toBe('charter')
  })
})

describe('2026-12-27의 자료', () => {
  it('기준일과 새로 확인한 값만 바뀌고, 다시 보지 못한 값은 그대로다', () => {
    expect([MEASURED, APPS_CHECKED, DIAGNOSED, PERIOD, COST.claude.week]).toEqual(['2026-12-27', '2026-12-27', '2026-12-27', '2026-12-21~27', 27])
    expect([COST.console.spent, COST.console.credit]).toEqual([171.78, 19.84])
    expect(PROJECTS.find((p) => p.id === 'ceo-hq')!.version).toBe('v2.16')
    expect(QA_HISTORY[0]).toEqual({
      id: 'ceo-hq-v2.15.0', name: '범용 비서실 v2.15.0', division: 'dev', verdict: 'pass', by: CHECKER, at: '2026-12-27 11:42', tests: '단위 1187/1187 · E2E 357/357 · 라이브 15/15',
      note: '0원 Web Push(BY 알림) · 홈 최상단 비서실 보고 · AI 업무 게시판 반영 수리 · 정보부 Claude · PR #29 · main 7861177 배포',
    })
    expect(QA_HISTORY[1]).toEqual({
      id: 'ceo-hq-v2.14.0', name: '범용 비서실 v2.14.0', division: 'dev', verdict: 'pass', by: CHECKER, at: '2026-12-27 10:23', tests: '단위 1112/1112 · E2E 345/345 · 라이브 13/13',
      note: '30일 로그인 유지 세션 쿠키 · 구버전 캐시 자동 차단 · 버전 배지 · PR #28 · main fe16954 배포',
    })
    expect(QA_HISTORY[2]).toEqual({
      id: 'ceo-hq-v2.13.0', name: '범용 비서실 v2.13.0', division: 'dev', verdict: 'pass', by: CHECKER, at: '2026-12-27 08:59', tests: '단위 1066/1066 · E2E 333/333 · 라이브 20/20',
      note: '명령창 모바일 중복 렌더 수리 · 서버 전송 상태·1탭 토큰 연결 · 개발부 유지보수팀 · PR #27 · main ea54b07 배포',
    })
    expect(QA_HISTORY[3]).toEqual({
      id: 'ceo-hq-v2.12.0', name: '범용 비서실 v2.12.0', division: 'dev', verdict: 'pass', by: CHECKER, at: '2026-12-27 04:55', tests: '단위 1042/1042 · E2E 325/325 · 라이브 18/18',
      note: '실→부→팀 명칭 통일 · 보안실 원격·인프라팀 · 정보부 4팀 · 업무 분배표 · PR #26 · main 30b3413 배포',
    })
    expect(QA_HISTORY[4]).toMatchObject({ id: 'ceo-hq-v2.11.0', tests: '단위 993/993 · E2E 309/309 · 라이브 17/17', at: '2026-12-27 00:25' })
  })

  it('조직진단은 열한 곳을 새 근거로 다시 계산한다', () => {
    const org = (id: string) => ORGS.find((o) => o.id === id)!
    expect(ORGS.map((o) => [o.id, o.score])).toEqual([
      ['security', 80], ['qa', 95], ['legal', 10], ['dev', 95], ['contest', 75], ['media', 75], ['career', 70], ['intel', 50], ['schedule', 70], ['cost', 45], ['benefits', 30],
    ])
    expect(kpiText(kpiOf(ORGS))).toMatch(/^실전 \d+ · 반자동 \d+ · 보강\/주의 \d+$/)
    expect(org('qa').outputs.join()).toContain('범용 비서실 v2.12.0(단위 1042/1042·E2E 325/325·라이브 18/18)')
    expect(org('dev').outputs.join()).toContain('범용 비서실 v2.1→v2.12')
    expect(org('dev').outputs.join()).toContain('산하 유지보수팀 신설(12-27)')
    expect(org('security').outputs.join()).toContain('산하 원격·인프라팀·관리자 콘솔 7곳')
    expect(org('intel').outputs.join()).toContain('예하 4팀(12-27)')
  })

  it('오늘은 어느 화면에도 갱신 필요가 없다', () => {
    for (const tab of ['overview', 'costs', 'security', 'benefits', 'diagnosis', 'intel']) {
      open(tab)
      expect(document.body, tab).toHaveTextContent('2026-12-27')
      expect(screen.queryByText('갱신 필요'), tab).toBeNull()
      cleanup()
    }
  })
})
