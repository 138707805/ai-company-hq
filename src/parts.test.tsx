import { fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { APPS, DIVISIONS, UNITS } from './data'
import { TAB_IDS, divisionRoute, hashOf } from './history'
import Icon, { Logo, type IconName } from './Icon'
import { OSINT_GROUPS } from './osint'
import { CUTS, DOCS, FEEDS_OF, MAINTENANCE, RELEASES, STATUS_PAGES } from './parts'
import { QA_QUEUE } from './qa'
import { loadState } from './storage'

const open = (path: string) => {
  location.hash = `#/${path}`
  return render(<App />)
}
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
const names = (role: string) => screen.queryAllByRole(role).map((el) => el.getAttribute('aria-label') ?? el.textContent)
const rows = (list: string) => within(screen.getByRole('list', { name: list })).getAllByRole('listitem').map((li) => li.textContent)

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'], now: Date.parse('2026-12-25T17:10:00+09:00') })
})

describe('파트 자료', () => {
  it('문서와 편집본은 검수 큐의 항목을, 정보본부 파트는 있는 피드 묶음을 가리킨다', () => {
    const ids = QA_QUEUE.map((i) => i.id)
    for (const { qa } of [...DOCS, ...CUTS]) expect(ids).toContain(qa)
    expect(RELEASES.map((r) => r.projectId)).toEqual(['ironfront', 'today-space', 'vivi', 'ceo-hq'])
    for (const groups of Object.values(FEEDS_OF)) for (const id of groups) expect(OSINT_GROUPS.some((g) => g.id === id)).toBe(true)
  })
})

