import { PERSONAL, savePersonal } from './test-personal'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { CONTESTS, DIVISIONS, LEADERS, SECURITY_DIRECT, UNITS, type LeaderId, type UnitId } from './data'
import { reportOf, unitMetrics } from './ops'
import { DEFAULTS, loadState, type State } from './storage'

const kst = (text: string) => Date.parse(`${text}+09:00`)
const now = kst('2026-12-25T17:10:00')
const OWN: State = { ...DEFAULTS, personal: PERSONAL }
const texts = (id: LeaderId, change: Partial<State> = {}, at = now) => reportOf(id, { ...OWN, ...change }, at).map((l) => l.text)

const TITLES: Record<LeaderId, string> = {
  secretary: '총괄 비서실장',
  dev: '개발부장 (Claude Code)',
  contest: '공모전·전략부장',
  media: '영상·미디어부장',
  career: '커리어·학습부장',
  intel: '정보부장',
  schedule: '일정관리부장',
  cost: '비용관리부장',
  benefits: '실익관리부장',
  security: '보안실장 (직속)',
  qa: '검수실장 (직속)',
  legal: '법무실장 (직속)',
}

const PARTS: Record<UnitId, string[]> = {
  dev: ['앱/웹', '게임/3D', '테스트/PR/배포', '유지보수팀'],
  contest: ['리서치·스캔', '제안서·HWPX', '모의심사'],
  media: ['콘티·대본', 'Google Flow', '편집·믹싱'],
  career: ['SpeakFlow', '포트폴리오·이직', '시험·자격', '해외 대학원팀'],
  intel: ['OSINT팀', 'GEOINT·IMINT팀', '재난정보팀', '사이버방어팀'],
  schedule: ['캘린더·교대', '마감 D-Day', '자동 알림', '대외협력·예약팀', '건강관리팀'],
  cost: ['Claude/API', 'GH Actions', 'CF/Flow'],
  benefits: ['할인·쿠폰·적립', '멤버십 혜택', '만료 임박 무료 혜택', '지원금·학비감면', '공모전 상금 비교', '마케팅팀 (예비)'],
  security: ['계정 점검', '헤더·시크릿', 'Dependabot/CVE', '로컬 포렌식', 'KV 검문', '원격·인프라'],
  qa: ['규정·금지어', '수치·출처·테스트', '화면·워터마크·양식', '탈AI·자연스러움', 'CEO 선승인'],
  legal: ['복무·겸직', 'AI 약관·저작권·초상권', '개인정보·라이선스', '분쟁·고소·고발 초안'],
}

describe('조직과 책임자', () => {
  it('비서실, 여덟 부, 직속 보안실·검수실·법무실의 순서와 책임자 이름을 한 곳에서 정한다', () => {
    expect(LEADERS.map((l) => [l.id, l.leader])).toEqual(Object.entries(TITLES))
    expect(DIVISIONS.map((d) => d.name)).toEqual(['개발부', '공모전·전략부', '영상·미디어부', '커리어·학습부', '정보부', '일정관리부', '비용관리부', '실익관리부'])
    expect(SECURITY_DIRECT.leader).toBe('보안실장 (직속)')
  })

  it('열한 부·실의 실무 파트를 정한다', () => {
    expect(Object.fromEntries(UNITS.map((u) => [u.id, u.parts]))).toEqual(PARTS)
  })
})

