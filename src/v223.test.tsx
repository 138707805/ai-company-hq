import { waitFor } from '@testing-library/react'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { signSession } from '../functions/api/hq'
import App from './App'
import { DIVISIONS, UNITS, type UnitId } from './data'
import { AI_KINDS, AI_KIND_LABEL, NO_TEAM, ORG_STAFF, aiStateOf, teamLabel } from './org'
import { GRAD_PROGRAMS, GRAD_TEAM } from './parts'
import { TOKEN, jar, mockServer } from './test-session'
import { LIVE_PREF } from './useLive'

const open = (tab = 'org') => {
  location.hash = `#/${tab}`
  return render(<App />)
}
const teamNames = (id: UnitId) => ORG_STAFF[id].teams.map(teamLabel)
const kinds = (id: UnitId) => ORG_STAFF[id].ais.map((a) => [a.name, a.kind])
const cardOf = (name: string) => screen.getByRole('list', { name: '전사 조직도' }).querySelector(`a[aria-label="${name}, 화면 열기"]`)!.parentElement!

describe('v2.23.0 조직도 산하 팀 칩과 담당 AI 배지', () => {
  it('열한 실·부의 산하 팀을 ORG.md 기준으로 적고, 커리어·학습부에 해외 대학원팀, 실익관리부에 마케팅팀 (예비 · 휴면)을 둔다', () => {
    expect(new Set(Object.keys(ORG_STAFF))).toEqual(new Set(UNITS.map((u) => u.id)))
    expect(teamNames('security')).toEqual(['원격·인프라팀'])
    expect(teamNames('qa')).toEqual(['탈AI·자연스러움 검수팀'])
    expect(teamNames('legal')).toEqual(['0원 법률 허브'])
    expect(teamNames('dev')).toEqual(['유지보수팀'])
    expect(teamNames('contest')).toEqual([])
    expect(teamNames('media')).toEqual([])
    expect(teamNames('career')).toEqual(['해외 대학원팀'])
    expect(teamNames('intel')).toEqual(['OSINT팀', 'GEOINT·IMINT팀', '재난정보팀', '사이버방어팀'])
    expect(teamNames('schedule')).toEqual(['캘린더 통합팀', '대외협력·예약팀', '건강관리팀'])
    expect(teamNames('cost')).toEqual([])
    expect(teamNames('benefits')).toEqual(['마케팅팀 (예비 · 휴면)'])

    // 해외 대학원팀: 해외 석사 전용 · 과정 셋 · 일정관리부 협업
    const grad = ORG_STAFF.career.teams[0].note
    for (const text of ['해외 석사과정', 'UT Austin MSAI', '조지아텍 OMSCS', 'UIUC Online MCS', '일정관리부']) expect(grad).toContain(text)
    expect(GRAD_TEAM.name).toBe('해외 대학원팀')
    expect(GRAD_TEAM.scope).toContain('해외 석사과정 전용')
    expect(GRAD_TEAM.partner).toContain('일정관리부 캘린더 통합팀')
    expect(GRAD_PROGRAMS.map((p) => p.name)).toEqual(['UT Austin MSAI', '조지아텍 OMSCS', 'UIUC Online MCS'])
    for (const p of GRAD_PROGRAMS) expect(p.url).toMatch(/^https:\/\//)

    // 실익관리부: 무료 증정·할인·쿠폰·청년/안양시/지원 혜택 자동 추적
    expect(ORG_STAFF.benefits.auto).toBe('무료 증정·할인·쿠폰·청년/안양시/지원 혜택 자동 추적')
    const benefits = DIVISIONS.find((d) => d.id === 'benefits')!
    expect(benefits.role).toContain('무료 증정·할인·쿠폰')
    expect(benefits.role).toContain('청년/안양시/지원 혜택')
    const career = DIVISIONS.find((d) => d.id === 'career')!
    expect(career.role).toContain('해외 석사과정')
    expect(career.parts).toContain('해외 대학원팀')
  })

  it('담당 AI를 실제 연결된 AI(연결됨)와 도구·수동·미연결로 정직하게 나눈다', () => {
    expect(AI_KINDS).toEqual(['connected', 'independent', 'tool', 'manual', 'unconnected'])
    expect(AI_KIND_LABEL).toEqual({ connected: '연결됨', independent: '독립 연동', tool: '도구', manual: '수동', unconnected: '미연결' })
    expect(kinds('qa')).toEqual([['GPT 닷츠', 'connected'], ['Workers AI', 'tool'], ['OpenRouter :free', 'independent'], ['어사이드', 'unconnected'], ['클로드 듀엣', 'connected']])
    expect(kinds('dev')).toEqual([['Claude Code', 'tool']])
    expect(kinds('media')).toEqual([['클로드 코드', 'tool'], ['내장 AI', 'tool'], ['Google Flow', 'manual'], ['Groq', 'independent']])
    expect(kinds('contest')).toEqual([['Claude Code', 'tool'], ['Gamma', 'independent'], ['클로드 듀엣', 'connected']])
    expect(kinds('career')).toEqual([['Claude Code', 'tool'], ['피클', 'connected'], ['Gamma', 'independent']])
    expect(kinds('intel')).toEqual([['Claude', 'tool'], ['Workers AI', 'tool'], ['Gemini', 'independent'], ['Groq', 'independent'], ['클로드 듀엣', 'connected']])
    expect(kinds('cost')).toEqual([['Workers AI', 'tool'], ['클로드 듀엣', 'connected']])
    // 듀엣은 어느 부에서든 연결했을 때만 동작한다고 적는다
    for (const id of ['contest', 'intel', 'cost', 'qa'] as const) expect(ORG_STAFF[id].ais.find((a) => a.aiId === 'claude')!.note).toContain('연결 시에만 동작')
    expect(kinds('schedule')).toEqual([['피클', 'connected']])
    expect(kinds('benefits')).toEqual([['피클', 'connected'], ['Workers AI', 'tool']])
    // 연결됨으로 적은 AI는 비서 AI 연결 id가 있다
    for (const u of UNITS) for (const ai of ORG_STAFF[u.id].ais) if (ai.kind === 'connected') expect(ai.aiId).toBeTruthy()
  })

  it('실시간 연결 목록에 신호가 없으면 연결됨 배지를 미연결로 바꾸고, 연결 전에는 ORG.md 기준 값을 쓴다', () => {
    const pickle = ORG_STAFF.career.ais.find((a) => a.aiId === 'pickle')!
    expect(aiStateOf(pickle)).toMatchObject({ kind: 'connected', label: '연결됨' })
    expect(aiStateOf(pickle, [{ id: 'pickle', seen: '2026-12-27T13:00:00.000Z' }]).kind).toBe('connected')
    expect(aiStateOf(pickle, [{ id: 'pickle', seen: null }])).toMatchObject({ kind: 'unconnected', label: '미연결' })
    expect(aiStateOf(pickle, [{ id: 'claude', seen: '2026-12-27T13:00:00.000Z' }])).toMatchObject({ kind: 'unconnected', label: '미연결' })
    const aside = ORG_STAFF.qa.ais.find((a) => a.aiId === 'aside')!
    expect(aiStateOf(aside, [{ id: 'pickle', seen: '2026-12-27T13:00:00.000Z' }])).toMatchObject({ kind: 'unconnected', label: '미연결' })
    // 도구·수동은 연결 목록과 상관없이 그대로다
    const flow = ORG_STAFF.media.ais.find((a) => a.name === 'Google Flow')!
    expect(aiStateOf(flow, [{ id: 'pickle', seen: null }])).toMatchObject({ kind: 'manual', label: '수동' })
  })

  it('조직도 카드마다 산하 팀 알약 칩과 색 배지(담당 AI)를 적고, 산하 팀이 없는 부는 자체 수행이라고 적는다', () => {
    mockServer()
    open('org')
    const tree = screen.getByRole('list', { name: '전사 조직도' })
    const chips = (name: string) => [...within(cardOf(name)).getByRole('group', { name: `${name} 산하 팀` }).querySelectorAll('.team-chip')].map((c) => c.textContent)
    const badges = (name: string) => [...within(cardOf(name)).getByRole('group', { name: `${name} 담당 AI` }).querySelectorAll('.ai-badge')].map((b) => [b.querySelector('.ai-name')!.textContent, b.className.replace('ai-badge ', ''), b.querySelector('.ai-kind')!.textContent])

    expect(chips('검수실')).toEqual(['탈AI·자연스러움 검수팀'])
    expect(chips('커리어·학습부')).toEqual(['해외 대학원팀'])
    expect(chips('정보부')).toEqual(['OSINT팀', 'GEOINT·IMINT팀', '재난정보팀', '사이버방어팀'])
    expect(chips('일정관리부')).toEqual(['캘린더 통합팀', '대외협력·예약팀', '건강관리팀'])
    expect(chips('공모전·전략부')).toEqual([NO_TEAM])
    expect(chips('영상·미디어부')).toEqual([NO_TEAM])
    expect(chips('비용관리부')).toEqual([NO_TEAM])
    expect(chips('실익관리부')).toEqual(['마케팅팀 (예비 · 휴면)'])
    expect(cardOf('실익관리부')).toHaveTextContent('무료 증정·할인·쿠폰·청년/안양시/지원 혜택 자동 추적')

    // 색 배지: 클래스가 종류(connected · tool · manual · unconnected)를 나타낸다
    expect(badges('검수실')).toEqual([
      ['GPT 닷츠', 'connected', '· 연결됨'],
      ['Workers AI', 'tool', '· 도구'],
      ['OpenRouter :free', 'independent', '· 확인 전'],
      ['어사이드', 'unconnected', '· 미연결'],
      ['클로드 듀엣', 'connected', '· 연결됨'],
    ])
    expect(badges('영상·미디어부')).toEqual([
      ['클로드 코드', 'tool', '· 도구'],
      ['내장 AI', 'tool', '· 도구'],
      ['Google Flow', 'manual', '· 수동'],
      ['Groq', 'independent', '· 확인 전'],
    ])
    expect(badges('커리어·학습부')).toEqual([
      ['Claude Code', 'tool', '· 도구'],
      ['피클', 'connected', '· 연결됨'],
      ['Gamma', 'independent', '· 확인 전'],
    ])
    expect(badges('정보부')).toEqual([
      ['Claude', 'tool', '· 도구'],
      ['Workers AI', 'tool', '· 도구'],
      ['Gemini', 'independent', '· 확인 전'],
      ['Groq', 'independent', '· 확인 전'],
      ['클로드 듀엣', 'connected', '· 연결됨'],
    ])

    // 열한 실·부 카드 모두에 산하 팀 칸과 담당 AI 배지가 있다
    for (const u of UNITS) {
      expect(within(cardOf(u.name)).getByRole('group', { name: `${u.name} 산하 팀` }), u.name).toBeInTheDocument()
      expect(within(cardOf(u.name)).getByRole('group', { name: `${u.name} 담당 AI` }).querySelectorAll('.ai-badge').length, u.name).toBe(ORG_STAFF[u.id].ais.length)
      expect(ORG_STAFF[u.id].ais.length, u.name).toBeGreaterThan(0)
    }
    // 옛 회색 한 줄 ‘예하 …’는 더 쓰지 않는다
    expect(tree.textContent).not.toContain('예하 ')

    // 배지 색 안내
    const legend = screen.getByRole('list', { name: '담당 AI 배지 안내' })
    expect(legend.querySelectorAll('li')).toHaveLength(5)
    expect(legend).toHaveTextContent('연결됨')
    expect(legend).toHaveTextContent('독립 연동')
    expect(legend).toHaveTextContent('도구')
    expect(legend).toHaveTextContent('수동')
    expect(legend).toHaveTextContent('미연결')
    expect(document.querySelectorAll('.ai-badge').length).toBe(Object.values(ORG_STAFF).reduce((n, s) => n + s.ais.length, 0))
  })

  it.each([
    ['career', '커리어·학습부'],
    ['intel', '정보부'],
    ['benefits', '실익관리부'],
    ['schedule', '일정관리부'],
    ['media', '영상·미디어부'],
    ['contests', '공모전·전략부'],
    ['costs', '비용관리부'],
    ['security', '보안실'],
    ['qa', '검수실'],
    ['legal', '법무실'],
    ['projects?division=dev', '개발부'],
  ])('#/%s 머리말 아래에 산하 팀 설명과 담당 AI 목록이 있다', (path, name) => {
    mockServer()
    open(path)
    const head = screen.getByRole('heading', { level: 2, name }).parentElement!
    const block = within(head).getByRole('group', { name: '산하 팀과 담당 AI' })
    expect(block).toBeVisible()
    expect(block.querySelectorAll('.unit-ai-list > li')).toHaveLength(ORG_STAFF[UNITS.find((u) => u.name === name)!.id].ais.length)
    const teams = ORG_STAFF[UNITS.find((u) => u.name === name)!.id].teams
    if (teams.length) {
      expect(block.querySelectorAll('.unit-team-list > li')).toHaveLength(teams.length)
      for (const t of teams) expect(block).toHaveTextContent(t.note)
    } else {
      expect(block).toHaveTextContent(NO_TEAM)
    }
    for (const ai of ORG_STAFF[UNITS.find((u) => u.name === name)!.id].ais) expect(block).toHaveTextContent(ai.name)
  })

  it('커리어·학습부 머리말과 해외 대학원팀 패널에 석사 전용 과정 셋, 일정관리부 협업, 선승인 게이트를 적는다', () => {
    mockServer()
    open('career')
    const head = screen.getByRole('heading', { level: 2, name: '커리어·학습부' }).parentElement!
    const block = within(head).getByRole('group', { name: '산하 팀과 담당 AI' })
    for (const text of ['해외 대학원팀', 'UT Austin MSAI', '조지아텍 OMSCS', 'UIUC Online MCS', '일정관리부', 'Claude Code', '피클', '연결됨']) expect(block, text).toHaveTextContent(text)

    fireEvent.click(screen.getByRole('button', { name: '해외 대학원팀' }))
    const panel = screen.getByRole('region', { name: '해외 대학원팀 실무 패널' })
    expect(panel).toHaveTextContent('해외 석사과정 전용')
    expect(panel).toHaveTextContent('지원 시기·마감일')
    expect(panel).toHaveTextContent('일정관리부 캘린더 통합팀과 협업')
    expect(panel).toHaveTextContent('최종 원서 제출·전형료 결제는 CEO 선승인')
    for (const p of GRAD_PROGRAMS) expect(within(panel).getByRole('link', { name: `${p.name} 공식 페이지(새 탭)` })).toHaveAttribute('href', p.url)
    expect(within(panel).getByRole('button', { name: '해외 대학원팀 지시' })).toBeVisible()
  })

  it('실시간으로 받은 연결 목록에 그 AI 신호가 없으면 조직도 배지도 미연결로 바꾼다', async () => {
    localStorage.setItem(LIVE_PREF, '1')
    mockServer(
      async (url) =>
        url === '/api/live'
          ? Response.json({ rev: 0, items: [], at: '2026-12-27T05:00:00.000Z', events: [], agents: [{ id: 'pickle', seen: null }, { id: 'claude', seen: '2026-12-27T13:00:00.000Z' }], checks: [], acting: null })
          : Response.json({ configured: true, commands: [] }),
      undefined,
      (url) => Response.json(url.startsWith('/api/push/') ? { configured: false, count: 0 } : { configured: true, commands: [] }),
    )
    jar.cookie = `hq_session=${(await signSession(TOKEN, Date.now())).value}`
    open('org')
    await waitFor(() => expect(screen.getByRole('group', { name: '커리어·학습부 담당 AI' })).toHaveTextContent('피클· 미연결'))
    expect(screen.getByRole('group', { name: '커리어·학습부 담당 AI' })).toHaveTextContent('Claude Code· 도구')
    expect(screen.getByRole('group', { name: '법무실 담당 AI' })).toHaveTextContent('클로드 듀엣· 연결됨')
  })
})