describe('예하 파트', () => {
  it.each(UNITS.flatMap((u) => u.parts.map((part) => [u.name, part, hashOf(divisionRoute(u.id).tab, divisionRoute(u.id))] as const)))('%s의 ‘%s’은 눌리는 버튼이고, 고른 것만 표시하며, 히스토리를 늘리지 않는다', (_, part, hash) => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response('', { status: 404 }))
    open(hash.slice(2))
    const push = vi.spyOn(history, 'pushState')
    const tree = within(screen.getByRole('list', { name: / 조직도$/ }))
    expect(tree.queryAllByRole('button', { pressed: true })).toHaveLength(0)
    press(part)
    expect(tree.getAllByRole('button', { pressed: true }).map((b) => b.textContent)).toEqual([part])
    if (hash === '#/security') return // 보안실은 패널을 열지 않고 해당 구역으로 옮겨 간다.
    expect(screen.getByRole('region', { name: `${part} 실무 패널` })).toBeVisible()
    press('전체 보기')
    expect(tree.queryAllByRole('button', { pressed: true })).toHaveLength(0)
    expect(screen.queryByRole('region', { name: `${part} 실무 패널` })).toBeNull()
    press(part)
    press(part) // 다시 누르면 풀린다.
    expect(tree.queryAllByRole('button', { pressed: true })).toHaveLength(0)
    expect(push).not.toHaveBeenCalled()
  })

  it('개발본부: 앱/웹과 게임/3D는 태그로 거르고, 테스트/PR/배포는 네 프로젝트의 현황을 보여 준다', () => {
    const releases = () => within(screen.getByRole('list', { name: '테스트·PR·배포 현황' }))
    const titles = () => releases().getAllByRole('heading', { level: 3 }).map((h) => h.textContent!.trim())
    open('projects?division=dev')
    press('앱/웹')
    expect([titles(), names('article')]).toEqual([['오늘우주', '범용 비서실 v2.13'], ['범용 비서실', '오늘우주']])
    expect(new URLSearchParams(location.hash.split('?')[1]).get('tag')).toBe('웹앱')
    press('게임/3D')
    expect([titles(), names('article')]).toEqual([['IRONFRONT v0.5.0', '비비의 찻잎 언덕 v6'], ['IRONFRONT', '비비의 찻잎 언덕']])
    press('테스트/PR/배포')
    expect(titles()).toEqual(['IRONFRONT v0.5.0', '오늘우주', '비비의 찻잎 언덕 v6', '범용 비서실 v2.13'])
    const card = within(releases().getAllByRole('listitem')[0])
    expect(card.getByText('테스트').parentElement).toHaveTextContent('미확인') // 확인하지 못한 값을 지어내지 않는다.
    expect(card.getByRole('link', { name: 'IRONFRONT PR 목록(새 탭)' })).toHaveAttribute('href', expect.stringMatching(/\/pulls$/))
    press('가동 중')
    expect(titles()).toEqual(['IRONFRONT v0.5.0', '범용 비서실 v2.13']) // 보드의 상태 필터도 함께 따른다.
    press('전체 보기')
    expect(location.hash).toBe('#/projects?status=active&division=dev')
    expect(names('article')).toEqual(['IRONFRONT', '범용 비서실'])
  })

  it('개발본부: 유지보수팀은 역할 네 가지와 보안실과의 분리, 앱 여덟 곳의 상태를 서버를 부르지 않고 보여 준다', () => {
    const fetched = vi.spyOn(globalThis, 'fetch')
    open('projects?division=dev&tag=게임')
    press('유지보수팀')
    expect(location.hash).toBe('#/projects?division=dev') // 앞서 고른 태그를 풀어 보드를 거르지 않는다.
    const panel = within(screen.getByRole('region', { name: '유지보수팀 실무 패널' }))
    expect(within(panel.getByRole('list', { name: '유지보수팀 역할' })).getAllByRole('heading').map((h) => h.textContent)).toEqual(['라이브 상태·헬스 점검', '서버·CI 장애 대응', '라이브러리·패치 업데이트', '깨진 링크·회귀 버그 수정'])
    for (const { body } of MAINTENANCE.roles) expect(panel.getByText(body)).toBeVisible()
    expect(panel.getByRole('region', { name: '보안실 원격·인프라팀과의 분리' })).toHaveTextContent('PC·계정·콘솔의 접근 권한은 보안실 원격·인프라팀이 관리합니다')
    const health = rows('배포 앱 헬스')
    expect(health).toHaveLength(8)
    // 실시간으로 받은 것이 없으면 손으로 확인한 날짜를 적고, 지금 접속된다고 하지 않는다.
    for (const [i, app] of APPS.entries()) expect(health[i]).toContain(`${app.name} 응답 200 · 2026-12-27실시간 미확인 · ${app.host} · 보안 헤더: ${app.headers[1]}`)
    for (const [name, url] of STATUS_PAGES) {
      const link = panel.getByRole('link', { name: `${name} 공식 상태 페이지(새 탭)` })
      expect(['href', 'target', 'rel'].map((a) => link.getAttribute(a))).toEqual([url, '_blank', 'noopener noreferrer'])
      expect(new URL(url).protocol).toBe('https:')
    }
    expect(screen.queryByRole('list', { name: '테스트·PR·배포 현황' })).toBeNull()
    press('테스트/PR/배포')
    expect(screen.getByRole('list', { name: '테스트·PR·배포 현황' })).toBeVisible()
    expect(fetched).not.toHaveBeenCalled()
  })

  it('다른 본부를 고른 보드에는 개발본부의 패널이 열리지 않고, 파트를 누르면 그 본부의 화면이 이어받는다', () => {
    open('projects?division=contest&tag=게임')
    expect(screen.queryByRole('region', { name: /실무 패널$/ })).toBeNull()
    press('모의심사')
    expect(location.hash).toBe('#/contests')
    expect(screen.getByRole('region', { name: '모의심사 실무 패널' })).toBeVisible()
  })

  it('공모전·전략본부: 후보는 마감순, 문서는 다섯 종, 확률은 공식이 아니라고 밝힌다', () => {
    open('contests')
    press('리서치·스캔')
    const targets = rows('출전 후보')
    expect(targets[0]).toMatch(/^Cell-Scientist.*D-13/)
    const days = targets.map((t) => Number(/D-(\d+)/.exec(t!)?.[1]))
    expect(days).toEqual([...days].sort((a, b) => a - b))
    press('제안서·HWPX')
    expect(rows('문서 폴리싱 현황')).toHaveLength(5)
    press('모의심사')
    expect(screen.getByText(/자체 추정이며 공식 확률이 아닙니다/)).toBeVisible()
    expect(rows('자체 추정 입상 확률')).toEqual([
      '사랑의열매 A 「복지 누락 영수증」10~20%', '사랑의열매 B 「수면 부채 상환소」8~15%', 'Cell-Scientist v38~15%', 'Orbit-Scientist7~14%', '상주 삼백야(三白夜) v35~12%', '대성 AI 광고 4편 (D v2 · C v1 · A v4 · B v3)4~8%', 'SafeLease × 첫선3~7%', '스토리리그 《윤초》 v22~5%', 'GenRank 「동네 호명부」1~3%',
    ])
  })

  it('영상·미디어본부: 콘티, Flow 크레딧, 편집본의 규격과 워터마크 게이트를 나눠 보여 준다', () => {
    open('media')
    press('콘티·대본')
    expect(rows('콘티·대본')).toHaveLength(5)
    expect(rows('콘티·대본')[0]).toContain('112초 22컷 대본·프롬프트 키트')
    expect(rows('콘티·대본')[1]).toContain('대성 D 《원이 온다, D-ON!》 콘티')
    press('Google Flow')
    const flow = screen.getByRole('article', { name: 'Google Flow 크레딧' })
    expect(flow).toHaveTextContent('0 / 50')
    expect(flow).toHaveTextContent('8초 · 720p')
    expect(flow).toHaveTextContent('10크레딧/생성')
    press('편집·믹싱')
    expect(names('article')).toEqual(['대성 D v2', '대성 C v1', '대성 A v4', '대성 B v3', '《윤초》 v2 1차'])
    for (const card of screen.getAllByRole('article')) for (const word of ['길이', '해상도', '용량', '음량', 'Veo 40×22px 워터마크 금지', '크레딧', '검수 요청됨']) expect(card).toHaveTextContent(word)
  })

  it('커리어·학습본부: 블라인드 점검은 저장되고 다시 열어도 남는다', () => {
    const { unmount } = open('career')
    press('SpeakFlow')
    expect(names('article')).toEqual(['SpeakFlow'])
    expect(screen.getByRole('article')).toHaveTextContent('585/585')
    press('포트폴리오·이직')
    fireEvent.click(screen.getByRole('checkbox', { name: '사진을 뺐다' }))
    expect(loadState().state.blind).toEqual(['photo'])
    expect(rows('이직 공고 파이프라인').length).toBeGreaterThan(0)
    unmount()
    open('career')
    press('포트폴리오·이직')
    expect(screen.getByRole('checkbox', { name: '사진을 뺐다' })).toBeChecked()
    expect(screen.getByRole('heading', { name: '블라인드 PDF 제출 점검 1/6' })).toBeVisible()
    press('시험·자격')
    expect(rows('시험·자격증').join()).toMatch(/정보처리기사.*오픽 IH/)
  })

  it('일정관리본부: 마감은 끝나지 않은 것만 가까운 순서로, 자동 알림은 등록한 일곱 건을 보여 준다', () => {
    open('schedule')
    press('캘린더·교대')
    expect(screen.getByRole('table')).toBeVisible()
    fireEvent.click(screen.getByRole('checkbox', { name: '팀 모임 완료 체크' }))
    press('마감 D-Day')
    expect(screen.queryByRole('table')).toBeNull()
    expect(screen.queryByRole('checkbox', { name: '팀 모임 완료 체크' })).toBeNull()
    press('자동 알림')
    expect(rows('자동 예약').map((r) => r!.replace(/지시$/, ''))).toEqual([
      '아침 브리핑 매일 08:30', '주간 CEO 보고 매주 일 20:00', 'GenRank 6차 재제출 D-11회 · 2026-12-26 07:10 제출 완료로 종료', '새벽 4시 대기 작업 자동 재개 매일 04:05', '범용 비서실 명령큐·PR 자동 감지 15분마다', '지메일 스팸함 감시 8시간마다', '모두의AI 답변 확인 8시간마다',
    ])
  })

  it('비용관리본부: 파트마다 맡은 카드만 남긴다', () => {
    open('costs')
    press('Claude/API')
    expect(names('article')).toEqual(['Claude Console API', 'Claude Code 웹'])
    expect(rows('만료 경보').join()).toMatch(/firelee-interview 키 D-5.*프로모션 크레딧 \$19\.84 D-10.*Fable 초기화권 D-74/)
    press('GH Actions')
    expect(names('article')).toEqual(['GitHub Actions'])
    for (const text of ['2,000', 'earth-watch-ai #76', 'satellite-attitude-training #3', '725']) expect(screen.getByRole('article')).toHaveTextContent(text)
    press('CF/Flow')
    expect(names('article')).toEqual(['Cloudflare Workers', 'Google Flow', 'Gemini / Workers AI'])
    expect(screen.getByRole('article', { name: 'Cloudflare Workers' })).toHaveTextContent('version d74f9fae')
  })

  it.each([['계정 점검', '계정 점검표'], ['헤더·시크릿', '전 앱 관리 대시보드'], ['Dependabot/CVE', 'Dependabot·CVE 현황'], ['로컬 포렌식', '로컬 포렌식·암호학 분석실'], ['KV 검문', 'KV 직결 현황'], ['원격·인프라', '관리자 콘솔 직행 허브']])('보안실: ‘%s’은 ‘%s’ 구역으로 초점을 옮기고 그곳만 짚는다', async (part, title) => {
    open('security')
    press(part)
    const target = screen.getByRole('region', { name: title })
    await vi.waitFor(() => expect(target).toHaveFocus())
    expect([...document.querySelectorAll('.picked')]).toEqual([target])
  })

  it('보안실의 시크릿 탐지는 브라우저 안에서만 찾고, 찾은 값은 가려서 보여 준다', () => {
    const fetched = vi.spyOn(globalThis, 'fetch')
    open('security')
    const card = within(screen.getByRole('article', { name: '텍스트 시크릿 탐지' }))
    const value = `ghp_${'a1'.repeat(18)}`
    fireEvent.change(card.getByLabelText('검사할 텍스트'), { target: { value: `첫 줄\nkey ${value}` } })
    expect(card.getByRole('status')).toHaveTextContent('시크릿 의심 1건')
    expect(card.getByText('2번째 줄').parentElement).toHaveTextContent('ghp_…(40자)')
    fireEvent.change(card.getByLabelText('검사할 텍스트'), { target: { value: '평범한 글' } })
    expect(card.getByRole('status')).toHaveTextContent('시크릿 의심 0건')
    expect(fetched).not.toHaveBeenCalled()
  })
})