describe('요약 보고', () => {
  it.each<[LeaderId, string, string, string]>([
    ['secretary', '가동 중 3 · 검수·승인 대기 3 · 완료 4 프로젝트, D-7 이내 마감 2건', '다음 일정 D-1 견본 방문 · 야간근무 겹침 4건 · sample-key D-4 만료', '검수·승인 대기 3건: Cell-Scientist·대성 AI 광고 4편·상주시 대표축제 HWPX'],
    ['dev', '활성 프로젝트 2개: IRONFRONT(45%)·범용 비서실(75%)', '검수·승인 대기 0건', '없음'],
    ['contest', '진행 공모전 3건, 가장 가까운 마감 Cell-Scientist D-13(2027.01.07 18:00)', '승인 대기 2건(Cell-Scientist·상주시 대표축제 HWPX) · 승인 필요 3건(Cell-Scientist·상주시·대성)', '승인 대기 2건 승인·제출 결재, 승인 필요 3건은 기관·대표 승인 후 제출'],
    ['media', '완료 자산 4편(대성 D v2·C v1·A v4·B v3, 최종 QA FAIL 0건)', '검수·제출 승인 대기 4편 · Google Flow 크레딧 0/50', '대성 D v2·C v1·A v4·B v3 검수·제출 승인'],
    ['career', '학습 앱 2개: SpeakFlow v11.0(585/585)·Orbit Academy(221/221)', '견본 시험 접수 D-25 · 이직 공고 3곳(견본 회사 가 ~1/6) · beomyong-portfolio 블라인드 경고', 'beomyong-portfolio 공개 페이지의 개인정보 처리 결정'],
    ['intel', '공개 OSINT 4묶음 · 공개 피드 21개', 'hq:osint 수집기 없음 — 즉시 요약은 동기화 현황 기준', '없음'],
    ['schedule', '남은 일정 8건 · 다음 D-1 견본 방문(2026.12.26 15:00)', '야간근무 겹침 4건: 견본 여행·Cell-Scientist·상주시·견본 이사', '승인 필요 1건: Cell-Scientist 사전제안서 마감(2027.01.07 18:00)'],
    ['cost', 'Claude 5h 32%·주간 27% · Console $171.78/$180(95%) · Actions 100% 소진', 'sample-key D-4 만료 · 남은 Console 한도 $8.22', 'sample-key 교체 승인(12/29 전)'],
    ['benefits', '만료가 정해진 무료 혜택 2건(Console 크레딧 D-10·Fable 초기화 D-74) · 지원금·학비감면 2건', '견본 포인트 미사용 · 할인·쿠폰·멤버십은 실측 전', '견본 포인트 사용 여부 확인 · 카드·통신·멤버십 포인트 만료일 확인'],
    ['security', '조치 완료 6건 · 감사 높음 0건(보통 4·낮음 5)', '남은 조치 2건: 31개 저장소 Dependabot 알림 꺼짐 · NCP STS 임시 키 확인', 'GitHub Code security에서 Dependabot 알림 켜기(대표 계정 작업) · 네이버 클라우드 콘솔에서 쓰는 STS 임시 키가 있는지 확인(대표 계정 작업)'],
    ['qa', '검수 큐 6건 · 검수 중 6 · 통과 0 · 반려 0', 'CEO 선승인 대기 6건 · 가장 가까운 마감 D-13 Cell-Scientist v3 폴리싱', '없음'],
    ['legal', '법무 점검 0/19 · 복무 0/4 · AI 약관 0/6 · 개인정보 0/4 · 분쟁 0/5', '확인 필요 19건 · 초안은 변호사 확인 전 자료', '복무·겸직 4건 소속기관 확인'],
  ])('기준일의 %s 보고 세 줄을 자료에서 계산한다', (id, ...expected) => {
    expect(reportOf(id, OWN, now).map((l) => l.label)).toEqual(['핵심 현황', '리스크·대기', 'CEO 결재 요청'])
    expect(texts(id)).toEqual(expected)
  })

  it('프로젝트를 승인하거나 보류하면 비서실과 그 부의 보고가 바뀐다', () => {
    const projects: State['projects'] = { 'daesung-ad': { status: 'done' }, ironfront: { status: 'review', progress: 50 }, speakflow: { status: 'review' } }
    expect(texts('secretary', { projects })[0]).toContain('가동 중 1 · 검수·승인 대기 4 · 완료 5 프로젝트')
    expect(texts('secretary', { projects })[2]).toBe('검수·승인 대기 4건: IRONFRONT·SpeakFlow·Cell-Scientist·상주시 대표축제 HWPX')
    expect(texts('dev', { projects })).toEqual(['활성 프로젝트 2개: IRONFRONT(50%)·범용 비서실(75%)', '검수·승인 대기 1건(IRONFRONT)', 'IRONFRONT 승인·보류 결재'])
    expect(texts('media', { projects }).slice(1)).toEqual(['Google Flow 크레딧 0/50', '없음'])
    expect(texts('career', { projects })[1]).toMatch(/^검수·승인 대기 1건\(SpeakFlow\) · /)
    expect(texts('career', { projects })[2]).toMatch(/^SpeakFlow 승인·보류 결재 · /)
    expect(texts('contest', { projects: { 'cell-scientist': { status: 'active' }, sangju: { status: 'active' } } }).slice(1)).toEqual(['승인 필요 3건(Cell-Scientist·상주시·대성)', '승인 필요 3건은 기관·대표 승인 후 제출'])
  })

  it('일정과 공모전의 완료, 운영 모드를 따른다', () => {
    const schedule = ['sample-visit', 'sample-paper', 'sample-exam']
    expect(texts('schedule', { schedule }).slice(0, 2)).toEqual(['남은 일정 5건 · 다음 D-8 견본 여행(2027.01.02)', '야간근무 겹침 4건: 견본 여행·Cell-Scientist·상주시·견본 이사'])
    expect(texts('secretary', { schedule })[1]).toMatch(/^다음 일정 D-8 견본 여행 · 야간근무 겹침 4건/)
    expect(texts('career', { personal: { ...PERSONAL, exams: [] } })[1]).toMatch(/^이직 공고 3곳/)

    const contests = { ...DEFAULTS.contests, done: ['cell-scientist'] }
    expect(texts('contest', { contests })[0]).toBe('진행 공모전 2건, 가장 가까운 마감 상주시 D-21(2027.01.15 18:00)')
    expect(texts('contest', { contests })[1]).toContain('승인 필요 2건(상주시·대성)')
    expect(texts('schedule', { contests })[2]).toBe('없음')

    expect(texts('secretary', { mode: 'lead' })).toEqual(texts('secretary'))
    expect(texts('secretary', { mode: 'duet' })[0]).toMatch(/ · 운영 모드 듀엣 비상$/)
  })

  it('기한이 지나면 지난 것을 빼고, 진행 중인 기간은 끝나는 때를 적는다', () => {
    expect(texts('schedule', {}, kst('2027-01-04T09:00:00'))[0]).toBe('남은 일정 6건 · 다음 진행 중 D-1 견본 여행(2027.01.05)')
    expect(texts('cost', {}, kst('2026-12-31T09:00:00')).slice(1)).toEqual(['sample-key 만료됨 · 남은 Console 한도 $8.22', 'sample-key 교체 승인(만료됨)'])
    const later = kst('2028-01-01T09:00:00')
    const done = { projects: Object.fromEntries(['cell-scientist', 'sangju', 'daesung-ad'].map((id) => [id, { status: 'done' as const }])) }
    expect(texts('contest', done, later)).toEqual(['진행 공모전 0건', '없음', '없음'])
    expect(texts('schedule', done, later)).toEqual(['남은 일정 0건', '없음', '없음'])
    expect(texts('secretary', done, later).slice(1)).toEqual(['sample-key 만료됨', '없음'])
  })

  it('직접 넣은 공모전도 세고, 길거나 많은 이름은 줄인다', () => {
    const mine = (id: number, name: string) => ({ id: `user-${id}`, name, deadline: '2026-12-29T10:00', tags: ['승인 필요' as const], memo: '' })
    const contests = { items: [mine(0, '새 공모전'), mine(1, '가'.repeat(80)), mine(2, '셋'), mine(3, '넷')], done: [], removed: [CONTESTS[0].id] }
    const [core, risk] = texts('contest', { contests })
    expect(core).toBe('진행 공모전 6건, 가장 가까운 마감 새 공모전 D-4(2026.12.29 10:00)')
    expect(risk).toContain(`승인 필요 6건(새 공모전·${'가'.repeat(23)}…·셋·넷·상주시 외 1건)`)
  })

  it('어떤 상태에서도 빈 값이나 금지 문구가 없다', () => {
    // 금지어를 그대로 적으면 privacy.test.ts에 걸리므로 유니코드 이스케이프로 쓴다.
    const banned = /\uC704\uC131|\uAD70|\uAD6D\uBC29|\uC9C1\uC7A5|\uBD80\uB300|\uC774\uBA54\uC77C|undefined|null|NaN|\p{Emoji_Presentation}/u
    for (const at of [now, kst('2027-01-04T09:00:00'), kst('2028-01-01T00:00:00')])
      for (const { id, leader } of LEADERS)
        for (const line of [leader, ...(id === 'secretary' ? [] : [...PARTS[id], unitMetrics(DEFAULTS, at)[id].text]), ...texts(id, {}, at), ...texts(id, { personal: undefined }, at)]) {
          expect(line, id).not.toMatch(banned)
          expect(line.trim(), id).not.toBe('')
        }
  })
})