describe('정보본부 파트', () => {
  const titles = () => within(screen.getByRole('region', { name: /^공개 OSINT/ })).getAllByRole('heading', { level: 3 }).map((h) => h.textContent)
  const osint = () => {
    const item = (id: string) => ({ title: `${id} 소식`, url: `https://example.com/${id}`, source: '출처', publishedAt: '2026-12-25T00:00:00Z', summary: '요약' })
    return Response.json({ configured: true, osint: { updatedAt: '2026-12-25T00:00:00Z', groups: Object.fromEntries(OSINT_GROUPS.map((g) => [g.id, [item(g.id)]])) } })
  }

  it('처음 누를 때 한 번만 불러오고, 파트에 맞는 묶음만 남긴다', async () => {
    const fetched = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => osint())
    open('intel')
    expect(fetched).not.toHaveBeenCalled()
    press('사이버방어팀')
    expect(await screen.findByRole('link', { name: 'cyber 소식(새 탭)' })).toBeVisible()
    expect(fetched.mock.calls.map((c) => c[0])).toEqual(['/api/osint'])
    expect(titles()).toEqual(['보안·CVE'])
    for (const [part, ids] of Object.entries(FEEDS_OF).toReversed().slice(1)) {
      press(part)
      expect(titles()).toEqual(OSINT_GROUPS.filter((g) => ids.includes(g.id)).map((g) => g.title))
      for (const id of ids) expect(screen.getByRole('link', { name: `${id} 소식(새 탭)` })).toBeVisible()
    }
    expect(fetched).toHaveBeenCalledTimes(1)
    press('전체 보기')
    expect(titles()).toHaveLength(4)
    press('피드 불러오기')
    expect(fetched).toHaveBeenCalledTimes(2)
  })

  it('불러오지 못하면 사유와 그 묶음의 공개 피드 링크를 보여 주고, 파트를 바꿔도 다시 부르지 않는다', async () => {
    const fetched = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => { throw new TypeError('failed') })
    open('intel')
    press('OSINT팀')
    expect(screen.getByText('불러오는 중입니다')).toBeVisible()
    expect(await screen.findByText('KV가 연결되지 않아 로컬 모드로 동작합니다. 아래 공개 피드를 직접 여세요.')).toBeVisible()
    const group = OSINT_GROUPS.find((g) => g.id === 'world')!
    expect(within(screen.getByRole('list', { name: `${group.title} 공개 피드` })).getAllByRole('link')).toHaveLength(group.feeds.length)
    press('사이버방어팀')
    expect(titles()).toHaveLength(1)
    expect(fetched).toHaveBeenCalledTimes(1)
  })
})

describe('아이콘과 로고', () => {
  it('모든 화면에 저마다 다른 아이콘이 있고, 한 가지 획으로 그린다', () => {
    const shapes = TAB_IDS.map((id) => {
      const svg = render(<Icon name={id as IconName} />).container.querySelector('svg')!
      expect(Object.fromEntries(['viewBox', 'fill', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'aria-hidden'].map((a) => [a, svg.getAttribute(a)]))).toEqual({
        viewBox: '0 0 24 24', fill: 'none', 'stroke-width': '1.6', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true',
      })
      return svg.querySelector('path')!.getAttribute('d')
    })
    expect(new Set(shapes).size).toBe(TAB_IDS.length)
    expect(shapes).not.toContain(null)
  })

  it('로고와 파비콘은 같은 마크이고, 이름을 가리지 않는다', async () => {
    const { default: favicon } = await import('../public/favicon.svg?raw')
    const { container } = render(<Logo />)
    for (const path of container.querySelectorAll('path')) expect(favicon).toContain(path.getAttribute('d'))
    open('overview')
    expect(document.querySelector('header .logo')).toHaveAttribute('aria-hidden', 'true')
    expect(screen.getByRole('heading', { level: 1 })).toHaveAccessibleName(/범용 비서실/)
    const nav = within(screen.getByRole('navigation')).getAllByRole('link')
    expect(nav).toHaveLength(15)
    for (const link of nav) expect(link.querySelectorAll('svg')).toHaveLength(1)
  })
})

it('여덟 본부와 세 직속은 모두 실무 파트를 셋 이상 두고, 정보본부는 예하 네 팀을 둔다', () => {
  expect(UNITS).toHaveLength(DIVISIONS.length + 3)
  for (const u of UNITS) expect(u.parts.length).toBeGreaterThanOrEqual(3)
})