describe('화면', () => {
  const open = (path: string) => {
    location.hash = `#/${path}`
    return render(<App />)
  }
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'], now })
    savePersonal()
  })

  it('#/overview(상황판)는 초슬림 3단이라 요약 보고 대신 숫자 칩·최근 보고·상세 현황을 둔다', () => {
    open('overview')
    expect(screen.queryByRole('region', { name: /요약 보고$/ })).toBeNull()
    expect(screen.getByRole('group', { name: '상황판 숫자 칩' })).toBeVisible()
    expect(screen.getByRole('region', { name: '최근 보고' })).toBeVisible()
    expect(document.querySelector('details.board-more')).not.toBeNull()
    expect(screen.getByRole('list', { name: '전사 조직도' })).toBeInTheDocument()
  })

  it.each<[string, Exclude<LeaderId, 'secretary'>]>([
    ['projects?division=dev', 'dev'], ['contests', 'contest'], ['media', 'media'], ['career', 'career'], ['intel', 'intel'], ['schedule', 'schedule'], ['costs', 'cost'], ['benefits', 'benefits'], ['security', 'security'], ['qa', 'qa'], ['legal', 'legal'],
  ])('#/%s의 제목 아래 첫 요약은 %s의 보고이고, 부라면 안쪽 조직도가 이어진다', (path, id) => {
    open(path)
    const card = screen.getByRole('region', { name: `${TITLES[id]} 요약 보고` })
    expect(card.previousElementSibling).toBe(screen.getAllByRole('heading', { level: 2 })[0].parentElement)
    expect([...card.querySelectorAll('dt, dd')].map((el) => el.textContent)).toEqual(reportOf(id, OWN, now).flatMap((l) => [l.label, l.text]))
    expect(card).toHaveTextContent('기준 시각 2026-12-25 17:10 KST · 현황과 실측 자료에서 자동 계산')
    const team = screen.queryByRole('list', { name: / 조직도$/ })
    expect(card.nextElementSibling).toBe(team)
    expect([...team!.querySelectorAll('.node')].map((n) => n.textContent)).toEqual([TITLES[id], ...PARTS[id]])
  })

  it.each(['projects', 'charter', 'org', 'diagnosis'])('부 화면이 아닌 #/%s에는 보고가 없다', (path) => {
    open(path)
    expect(screen.queryByRole('region', { name: /요약 보고$/ })).toBeNull()
  })

  it('프로젝트를 보류하면 같은 화면의 보고가 바로 바뀐다', () => {
    open('projects?division=dev')
    fireEvent.click(screen.getByRole('button', { name: 'IRONFRONT 보류' }))
    expect(screen.getByRole('region', { name: `${TITLES.dev} 요약 보고` })).toHaveTextContent('CEO 결재 요청IRONFRONT 승인·보류 결재')
  })

  it('조직도는 CEO, 총괄 비서실, 직속 보안실·검수실·법무실, 여덟 부를 잇고 칸마다 화면으로 가는 링크를 둔다', () => {
    open('org')
    expect(screen.queryByRole('list', { name: '부 이동' })).toBeNull()
    const tree = screen.getByRole('list', { name: '전사 조직도' })
    expect([...tree.querySelectorAll('.node > b')].map((b) => b.textContent)).toEqual(['CEO (범용)', '총괄 비서실', '보안실', '검수실', '법무실', ...DIVISIONS.map((d) => d.name)])
    expect([...tree.querySelectorAll('.waiting b')].map((b) => b.textContent)).toEqual(['공모전·전략부', '영상·미디어부'])
    expect(within(tree).getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(['#/overview', '#/security', '#/qa', '#/legal', '#/projects?division=dev', '#/contests', '#/media', '#/career', '#/intel', '#/schedule', '#/costs', '#/benefits'])
  })

  it('결재가 끝나면 조직도의 승인 대기 배지와 붉은 선이 사라진다', () => {
    localStorage.setItem('ai-company-hq:v1:projects', JSON.stringify({ 'daesung-ad': { status: 'done' } }))
    open('org')
    expect([...document.querySelectorAll('.tree .waiting b')].map((b) => b.textContent)).toEqual(['공모전·전략부'])
  })

  it('조직도와 개요의 권한대행 스위치는 같은 값을 바꾼다', () => {
    open('org')
    const toggle = () => screen.getByRole('switch', { name: /권한대행 모드/ })
    expect(toggle()).not.toBeChecked()
    fireEvent.click(toggle())
    expect(toggle()).toBeChecked()
    expect(screen.getByText('권한대행 모드를 켰습니다.')).toBeVisible()
    expect(location.hash).toBe('#/org')
    expect(loadState().state.acting).toBe(true)
    fireEvent.click(within(screen.getByRole('navigation')).getByRole('link', { name: '상황판' }))
    expect(toggle()).toBeChecked()
  })
})
