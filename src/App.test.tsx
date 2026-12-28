import { savePersonal } from './test-personal'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import ErrorBoundary from './ErrorBoundary'
import { APPS, PROJECTS } from './data'
import { DEFAULTS, PREFIX, exportJson, loadState } from './storage'
import { TOKEN, logIn, mockServer } from './test-session'

const open = (tab: string) => {
  location.hash = `#/${tab}`
  return render(<App />)
}
/** 로그인한 세션이면 스스로 도는 자동 호출(실시간 연결·0원 AI 등록 확인). 명시적으로 누른 요청을 볼 때는 뺀다. */
const AUTO_CALLS = ['/api/live', '/api/providers']
const manual = (calls: unknown[][]) => calls.filter(([url]) => !AUTO_CALLS.includes(String(url)))
const click = (name: string | RegExp, within_ = screen as Pick<typeof screen, 'getByRole'>) => fireEvent.click(within_.getByRole('button', { name }))
/** 헤더의 버튼. 홈의 보고 카드에도 같은 이름의 버튼이 있다. */
const openPanel = () => fireEvent.click(within(screen.getByRole('banner')).getByRole('button', { name: '명령창 열기' }))

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'], now: Date.parse('2027-01-04T09:00:00+09:00') })
  savePersonal()
})

describe('헤더와 개요', () => {
  it('상황판 숫자 칩 세 개와 조직도, 버전을 보여 준다', () => {
    open('overview')
    const chips = within(screen.getByRole('group', { name: '상황판 숫자 칩' })).getAllByRole('link')
    expect(chips.map((a) => a.textContent)).toEqual(['결재3', 'D-72', '가동3']) // D-7 2건: 견본 여행, Cell-Scientist
    expect(chips.map((a) => a.getAttribute('href'))).toEqual(['#/qa', '#/schedule', '#/projects?status=active'])
    expect(screen.getByTestId('app-version')).toHaveTextContent('v2.26.4')
    expect(screen.getByRole('img', { name: '앱 버전 v2.26.4' })).toBeVisible()
    expect(document.querySelector('footer summary')).toHaveTextContent('저장 안내·설정 v2.26.4')
    expect(screen.getByRole('heading', { level: 2, name: '상황판' })).toBeVisible()
  })

  it('개요의 조직도는 칸마다 이름·수치 한 줄에 산하 팀 칩과 담당 AI 배지를 적는다', () => {
    vi.setSystemTime(Date.parse('2026-12-25T09:00:00+09:00'))
    open('overview')
    const tree = within(screen.getByRole('region', { name: '조직도' })).getByRole('list', { name: '전사 조직도' })
    expect([...tree.querySelectorAll('.node')].map((n) => n.textContent)).toEqual([
      'CEO (범용)', '총괄 비서실',
      '보안실직속조치 완료 6 원격·인프라팀도구VaultGitHub WebhookChrome 원격 데스크톱privacy.test.ts브라우저 로컬 분석· 도구클로드 듀엣· 연결됨',
      '검수실직속검수 큐 6건 탈AI·자연스러움 검수팀도구Playwrightvitest탈AI 5대 게이트FFmpeg 오디오/프레임 확인GPT 닷츠· 연결됨Workers AI· 도구OpenRouter :free· 확인 전어사이드· 미연결클로드 듀엣· 연결됨',
      '법무실직속점검 0/19 0원 법률 허브도구국가법령정보센터 무료 API로톡 공개 검색 링크브라우저 로컬 분석· 도구클로드 듀엣· 연결됨',
      '개발부활성 2 유지보수팀도구GitHubCloudflare Pages/Workers/KV/D1PlaywrightTypeScriptClaude Code· 도구',
      '공모전·전략부공모전 3건 승인 대기 2산하 팀 없음 · 부 자체 수행도구HWP/HWPX·PDF 생성기Google FormYouTube Studio투명 서명 PNGClaude Code· 도구Gamma· 확인 전클로드 듀엣· 연결됨',
      '영상·미디어부완료 자산 4편 승인 대기 4산하 팀 없음 · 부 자체 수행도구FFmpegPython(Pillow·NumPy)Google Flow(수동)Google Drive클로드 코드· 도구내장 AI· 도구Google Flow· 수동Groq· 확인 전',
      '커리어·학습부학습 앱 2·공고 3 해외 대학원팀도구Cloudflare PagesPDF 생성기공식 대학원 요강 링크SpeakFlowClaude Code· 도구피클· 연결됨Gamma· 확인 전',
      '정보부OSINT 4묶음 OSINT팀GEOINT·IMINT팀재난정보팀사이버방어팀도구RSS·공개 뉴스기상청·재난문자공개 OSINTApple Weather·AirKoreaClaude· 도구Workers AI· 도구Gemini· 확인 전Groq· 확인 전클로드 듀엣· 연결됨',
      '일정관리부다음 일정 D-1 캘린더 통합팀대외협력·예약팀건강관리팀도구Google CalendarNAVER CalendarTimeTree (Wonderful 3)Maps피클· 연결됨',
      '비용관리부$171.78 · −725분 산하 팀 없음 · 부 자체 수행도구Cloudflare 한도 알림GitHub Actions 사용량0원 모드 게이트Workers AI· 도구클로드 듀엣· 연결됨',
      '실익관리부만료 혜택 3·지원금 2 마케팅팀 (예비 · 휴면)무료 증정·할인·쿠폰·청년/안양시/지원 혜택 자동 추적도구무료·할인·청년/안양시 혜택 추적공모전 상금 기대값 표피클· 연결됨Workers AI· 도구',
    ])
    expect(within(screen.getByRole('group', { name: '상황판 숫자 칩' })).getByRole('link', { name: /D-7 이내 마감 2건/ })).toBeVisible()
  })

  it('탭 링크로 화면을 바꾼다', async () => {
    open('overview')
    fireEvent.click(screen.getByRole('link', { name: '공모전' }))
    expect(await screen.findByRole('heading', { name: '공모전·전략부' })).toBeVisible()
    expect(screen.getByRole('link', { name: '공모전' })).toHaveAttribute('aria-current', 'page')
  })

  it('테마를 바꾸면 저장하고 다시 열 때 복원한다', () => {
    const { unmount } = open('overview')
    click('다크 모드로 바꾸기')
    expect(document.documentElement.dataset.theme).toBe('dark')
    unmount()
    render(<App />)
    expect(screen.getByRole('button', { name: '라이트 모드로 바꾸기' })).toBeVisible()
  })

  it('첫 방문은 시스템 다크 모드를 따르고 저장하지 않는다', () => {
    localStorage.clear()
    vi.stubGlobal('matchMedia', () => ({ matches: true }))
    open('overview')
    vi.unstubAllGlobals()
    expect(screen.getByRole('button', { name: '라이트 모드로 바꾸기' })).toBeVisible()
    expect(localStorage).toHaveLength(0)
  })
})

describe('미니 시각화와 저장 안내·설정', () => {
  const mix = () => screen.getByRole('img', { name: /^프로젝트 \d+개: / })
  const meters = (scope: HTMLElement) => within(scope).getAllByRole('progressbar').map((b) => [b.getAttribute('aria-label'), b.getAttribute('aria-valuenow'), Boolean(b.closest('.meter.hot'))])

  it('구성비 막대는 상태별 비율로 나뉘고 범례가 같은 값을 적는다', () => {
    open('overview')
    expect(mix()).toHaveAccessibleName('프로젝트 10개: 가동 중 3개 30%, 검수·승인 대기 3개 30%, 완료 4개 40%')
    expect([...mix().children].map((i) => [i.className, (i as HTMLElement).style.flexGrow])).toEqual([['active', '3'], ['review', '3'], ['done', '4']])
    expect(within(mix().nextElementSibling as HTMLElement).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['가동 중 30%', '검수·승인 대기 30%', '완료 40%'])
  })

  it('프로젝트 상태를 바꾸면 구성비도 따라가고, 0개인 상태는 막대에서 빠진다', () => {
    localStorage.setItem(`${PREFIX}projects`, JSON.stringify(Object.fromEntries(PROJECTS.filter((p) => p.status === 'review').map((p) => [p.id, { status: 'active' }]))))
    open('overview')
    expect(mix()).toHaveAccessibleName('프로젝트 10개: 가동 중 6개 60%, 검수·승인 대기 0개 0%, 완료 4개 40%')
    expect([...mix().children].map((i) => i.className)).toEqual(['active', 'done'])
  })

  it('개요의 비용 카드는 다섯 한도를 게이지로 보이고 95%부터만 주홍으로 알린다', () => {
    open('overview')
    const card = screen.getByRole('region', { name: /^비용·한도/ })
    expect(card).toHaveTextContent('$171.78 / $180')
    expect(meters(card)).toEqual([
      ['Claude Console 진행률', '95', true],
      ['Claude Code 5시간 진행률', '32', false],
      ['Claude Code 주간 진행률', '27', false],
      ['GitHub Actions 진행률', '100', true],
      ['Google Flow 오늘 진행률', '0', false],
    ])
    expect(within(card).getByText(/^Google Flow 오늘/)).toHaveTextContent('Google Flow 오늘 0 / 50')
  })

  it('비용 화면의 게이지도 같은 값과 기준을 쓴다', () => {
    open('costs')
    const all = meters(screen.getByRole('main'))
    expect(all).toHaveLength(7)
    for (const [name, value, hot] of all) expect(hot, String(name)).toBe(Number(value) >= 95)
    expect(all[0]).toEqual(['Claude Console API 이번 달 사용액 진행률', '95', true])
    expect(all).toContainEqual(['Google Flow 오늘 쓴 크레딧 진행률', '0', false])
    const flow = screen.getByRole('heading', { name: /^Google Flow/ }).closest('.cost')
    expect(flow).toHaveTextContent('오늘 쓴 크레딧 0 / 50')
    expect(flow).toHaveTextContent('현재 0/50')
  })

  it('저장 안내·설정은 접혀 있다가 펴면 버튼 세 개를 보이고, 화면을 옮기면 다시 접힌다', async () => {
    open('overview')
    const settings = () => screen.getByText('저장 안내·설정').closest('details')!
    expect(settings().open).toBe(false)
    fireEvent.click(screen.getByText('저장 안내·설정'))
    expect(settings().open).toBe(true)
    expect(within(settings()).getAllByRole('button').map((b) => b.textContent)).toEqual(['JSON 내보내기', 'JSON 가져오기', '전체 데이터 초기화'])
    expect(settings()).toHaveTextContent('변경 내용은 이 브라우저에 저장합니다.')
    fireEvent.click(screen.getByRole('link', { name: '공모전' }))
    await screen.findByRole('heading', { name: '공모전·전략부' })
    expect(settings().open).toBe(false)
  })
})

describe('프로젝트 보드', () => {
  it('칸반과 리스트를 전환한다', () => {
    open('projects')
    expect(screen.queryByRole('table')).toBeNull()
    click('리스트')
    expect(within(screen.getByRole('table')).getAllByRole('row')).toHaveLength(11)
    click('칸반')
    expect(screen.getAllByRole('article')).toHaveLength(10)
  })

  it('상태와 태그 필터를 적용한다', () => {
    open('projects')
    click('검수·승인 대기')
    expect(screen.getAllByRole('article')).toHaveLength(3)
    click('영상')
    expect(screen.getByRole('article')).toHaveAccessibleName('대성 AI 광고 4편')
    click('게임')
    expect(screen.getByText('조건에 맞는 프로젝트가 없습니다.')).toBeVisible()
  })

  it('진행률과 상태를 바꾸면 오버레이로 저장하고 초기화로 되돌린다', async () => {
    open('projects')
    const card = () => screen.getByRole('article', { name: 'IRONFRONT' })
    click('IRONFRONT 진행률 5% 올리기')
    fireEvent.change(screen.getByLabelText('IRONFRONT 상태'), { target: { value: 'done' } })
    expect(loadState().state.projects).toEqual({ ironfront: { progress: 50, status: 'done' } })
    expect(within(screen.getByRole('region', { name: '완료' })).getByRole('article', { name: 'IRONFRONT' })).toBe(card())
    await vi.waitFor(() => expect(card()).toHaveFocus())
    click('초기화')
    click('확인')
    expect(within(card()).getByRole('progressbar')).toHaveAttribute('aria-valuenow', '45')
    expect(loadState().state.projects).toEqual({})
  })

  it('라이브 링크는 새 탭으로 안전하게 연다', () => {
    open('projects')
    const links = screen.getAllByRole('link', { name: /라이브 열기/ })
    expect(links).toHaveLength(5)
    for (const link of links) {
      expect(link).toHaveAttribute('target', '_blank')
      expect(link).toHaveAttribute('rel', expect.stringContaining('noopener'))
    }
  })
})

describe('공모전', () => {
  const names = () => screen.getAllByRole('heading', { level: 3 }).filter((h) => !h.closest('.report, .done-list')).map((h) => h.textContent)

  it('항목을 추가하고 고치고 지운다', () => {
    open('contests')
    click('새 항목 추가')
    fireEvent.change(screen.getByLabelText('이름'), { target: { value: '테스트 공모전' } })
    fireEvent.change(screen.getByLabelText(/마감일과 시간/), { target: { value: '2027-01-05T10:00' } })
    fireEvent.click(screen.getByLabelText('0원'))
    click('저장')
    expect(names()[0]).toBe('테스트 공모전')
    expect(screen.getByText('D-1')).toBeVisible()

    click('테스트 공모전 수정')
    fireEvent.change(screen.getByLabelText(/마감일과 시간/), { target: { value: '2027-02-05T10:00' } })
    click('저장')
    expect(names().at(-1)).toBe('테스트 공모전')
    expect(loadState().state.contests.items).toMatchObject([{ name: '테스트 공모전', deadline: '2027-02-05T10:00', tags: ['0원'] }])

    click('테스트 공모전 삭제')
    click('확인')
    expect(names()).not.toContain('테스트 공모전')
  })

  it('공백 이름이나 빈 마감일은 저장하지 않는다', () => {
    open('contests')
    click('새 항목 추가')
    fireEvent.change(screen.getByLabelText('이름'), { target: { value: '   ' } })
    fireEvent.submit(screen.getByRole('form', { name: '새 공모전 추가' }))
    expect(loadState().state.contests).toEqual(DEFAULTS.contests)
  })

  it('완료하면 접힌 목록으로 옮기고 저장한다', () => {
    open('contests')
    fireEvent.click(screen.getByLabelText('상주시 대표축제 완료'))
    const done = screen.getByText('완료한 항목 2개').closest('details')!
    expect(done).not.toHaveAttribute('open')
    for (const name of ['상주시 대표축제', 'GenRank 동네 호명부']) expect(done).toHaveTextContent(name) // GenRank는 진행 상태가 ‘제출 완료’라 처음부터 여기에 있다.
    expect(loadState().state.contests.done).toEqual(['sangju'])
  })
})

describe('영상 파이프라인과 체크리스트', () => {
  it('단계를 누르면 현재·다음 단계와 진행률이 바뀌고 저장된다', () => {
    open('media')
    const video = within(screen.getByRole('article', { name: '대성 AI 광고 A' }))
    expect(video.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '83')
    click('클립 생성', video)
    expect(video.getByRole('button', { name: '클립 생성' })).toHaveAttribute('aria-current', 'step')
    expect(video.getByText(/^다음/)).toHaveTextContent('다음 믹싱/렌더링')
    expect(video.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '50')
    expect(loadState().state.pipeline).toEqual({ 'daesung-a': 3 })
  })

  it('화면을 켜 둔 채 KST 자정이 지나면 체크가 풀린다', () => {
    vi.setSystemTime(Date.parse('2027-01-04T23:59:50+09:00'))
    open('charter')
    const box = screen.getByLabelText('모닝 브리핑 읽기')
    fireEvent.click(box)
    expect(box).toBeChecked()
    act(() => void vi.advanceTimersByTime(30_000))
    expect(box).not.toBeChecked()
  })
})

describe('JSON 파일과 초기화', () => {
  const pick = (text: string) => fireEvent.change(screen.getByTestId('import'), { target: { files: [new File([text], 'hq.json')] } })

  it('올바른 파일은 확인 뒤 화면과 저장소에 반영한다', async () => {
    open('projects')
    pick(exportJson({ ...DEFAULTS, projects: { ironfront: { progress: 12 } } }, 0))
    fireEvent.click(await screen.findByRole('button', { name: '확인' }))
    expect(await screen.findByText('JSON 파일을 가져왔습니다.')).toBeVisible()
    expect(within(screen.getByRole('article', { name: 'IRONFRONT' })).getByText('12%')).toBeVisible()
    expect(loadState().state.projects).toEqual({ ironfront: { progress: 12 } })
  })

  it('잘못된 파일은 오류를 보여 주고 기존 데이터를 지킨다', async () => {
    localStorage.setItem(`${PREFIX}view`, '"list"')
    open('projects')
    pick('이건 JSON이 아님')
    expect(await screen.findByRole('alert')).toHaveTextContent('JSON 형식이 아닙니다')
    expect(loadState().state.view).toBe('list')
  })

  it('전체 초기화는 확인을 취소하면 아무것도 지우지 않는다', () => {
    localStorage.setItem(`${PREFIX}view`, '"list"')
    open('projects')
    click('전체 데이터 초기화')
    click('취소')
    expect(loadState().state.view).toBe('list')
    click('전체 데이터 초기화')
    click('확인')
    expect(localStorage).toHaveLength(0)
  })

  it('손상된 저장 데이터가 있으면 알리고 앱은 계속 열린다', () => {
    localStorage.setItem(`${PREFIX}contests`, 'null')
    open('contests')
    expect(screen.getByRole('alert')).toHaveTextContent('손상')
    expect(screen.getByRole('heading', { name: '상주시 대표축제' })).toBeVisible()
  })
})

describe('뒤로가기', () => {
  const tab = () => screen.getByRole('navigation').querySelector('[aria-current]')!.textContent
  const go = (name: string) => fireEvent.click(within(screen.getByRole('navigation')).getByRole('link', { name }))
  const traverse = (delta: number) =>
    act(async () => {
      const done = new Promise((resolve) => addEventListener('popstate', resolve, { once: true }))
      history.go(delta)
      await done
      await new Promise((resolve) => setTimeout(resolve, 20)) // hashchange와 뒤따르는 정리까지 기다린다.
    })
  const layer = (n: number) => vi.waitFor(() => expect(history.state?.layer ?? 0).toBe(n))

  it.each(['', '#/foo'])('해시가 “%s”이면 엔트리를 늘리지 않고 첫 화면(채팅)으로 바꾼다', (hash) => {
    location.hash = hash
    const before = history.length
    render(<App />)
    expect(location.hash).toBe('#/chat')
    expect(tab()).toContain('채팅')
    expect(history).toHaveLength(before)
  })

  it('부끼리 옮기면 엔트리를 바꿔 쓰고, 뒤로가기는 지나온 부를 건너뛰어 첫 화면(채팅)으로 돌아간다', async () => {
    open('chat')
    const push = vi.spyOn(history, 'pushState')
    go('비서실 채팅')
    expect(push).not.toHaveBeenCalled()
    for (const name of ['프로젝트', '공모전', '보안실', '비용']) go(name)
    expect(push).toHaveBeenCalledTimes(1)
    expect(history.state).toEqual({ layer: 0, base: ['chat'] })
    document.documentElement.scrollTop = 500
    await traverse(-1)
    expect(tab()).toContain('채팅')
    expect(document.documentElement.scrollTop).toBe(0)
    await traverse(1)
    expect(tab()).toContain('비용')
    expect(push).toHaveBeenCalledTimes(1)
  })

  it('상황판 탭을 누르면 엔트리를 더하지 않고 깔려 있던 상황판으로 돌아간다', async () => {
    open('chat')
    const push = vi.spyOn(history, 'pushState')
    const replace = vi.spyOn(history, 'replaceState')
    go('상황판')
    go('조직도')
    go('비용')
    expect(push).toHaveBeenCalledTimes(3)
    replace.mockClear()
    go('상황판')
    expect(tab()).toContain('상황판')
    await vi.waitFor(() => expect(location.hash).toBe('#/overview'))
    expect(push).toHaveBeenCalledTimes(3)
    expect(replace).not.toHaveBeenCalled()
  })

  it('확인창, 편집기, 탭 순서로 하나씩 되돌린다', async () => {
    open('chat')
    go('프로젝트')
    const editor = within(screen.getByRole('article', { name: 'IRONFRONT' })).getByText('진행률·상태 수정').closest('details')!
    fireEvent.click(editor.querySelector('summary')!)
    await layer(1)
    click('전체 데이터 초기화')
    await layer(2)

    await traverse(-1)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(editor).toHaveAttribute('open')
    await traverse(-1)
    expect(editor).not.toHaveAttribute('open')
    expect(tab()).toContain('프로젝트')
    await traverse(-1)
    expect(tab()).toContain('채팅')
  })

  it.each([
    ['취소', () => click('취소')],
    ['Escape', () => fireEvent.keyDown(document.body, { key: 'Escape' })],
  ])('%s로 폼을 닫으면 엔트리도 정리한다', async (_, close) => {
    open('chat')
    go('공모전')
    for (let i = 0; i < 3; i++) {
      click('새 항목 추가')
      await layer(1)
      close()
      expect(screen.queryByRole('form')).toBeNull()
      await layer(0)
    }
    await traverse(-1)
    expect(tab()).toContain('채팅')
  })

  it('조합 중인 글자를 지우는 Escape는 폼을 닫지 않는다', () => {
    open('contests')
    click('새 항목 추가')
    fireEvent.keyDown(screen.getByLabelText('이름'), { key: 'Escape', isComposing: true })
    expect(screen.getByRole('form')).toBeVisible()
  })

  it('폼을 연 채 다른 탭으로 가면 폼 엔트리는 남지 않는다', async () => {
    open('chat')
    go('공모전')
    click('새 항목 추가')
    await layer(1)
    go('영상·미디어부')
    expect(screen.queryByRole('form')).toBeNull()
    await vi.waitFor(() => expect(location.hash).toBe('#/media'))
    await layer(0)
    await traverse(-1)
    expect(tab()).toContain('채팅')
  })
})

describe('공모전 워룸', () => {
  const card = (name: string) => screen.getByRole('heading', { level: 3, name }).closest('li')!
  const block = (name: string, title: string) => within(card(name)).getByRole('heading', { level: 4, name: title }).parentElement!

  it('카드마다 진행상황, 공모전 정보, 출전 전략을 제목과 함께 보여 준다', () => {
    open('contests')
    expect(block('GenRank 동네 호명부', '진행상황')).toHaveTextContent('점수47.5 80점 만점 · 164위/225')
    expect(block('GenRank 동네 호명부', '공모전 정보')).toHaveTextContent('GenRank.com')
    expect(within(block('GenRank 동네 호명부', '출전 전략')).getAllByRole('term').map((t) => t.textContent)).toEqual(['핵심 아이디어', '어떻게 나갈지', '다음 한 걸음'])
  })

  it('비워 둔 항목은 미입력으로 적고, 채우면 저장해 보여 준다', () => {
    open('contests')
    click('새 항목 추가')
    fireEvent.change(screen.getByLabelText('이름'), { target: { value: '빈 공모전' } })
    fireEvent.change(screen.getByLabelText(/마감일과 시간/), { target: { value: '2027-01-05T10:00' } })
    click('저장')
    expect(within(card('빈 공모전')).getAllByText('미입력')).toHaveLength(9)
    click('빈 공모전 수정')
    for (const [label, value] of [['주최', '주최 기관'], ['점수', '0'], ['진행 상태', '검수'], ['다음 한 걸음', '초안 쓰기']]) fireEvent.change(screen.getByLabelText(label), { target: { value } })
    click('저장')
    expect(within(card('빈 공모전')).getAllByText('미입력')).toHaveLength(5)
    expect(block('빈 공모전', '진행상황')).toHaveTextContent('점수0')
    expect(loadState().state.contests.items).toMatchObject([{ host: '주최 기관', score: 0, status: '검수', nextStep: '초안 쓰기', prize: '' }])
  })
})

describe('승인·보류·지시', () => {
  const card = (name: string) => screen.getByRole('article', { name })
  const column = (name: string) => card(name).closest('section')!.getAttribute('aria-label')

  it.each([['칸반', 'article'], ['리스트', 'row']] as const)('%s의 모든 프로젝트에 세 버튼이 있고, 승인은 승인 대기에서만 눌린다', (view, role) => {
    open('projects')
    click(view)
    const cards = screen.getAllByRole(role).filter((el) => within(el).queryByRole('group', { name: /결재$/ }))
    expect(cards).toHaveLength(10)
    const enabled = cards.filter((el) => {
      expect(within(el).getByRole('button', { name: /보류$/ })).toBeEnabled()
      expect(within(el).getByRole('button', { name: /지시$/ })).toBeEnabled()
      return !(within(el).getByRole('button', { name: /승인$/ }) as HTMLButtonElement).disabled
    })
    expect(enabled).toHaveLength(3)
  })

  it('승인하면 진행률에 따라 가동 중이나 완료로 옮기고 알린다', () => {
    localStorage.setItem(`${PREFIX}projects`, JSON.stringify({ ironfront: { status: 'review' }, 'vivi': { status: 'review', progress: 100 } }))
    open('projects')
    click('IRONFRONT 승인')
    expect(column('IRONFRONT')).toBe('가동 중')
    expect(screen.getByText('‘IRONFRONT’ 승인 → 가동 중')).toBeVisible()
    expect(screen.queryByRole('button', { name: '되돌리기' })).toBeNull()
    const vivi = PROJECTS.find((p) => p.id === 'vivi')!.name
    click(`${vivi} 승인`)
    expect(column(vivi)).toBe('완료')
    expect(loadState().state.projects).toMatchObject({ ironfront: { status: 'active' }, 'vivi': { status: 'done', progress: 100 } })
  })

  it('보류는 묻지 않고 승인 대기로 옮기고, 되돌리기로 앞선 상태를 찾는다', () => {
    open('projects')
    click('IRONFRONT 보류')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(column('IRONFRONT')).toBe('검수·승인 대기')
    click('되돌리기')
    expect(column('IRONFRONT')).toBe('가동 중')
    expect(screen.getByText(/보류를 되돌렸습니다/)).toBeVisible()
    expect(loadState().state.projects.ironfront).toEqual({ status: 'active' })
  })

  it('지시는 이름을 채운 명령창을 열고, 담당과 도구, 프로젝트를 함께 남긴다', () => {
    open('projects')
    click('IRONFRONT 지시')
    const input = screen.getByLabelText('화면 명령 또는 업무 지시')
    expect(input).toHaveValue('[IRONFRONT] ')
    expect(screen.getByRole('dialog')).toHaveTextContent('대상 IRONFRONT · 개발부 · Claude Code Opus 5.6 엑스트라')
    click('실행') // 이름만 있으면 보내지 않는다.
    expect(loadState().state.commands).toBeUndefined()
    fireEvent.change(input, { target: { value: '[IRONFRONT] 다크모드' } }) // 화면 명령으로 새지 않는다.
    click('실행')
    expect(screen.getByRole('dialog')).toBeVisible()
    expect(loadState().state.commands).toMatchObject([{ text: '[IRONFRONT] 다크모드', division: 'dev', tool: 'Claude Code Opus 5.6 엑스트라', projectId: 'ironfront' }])
  })
})

describe('AI 배정 미리보기와 권한대행', () => {
  it('입력하는 동안 담당과 도구를 보여 주고, 저장한 지시에도 붙인다', () => {
    open('overview')
    openPanel()
    const preview = (text: string) => {
      fireEvent.change(screen.getByLabelText('화면 명령 또는 업무 지시'), { target: { value: text } })
      return document.getElementById('command-assign')!.textContent
    }
    expect(preview('숏폼 하나 만들어줘')).toBe('담당: 영상·미디어부 · 도구: 클로드 코드 (기획·모션그래픽·ffmpeg 편집 조립) + 내장 AI·Google Flow (클립·음성·음악 생성)')
    expect(preview('점심 메뉴 골라줘')).toBe('담당: 미분류 · 도구: 비서실이 정합니다')
    expect(preview('다크모드')).toBe('화면 명령입니다. 바로 실행합니다')
    expect(preview('')).toBe('')
    preview('파일 포렌식 해줘')
    click('실행')
    expect(screen.getByRole('checkbox', { name: /완료$/ }).closest('li')).toHaveTextContent('보안실 브라우저 100% 로컬 분석')
  })

  it('권한대행은 꺼진 채로 시작하고, 켜면 개요와 명령창에 알리며 새로고침해도 남는다', () => {
    const { unmount } = open('overview')
    const board = screen.getByRole('switch', { name: '권한대행 모드 OFF' })
    expect(board).not.toBeChecked()
    expect(screen.getByRole('rowheader', { name: /대행 가능/ }).closest('tr')).toHaveTextContent('공개 OSINT')
    expect(screen.getByRole('rowheader', { name: /절대 보류/ }).closest('tr')).toHaveTextContent('모든 전화')
    fireEvent.click(board)
    unmount()
    render(<App />)
    expect(screen.getByRole('switch', { name: '권한대행 모드 ON' })).toBeChecked()
    expect(document.querySelector('.board-more > summary')).toHaveTextContent('권한대행 ON')
    openPanel()
    expect(screen.getByText(/돈·전화·외부 발송·계정 삭제·소속 승인 제출은 보류됩니다/)).toBeVisible()
  })
})

describe('운영 모드와 듀엣 인수인계', () => {
  const badges = () => [document.querySelector('.mode-now')!.textContent, document.querySelector('.board-more > summary small')?.textContent]

  it('피클 총괄로 시작하고, 바꾸면 개요의 운영 모드 배지만 따라가며 새로고침해도 남는다', () => {
    const { unmount } = open('overview')
    expect(badges()).toEqual(['총괄 미확인', '총괄 미확인 · 피클 총괄'])
    expect(within(screen.getByRole('radiogroup', { name: '운영 모드' })).getAllByRole('radio')).toHaveLength(5)
    fireEvent.click(screen.getByRole('radio', { name: /클로드 메인 · 피클 보조 모드/ }))
    expect(badges()).toEqual(['총괄 미확인', '총괄 미확인 · 클로드 메인'])
    expect(screen.getByText('운영 모드를 ‘클로드 메인 · 피클 보조 모드’로 바꿨습니다.')).toBeVisible()
    expect(screen.getByRole('button', { name: '클로드 듀엣 대행 넘기기' })).not.toHaveClass('primary')
    fireEvent.click(screen.getByRole('radio', { name: /듀엣 단독 비상 모드/ }))
    expect(screen.getByRole('button', { name: '클로드 듀엣 대행 넘기기' })).toHaveClass('primary')
    unmount()
    render(<App />)
    expect(badges()).toEqual(['총괄 미확인', '총괄 미확인 · 듀엣 비상'])
    expect(screen.getByRole('radio', { name: /듀엣 단독 비상 모드/ })).toBeChecked()
    expect(loadState().state.mode).toBe('duet')
    fireEvent.click(screen.getByRole('link', { name: '프로젝트' }))
    expect(badges()[0]).toBe('총괄 미확인')
  })

  it('뮤즈 비상 모드를 골라도 확인 전에는 실제 총괄로 적지 않고, 뮤즈에게 줄 인수인계문을 복사한다', async () => {
    const writeText = vi.fn<(text: string) => Promise<void>>(async () => {})
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    const tab = vi.spyOn(window, 'open').mockReturnValue(null)
    open('overview')
    const board = document.querySelector('.handover')!
    expect(board).toHaveTextContent('권한대행 서열 피클 → 클로드 듀엣 → 뮤즈 → GPT 닷츠. 지금 총괄은 실시간 연결을 켜야 확인합니다.')
    fireEvent.click(screen.getByRole('radio', { name: /뮤즈 단독 비상 모드/ }))
    expect(badges()).toEqual(['총괄 미확인', '총괄 미확인 · 뮤즈 비상'])
    expect(screen.getByRole('button', { name: '뮤즈 대행 넘기기' })).toHaveClass('primary')
    expect(screen.getByRole('button', { name: '클로드 듀엣 대행 넘기기' })).not.toHaveClass('primary')
    click('뮤즈 대행 넘기기')
    expect(tab).toHaveBeenCalledExactlyOnceWith('https://muse.ai/', '_blank', 'noopener,noreferrer')
    expect(writeText.mock.calls[0][0]).toMatch(/^# \[피클 권한대행 인수인계\]\n[^]*받는 AI: 뮤즈\n- 권한대행 서열: 피클 → 클로드 듀엣 → 뮤즈 → GPT 닷츠\n[^]*## 5대 절대 헌법/)
    expect(await screen.findByText('인수인계문을 클립보드에 복사했어요. 뮤즈에 붙여넣으세요')).toBeVisible()
  })

  it('지시마다 맡길 AI를 골라 저장하고, 고르지 않으면 남기지 않는다', () => {
    open('overview')
    openPanel()
    const give = (text: string) => {
      fireEvent.change(screen.getByLabelText('화면 명령 또는 업무 지시'), { target: { value: text } })
      click('실행')
    }
    give('버그 고쳐줘')
    fireEvent.click(screen.getByRole('checkbox', { name: '클로드 듀엣' }))
    fireEvent.click(screen.getByRole('checkbox', { name: '뮤즈' }))
    give('시장 조사해줘')
    fireEvent.click(screen.getByRole('checkbox', { name: 'Gemini' }))
    give('공개 자료 조사해줘')
    expect(loadState().state.commands!.map((c) => c.ai)).toEqual([undefined, ['claude', 'muse'], ['claude', 'muse', 'gemini']])
    expect(screen.getByRole('checkbox', { name: '‘시장 조사해줘’ 완료' }).closest('li')).toHaveTextContent('클로드 듀엣 뮤즈')
  })

  it.each([
    ['복사되면', async () => {}, '인수인계문을 클립보드에 복사했어요. 듀엣에 붙여넣으세요', 'status'],
    ['막히면', async () => Promise.reject(new Error('denied')), /인수인계문을 복사하지 못했어요/, 'alert'],
  ])('한 번 누르면 복사와 새 탭을 함께 하고, %s 알린다', async (_, answer, notice, role) => {
    const writeText = vi.fn<(text: string) => Promise<void>>(answer)
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    const tab = vi.spyOn(window, 'open').mockReturnValue(null)
    open('overview')
    click('클로드 듀엣 대행 넘기기')
    expect(tab).toHaveBeenCalledExactlyOnceWith('https://claude.ai/duet', '_blank', 'noopener,noreferrer')
    expect(writeText.mock.calls[0][0]).toMatch(/^# \[피클 권한대행 인수인계\]\n/)
    expect((await screen.findByText(notice)).closest('.notice')).toHaveAttribute('role', role)
    const link = screen.getByRole('link', { name: '듀엣 열기(새 탭)' })
    expect(['href', 'target', 'rel'].map((name) => link.getAttribute(name))).toEqual(['https://claude.ai/duet', '_blank', 'noopener noreferrer'])
  })
})

describe('보안실과 KV', () => {
  const reply = (body: unknown, status = 200) => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status })
  const mode = () => document.querySelector('.kv-mode')!
  const sent = (call: unknown[]) => ({ url: call[0], auth: (call[1] as RequestInit).headers, body: JSON.parse(String((call[1] as RequestInit).body)) })
  /** 마지막으로 보낸 것. 지시를 보낸 뒤에는 처리 상태를 다시 읽으므로 GET은 건너뛴다. */
  /** 자동으로 도는 실시간 연결·무료 AI 등록 확인은 건너뛰고 마지막으로 보낸 것을 찾는다. */
  const lastSent = (fetched: ReturnType<typeof mockFetch>) => sent(fetched.mock.calls.findLast(([url, init]) => init?.body && !AUTO_CALLS.includes(String(url)))!)
  const mockFetch = (answer: () => Response = () => reply({ configured: true, ok: true, updatedAt: '2027-01-04T00:00:00.000Z' })) => mockServer(async () => answer())

  it('앱 여덟 개의 점검 배지와 바로가기, 직접 지시를 보여 주고, 확인하지 못한 것은 그대로 적는다', () => {
    const fetched = mockFetch()
    open('security')
    expect(screen.getByRole('heading', { level: 2, name: '보안실' })).toBeVisible()
    expect(screen.getByText(/수동 점검 스냅샷, 실시간 아님/)).toHaveTextContent('2026-12-27')
    for (const app of APPS) {
      const card = within(screen.getByRole('article', { name: app.name }))
      expect(card.getAllByRole('term').map((t) => t.textContent)).toEqual(['보안 헤더', 'Dependabot', '공개 여부', '민감정보 점검'])
      for (const a of card.getAllByRole('link')) expect([a.getAttribute('target'), a.getAttribute('rel')]).toEqual(['_blank', 'noopener noreferrer'])
    }
    expect(screen.getByRole('article', { name: 'Orbit Academy' })).toHaveTextContent(/점검 필요|확인 불가/)
    click('IRONFRONT 직접 지시')
    expect(screen.getByLabelText('화면 명령 또는 업무 지시')).toHaveValue('[IRONFRONT] ')
    expect(fetched).not.toHaveBeenCalled()
  })

  it.each([
    ['configured: false', () => reply({ configured: false })],
    ['정적 호스팅의 404', () => reply('<!doctype html>', 404)],
    ['index.html', () => reply('<!doctype html>')],
    ['끊긴 연결', () => { throw new TypeError('failed') }],
  ])('%s이면 로컬 모드라고 알리고 계속 저장한다', async (_, answer) => {
    mockFetch(answer)
    open('security')
    click('연결 확인')
    expect(await screen.findAllByText('KV가 연결되지 않아 로컬 모드로 동작합니다')).toHaveLength(2)
    expect(mode()).toHaveTextContent('KV 미연결 · 로컬 모드')
    fireEvent.click(screen.getByRole('link', { name: '프로젝트' }))
    click('IRONFRONT 보류')
    expect(loadState().state.projects.ironfront).toEqual({ status: 'review' })
  })

  it('동기화는 로그인 쿠키로 현황을 보내고, 토큰은 저장하거나 내보내지 않으며, 새로 열어도 로그인한 상태다', async () => {
    const fetched = mockFetch()
    const { unmount } = open('security')
    const field = screen.getByLabelText<HTMLInputElement>('CEO 토큰')
    expect(field).toHaveAttribute('type', 'password')
    await logIn()
    expect(field.value).toBe('')
    expect(fetched.mock.calls.filter(([url]) => !AUTO_CALLS.includes(String(url)))).toEqual([]) // 로그인만 하고 현황은 보내지 않는다. (실시간 연결·무료 AI 등록 확인은 스스로 돈다.)
    fireEvent.change(screen.getByLabelText(/토큰 잔여량/), { target: { value: 'Claude 62%' } })
    click('지금 동기화')
    expect(await screen.findByText('현황을 동기화했습니다 2027-01-04 09:00 KST')).toBeVisible()
    expect(mode()).toHaveTextContent('KV 연결됨')
    const { url, auth, body } = sent(fetched.mock.calls.find(([u]) => u === '/api/command')!)
    expect([url, auth]).toEqual(['/api/command', { 'Content-Type': 'application/json' }])
    expect(body).toMatchObject({ action: 'sync', state: { active: expect.any(Array), done: expect.any(Array), deadlines: expect.any(Array), tokens: 'Claude 62%' } })
    const stored = JSON.stringify([{ ...localStorage }, { ...sessionStorage }, exportJson(loadState().state, 0), document.documentElement.outerHTML])
    expect(stored).not.toContain(TOKEN)
    unmount()
    render(<App />)
    expect(await screen.findByText('KV 연결됨')).toBeVisible()
    expect(screen.queryByLabelText('CEO 토큰')).toBeNull()
    expect(screen.getByText('로그인됨 (30일 유지)')).toBeVisible()
  })

  it('연결 확인은 다른 기기에서 바꾼 운영 모드를 가져오고, 모르는 값은 무시한다', async () => {
    let saved: object = { updatedAt: '2027-01-04T00:00:00.000Z', mode: 'claude' }
    mockFetch(() => reply({ configured: true, state: saved }))
    open('security')
    await logIn()
    click('연결 확인')
    expect(await screen.findByText('마지막 동기화 2027-01-04 09:00 KST · 운영 모드를 KV에 맞춰 ‘클로드 메인 · 피클 보조 모드’로 바꿨습니다')).toBeVisible()
    expect(loadState().state.mode).toBe('claude')
    saved = { mode: 'evil' }
    click('연결 확인')
    expect(await screen.findByText('아직 동기화한 현황이 없습니다')).toBeVisible()
    expect(loadState().state.mode).toBe('claude')
  })

  it('로그인은 토큰이 맞을 때만 되고, 로그인하지 않았거나 풀렸으면 연결 확인이 앞선 연결도 푼다', async () => {
    let valid = false
    const fetched = mockServer(async () => (valid ? reply({ configured: true, state: {}, updatedAt: '2027-01-04T00:00:00.000Z' }) : reply({ error: 'unauthorized' }, 401)))
    open('security')
    const check = async (text: string | RegExp) => {
      fetched.mockClear()
      click('연결 확인')
      await screen.findByText(text)
      expect(fetched.mock.calls.filter(([url]) => !AUTO_CALLS.includes(String(url)))).toEqual([['/api/state', { signal: expect.any(AbortSignal), headers: {} }]]) // 로그인 쿠키는 브라우저가 붙인다. (자동 실시간 연결은 뺀다)
    }
    await check('로그인이 필요합니다. CEO 토큰으로 로그인해 주세요')
    fireEvent.change(screen.getByLabelText('CEO 토큰'), { target: { value: 'test-webhook-value' } })
    fetched.mockClear()
    click('로그인')
    expect(await screen.findByText('CEO 토큰이 맞지 않습니다. 다시 확인해 주세요')).toBeVisible()
    expect(fetched).not.toHaveBeenCalled()
    expect(mode()).toHaveTextContent('KV 미연결 · 로컬 모드')
    expect(mode()).not.toHaveTextContent(/KV 연결됨|동기화/)
    await logIn()
    valid = true
    await check('아직 동기화한 현황이 없습니다')
    expect(mode()).toHaveTextContent('KV 연결됨')
    // 서버에서 로그인이 풀리면 연결과 로그인 표시를 함께 푼다.
    valid = false
    await check(/로그인이 필요합니다/)
    expect(mode()).toHaveTextContent('KV 미연결')
    expect(screen.getByLabelText('CEO 토큰')).toBeVisible()
    fireEvent.click(screen.getByRole('link', { name: '프로젝트' }))
    fetched.mockClear()
    click('IRONFRONT 보류')
    expect(fetched).not.toHaveBeenCalled()
  })

  it('현황 브리핑은 AI의 답을 보여 주고, 서버가 대신한 요약이면 그렇게 적는다', async () => {
    let assist: object = { ok: true, model: '@cf/test', text: '첫 줄\n<b>둘째</b>' }
    const fetched = mockFetch(() => reply({ configured: true, assist }))
    open('security')
    await logIn()
    click('현황 브리핑')
    expect(await screen.findByText('Workers AI @cf/test · 마지막으로 동기화한 현황 기준')).toBeVisible()
    expect(document.querySelector('.kv .assist')).toHaveTextContent('첫 줄 <b>둘째</b>') // 태그로 그리지 않는다.
    expect(sent(fetched.mock.calls.find(([u]) => u === '/api/ask')!)).toMatchObject({ url: '/api/ask', body: {} })
    expect(mode()).toHaveTextContent('KV 연결됨')
    assist = { ok: false, fallback: true, text: '규칙 요약' }
    click('현황 브리핑')
    expect(await screen.findByText('규칙 기반 요약 · 마지막으로 동기화한 현황 기준')).toBeVisible()
  })

  it.each([
    ['연결되지 않으면', () => reply({ configured: false }), 'KV가 연결되지 않아 로컬 모드로 동작합니다'],
    ['로그인하지 않았으면', () => reply({ error: 'unauthorized' }, 401), /로그인이 필요합니다/],
  ])('현황 브리핑은 %s 사유와 함께 이 브라우저의 현황을 규칙으로 요약한다', async (_, answer, text) => {
    mockFetch(answer)
    open('security')
    click('현황 브리핑')
    expect(await screen.findByText('규칙 기반 요약 · 이 브라우저의 현황 기준')).toBeVisible()
    expect(mode()).toHaveTextContent('진행 중 6건(검수·승인 대기 3건), 완료 4건입니다.')
    expect(within(mode() as HTMLElement).getByText(text)).toBeVisible()
  })

  it('연결된 동안 운영 모드를 KV에도 남기고, 비상 모드의 지시에는 AI의 답을 함께 보여 준다', async () => {
    const fetched = mockFetch(() => reply({ configured: true, ok: true, assist: { ok: true, model: '@cf/test', text: '바로 시작하세요' } }))
    open('security')
    await logIn()
    fireEvent.click(screen.getByRole('link', { name: '상황판' }))
    const instruct = async (text: string) => {
      openPanel()
      fireEvent.change(screen.getByLabelText('화면 명령 또는 업무 지시'), { target: { value: text } })
      click('실행')
      await screen.findByText(/KV에도 기록했어요/)
      const { body } = lastSent(fetched)
      const advised = screen.queryByText(/바로 시작하세요/) !== null
      click('명령창 닫기')
      return [body.mode, advised]
    }
    await instruct('버그 고쳐줘')
    expect(lastSent(fetched).body).not.toHaveProperty('mode')
    fireEvent.click(screen.getByRole('radio', { name: /듀엣 단독 비상 모드/ }))
    expect(sent(fetched.mock.calls.findLast(([url, init]) => init?.body && !AUTO_CALLS.includes(String(url)))!)).toMatchObject({ url: '/api/command', body: { action: 'mode', mode: 'duet' } })
    expect(await instruct('버그 고쳐줘')).toEqual(['assist', true])

    fetched.mockImplementation(async () => reply({ error: 'storage_failed' }, 503))
    fireEvent.click(screen.getByRole('radio', { name: /피클 총괄 모드/ }))
    expect(await screen.findByText(/‘피클 총괄 모드’로 바꿨습니다\. · KV에는 기록하지 못했습니다/)).toBeVisible()
    expect(loadState().state.mode).toBe('lead')
  })

  it('로그인하지 않았으면 사유를 알리고 연결로 치지 않는다', async () => {
    mockFetch(() => reply({ error: 'unauthorized' }, 401))
    open('security')
    click('지금 동기화')
    expect(await screen.findByText(/로그인이 필요합니다/)).toBeVisible()
    expect(mode()).toHaveTextContent('KV 미연결')
  })

  it('연결된 동안 승인, 보류, 지시를 KV에도 남기고, 실패하면 알린다', async () => {
    const fetched = mockFetch()
    localStorage.setItem(`${PREFIX}projects`, JSON.stringify({ ironfront: { status: 'review' } }))
    open('security')
    await logIn()
    fireEvent.click(screen.getByRole('link', { name: '프로젝트' }))
    const base = { projectId: 'ironfront', name: 'IRONFRONT', division: 'dev' }
    click('IRONFRONT 승인')
    click('IRONFRONT 보류')
    click('되돌리기')
    expect(fetched.mock.calls.filter(([url]) => url === '/api/command').map((c) => sent(c).body)).toEqual([
      { action: 'approve', ...base, from: 'review', to: 'active' },
      { action: 'hold', ...base, from: 'active', to: 'review' },
      { action: 'approve', ...base, from: 'review', to: 'active' },
    ])
    click('IRONFRONT 지시')
    fireEvent.change(screen.getByLabelText('화면 명령 또는 업무 지시'), { target: { value: '[IRONFRONT] 버그 고쳐줘' } })
    click('실행')
    expect(await screen.findByText(/KV에도 기록했어요/)).toBeVisible()
    expect(lastSent(fetched).body).toEqual({ action: 'instruct', ...base, text: '[IRONFRONT] 버그 고쳐줘', tool: 'Claude Code Opus 5.6 엑스트라' })

    fetched.mockImplementation(async () => reply({ error: 'rate_limited' }, 429))
    fireEvent.change(screen.getByLabelText('화면 명령 또는 업무 지시'), { target: { value: '[IRONFRONT] 하나 더' } })
    click('실행')
    expect(await screen.findByText(/KV에는 기록하지 못했어요\. 요청이 많아/)).toBeVisible()
    expect(loadState().state.commands).toHaveLength(2)
  })
})

describe('정보부', () => {
  it('공개 피드는 버튼을 눌러야 부르고, 미연결이면 공개 링크와 샘플을 보여 준다', async () => {
    const fetched = mockServer(async () => new Response('', { status: 404 }))
    open('intel')
    const view = within(screen.getByRole('region', { name: '공개 OSINT 4묶음' }))
    expect(view.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['보안·CVE', 'AI·빅테크·오픈소스', '공개 우주·항공·기상', '국제안보·외교 보도'])
    expect(fetched).not.toHaveBeenCalled()
    click('피드 불러오기')
    expect(await view.findByText(/로컬 모드로 동작합니다/)).toBeVisible()
    expect(view.getByText('샘플 스키마(JSON)')).toBeVisible()
    for (const a of view.getAllByRole('link')) expect(a).toHaveAttribute('href', expect.stringMatching(/^https:/))
  })

  it('모아 둔 피드를 글자로만 보여 주고 https가 아닌 링크는 버린다', async () => {
    const item = { title: '<b>새 권고</b>', url: 'https://example.com/1', source: '출처', publishedAt: '2027-01-04T00:00:00Z', summary: '요약' }
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ configured: true, osint: { updatedAt: '2027-01-04T00:00:00Z', groups: { cyber: [item, { ...item, title: '나쁜 링크', url: 'javascript:alert(1)' }] } } }))
    open('intel')
    click('피드 불러오기')
    expect(await screen.findByRole('link', { name: '<b>새 권고</b>(새 탭)' })).toHaveAttribute('href', item.url)
    expect(screen.queryByText('나쁜 링크')).toBeNull()
    expect(screen.getAllByText('모아 둔 소식이 없습니다.')).toHaveLength(3)
  })

  it('즉시 요약은 로그인하지 않았으면 서버를 부르지 않고 안내한다', () => {
    const fetched = mockServer()
    open('intel')
    click('즉시 요약 요청')
    const view = within(screen.getByRole('region', { name: '즉시 요약' }))
    expect(view.getByRole('status')).toHaveTextContent('KV에 연결하지 않아')
    fireEvent.click(view.getByRole('link', { name: '보안실 열기' }))
    expect(location.hash).toBe('#/security')
    expect(fetched).not.toHaveBeenCalled()
  })

  it('보안실에서 로그인하면 정한 문장을 보내고, AI의 답과 대신한 요약을 그대로 보여 준다', async () => {
    const answers = [{ ok: true, model: 'test', text: '첫 줄\n둘째 줄' }, { ok: false, fallback: true, text: '진행 중 2건입니다' }]
    const fetched = mockServer(async (url) => {
      // 자동 호출(실시간 연결·0원 AI 등록 확인)은 답 큐를 쓰지 않고 빈 정상 답을 준다.
      if (url === '/api/live') return Response.json({ rev: 0, items: [], at: new Date().toISOString(), events: [], agents: [], checks: [], acting: null })
      if (url === '/api/providers') return Response.json({ configured: true, providers: { 'workers-ai': true, groq: true, openrouter: true, gemini: true, gamma: true } })
      return Response.json({ configured: true, assist: answers.shift() })
    })
    open('security')
    await logIn()
    fireEvent.click(within(screen.getByRole('navigation')).getByRole('link', { name: '정보부' }))
    expect(fetched.mock.calls.filter(([url]) => !AUTO_CALLS.includes(String(url)))).toEqual([])
    const status = within(screen.getByRole('region', { name: '즉시 요약' })).getByRole('status')
    click('즉시 요약 요청')
    await vi.waitFor(() => expect(status).toHaveTextContent('첫 줄 둘째 줄'))
    const [url, init] = fetched.mock.calls.find(([u]) => u === '/api/ask')!
    expect([url, init!.method, JSON.parse(String(init!.body))]).toEqual(['/api/ask', 'POST', { text: '오늘 공개 OSINT 4묶음 핵심을 3줄로 요약해 주세요.' }])
    expect(init!.headers).toEqual({ 'Content-Type': 'application/json' })
    click('즉시 요약 요청')
    await vi.waitFor(() => expect(status).toHaveTextContent('진행 중 2건입니다'))
    expect(status).toHaveTextContent('규칙')
  })
})

describe('개요 링크와 프로젝트 필터', () => {
  const pressed = (group: string) => within(screen.getByRole('group', { name: group })).getAllByRole('button', { pressed: true }).map((b) => b.textContent)

  it('상황판 숫자 칩과 상세 현황의 부 카드는 목적지를 밝히는 링크다', () => {
    open('overview')
    const chips = within(screen.getByRole('group', { name: '상황판 숫자 칩' })).getAllByRole('link')
    expect(chips.map((a) => [a.getAttribute('aria-label'), a.getAttribute('href')])).toEqual([
      ['결재 대기 3건, 검수실 열기', '#/qa'],
      ['D-7 이내 마감 2건, 일정 열기', '#/schedule'],
      ['가동 중 프로젝트 3개, 프로젝트 보드 열기', '#/projects?status=active'],
    ])
    const covers = within(screen.getByRole('main')).getAllByRole('link').filter((a) => a.classList.contains('cover'))
    expect(covers.map((a) => [a.getAttribute('aria-label'), a.getAttribute('href')])).toEqual([
      ['프로젝트 구성, 화면에서 보기', '#/projects'],
      ['비용·한도, 화면에서 보기', '#/costs'],
      ['보안실, 화면 열기', '#/security'],
      ['검수실, 화면 열기', '#/qa'],
      ['법무실, 화면 열기', '#/legal'],
      ['개발부, 화면 열기', '#/projects?division=dev'],
      ['공모전·전략부, 화면 열기', '#/contests'],
      ['영상·미디어부, 화면 열기', '#/media'],
      ['커리어·학습부, 화면 열기', '#/career'],
      ['정보부, 화면 열기', '#/intel'],
      ['일정관리부, 화면 열기', '#/schedule'],
      ['비용관리부, 화면 열기', '#/costs'],
      ['실익관리부, 화면 열기', '#/benefits'],
    ])
    expect(screen.getByRole('link', { name: '듀엣 열기(새 탭)' })).toHaveAttribute('href', 'https://claude.ai/duet')
    expect(screen.getByRole('link', { name: '뮤즈 열기(새 탭)' })).toHaveAttribute('href', 'https://muse.ai/')
    expect(screen.getByRole('link', { name: '닷츠 열기(새 탭)' })).toHaveAttribute('href', 'https://chatgpt.com/')
    for (const link of within(screen.getByRole('main')).getAllByRole('link')) expect(link.querySelector('a, button, input')).toBeNull()
  })

  it('쿼리로 열면 필터가 켜지고, 칩을 바꾸면 엔트리를 늘리지 않고 주소만 바꾼다', () => {
    open('projects?status=review')
    expect(pressed('상태 필터')).toEqual(['검수·승인 대기'])
    expect(pressed('부 필터')).toEqual(['전체'])
    expect(screen.getAllByRole('article')).toHaveLength(3)
    const push = vi.spyOn(history, 'pushState')
    click('공모전·전략부')
    expect(location.hash).toBe('#/projects?status=review&division=contest')
    expect(screen.getAllByRole('article')).toHaveLength(2)
    click('공모전')
    expect(new URLSearchParams(location.hash.split('?')[1]).get('tag')).toBe('공모전')
    fireEvent.click(screen.getByRole('link', { name: '프로젝트' }))
    expect(location.hash).toBe('#/projects')
    expect(screen.getAllByRole('article')).toHaveLength(10)
    expect(push).not.toHaveBeenCalled()
  })

  it('잘못된 필터는 무시하고 주소를 정리한다', () => {
    open('projects?status=xxx&division=zzz')
    expect(location.hash).toBe('#/projects')
    expect(pressed('상태 필터')).toEqual(['전체'])
    expect(screen.getAllByRole('article')).toHaveLength(10)
  })
})

describe('부 화면', () => {
  it.each([
    ['schedule', '일정관리부', 'Google·NAVER·TimeTree(Wonderful 3) 3중 캘린더를 통합해 일정과 교대근무 충돌을 살피고 마감을 알립니다 (산하 캘린더 통합팀 · 대외협력·예약팀 · 건강관리팀)'],
    ['costs', '비용관리부', '0원을 지키고 토큰·API 한도와 비용을 추적합니다'],
    ['intel', '정보부', '공개 뉴스와 공개 지표·지형·재난·CVE를 모아 방어 관점으로 요약합니다'],
    ['media', '영상·미디어부', '기획부터 렌더링까지 영상을 만듭니다'],
    ['career', '커리어·학습부', '학습 도구와 교육 콘텐츠를 키우고, 해외 석사과정(온라인·병행 가능) 지원 시기·마감을 추적합니다'],
    ['projects?division=dev', '개발부', '앱과 게임을 구현·테스트하고, 배포한 앱을 유지보수합니다'],
    ['benefits', '실익관리부', '무료 증정·할인·쿠폰·적립/포인트·멤버십과 만료 임박 무료 혜택·청년/안양시/지원 혜택·공모전 상금 기대값을 자동 추적해 챙깁니다'],
  ])('#/%s는 %s의 이름과 미션을 먼저 적고, 열한 화면으로 가는 링크를 둔다', (path, name, mission) => {
    open(path)
    expect(screen.getAllByRole('heading', { level: 2 })[0]).toHaveTextContent(name)
    expect(screen.getByText(mission)).toBeVisible()
    const links = within(screen.getByRole('list', { name: '부 이동' })).getAllByRole('link')
    expect(links.map((a) => a.getAttribute('href'))).toEqual(['#/projects?division=dev', '#/contests', '#/media', '#/career', '#/intel', '#/schedule', '#/costs', '#/benefits', '#/security', '#/qa', '#/legal'])
    expect(links.filter((a) => a.hasAttribute('aria-current')).map((a) => a.getAttribute('aria-label'))).toEqual([name])
  })

  it('일정 완료 체크는 저장되고 지표에서 빠지며, 공모전 마감은 공모전 화면과 함께 바뀐다', () => {
    vi.setSystemTime(Date.parse('2026-12-25T09:00:00+09:00'))
    const { unmount } = open('schedule')
    expect(within(screen.getByRole('region', { name: '핵심 일정' })).getAllByRole('heading', { level: 3 })).toHaveLength(9)
    expect(screen.getByRole('checkbox', { name: 'GenRank 동네 호명부 마감 완료 체크' })).toBeChecked()
    fireEvent.click(screen.getByRole('checkbox', { name: '견본 방문 완료 체크' }))
    fireEvent.click(screen.getByRole('checkbox', { name: '상주시 대표축제 HWPX 마감 완료 체크' }))
    const { schedule, contests } = loadState().state
    expect([schedule, contests.done]).toEqual([['sample-visit'], ['sangju']])
    unmount()
    render(<App />)
    expect(screen.getByRole('checkbox', { name: '견본 방문 완료 체크' })).toBeChecked()
    fireEvent.click(screen.getByRole('link', { name: '상황판' }))
    expect(within(screen.getByRole('group', { name: '상황판 숫자 칩' })).getByRole('link', { name: /D-7 이내 마감 1건/ })).toBeVisible()
    expect(screen.getByRole('link', { name: '일정관리부, 화면 열기' }).parentElement).toHaveTextContent('다음 일정 D-6')
  })

  it('연결돼 있으면 완료한 것만 KV에도 남기고, 실패해도 화면과 저장은 그대로다', async () => {
    const answers = [Response.json({ configured: true, ok: true }), Response.json({ error: 'storage_failed' }, { status: 503 })]
    const fetched = mockServer(async (url) => {
      // 자동 호출은 정상적인 빈 답으로 받아 별도 답 큐를 쓰지 않게 한다.
      if (url === '/api/live') return Response.json({ rev: 0, items: [], at: new Date().toISOString(), events: [], agents: [], checks: [], acting: null })
      if (url === '/api/providers') return Response.json({ configured: true, providers: { 'workers-ai': true, groq: true, openrouter: true, gemini: true, gamma: true } })
      return answers.shift()!
    })
    open('security')
    await logIn()
    click('지금 동기화')
    await screen.findByText(/^현황을 동기화했습니다/)
    fireEvent.click(within(screen.getByRole('navigation')).getByRole('link', { name: '일정' }))
    const box = screen.getByRole('checkbox', { name: '견본 여행 완료 체크' })
    fireEvent.click(box)
    expect(await screen.findByText(/KV에는 기록하지 못했습니다/)).toBeVisible()
    const checkCall = fetched.mock.calls.find(([, init]) => String(init?.body ?? '').includes('"check"'))!
    expect(JSON.parse(String(checkCall[1]!.body))).toEqual({ action: 'check', itemId: 'sample-trip', name: '견본 여행' })
    expect(box).toBeChecked()
    expect(loadState().state.schedule).toEqual(['sample-trip'])
    fireEvent.click(box)
    expect(box).not.toBeChecked()
    expect(manual(fetched.mock.calls)).toHaveLength(2) // 지금 동기화 + 완료 체크
  })

  it.each([
    ['schedule', '견본 서류 마감 일정 지시', '2026-12-31 견본 서류 마감 준비 ', '일정관리부'],
    ['costs', 'Cloudflare 유료 업그레이드 불필요 지시', 'Cloudflare 유료 업그레이드 불필요', '비용관리부'],
    ['security', '31개 저장소 Dependabot 알림 활성화 지시', '31개 저장소 Dependabot 알림 활성화', '보안실'],
  ])('#/%s의 [%s]는 글과 담당을 채운 명령창을 열고, 그대로 보낼 수 있다', (tab, button, text, division) => {
    open(tab)
    click(button)
    const dialog = within(screen.getByRole('dialog', { name: 'CEO 명령창' }))
    const box = dialog.getByRole('textbox')
    expect((box as HTMLInputElement).value.trim()).toBe(text.trim())
    fireEvent.submit(box.closest('form')!)
    expect(loadState().state.commands).toMatchObject([{ text: text.trim() }])
    expect(dialog.getAllByText(new RegExp(division)).length).toBeGreaterThan(0)
    expect(box).toHaveValue('')
    fireEvent.submit(box.closest('form')!)
    expect(loadState().state.commands).toHaveLength(1)
  })

  it('커리어 화면의 [지시]는 이름만 채우고, 할 일을 적어야 저장한다', () => {
    open('career')
    click('견본 회사 가 지시')
    const box = screen.getByRole('textbox')
    expect(box).toHaveValue('[견본 회사 가] ')
    fireEvent.submit(box.closest('form')!)
    expect(loadState().state.commands).toBeUndefined()
    fireEvent.change(box, { target: { value: '[견본 회사 가] 공고 요건 정리' } })
    fireEvent.submit(box.closest('form')!)
    expect(loadState().state.commands).toMatchObject([{ text: '[견본 회사 가] 공고 요건 정리', division: 'career' }])
  })
})

describe('명령창', () => {
  const KEY = 'ceo-hq.commands.v1'
  const input = () => screen.getByLabelText('화면 명령 또는 업무 지시')
  const say = (text: string) => {
    fireEvent.change(input(), { target: { value: text } })
    click('실행')
  }

  it('Ctrl+K로 열고, 화면 명령은 실행한 뒤 닫고 알린다', () => {
    open('overview')
    fireEvent.keyDown(document.body, { code: 'KeyK', key: 'ㅏ', ctrlKey: true })
    expect(input()).toHaveFocus()
    say('승인 대기 보여줘')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(location.hash).toBe('#/projects?status=review')
    expect(screen.getByText('‘프로젝트 · 검수·승인 대기’ 화면을 열었습니다.')).toBeVisible()
    openPanel()
    say('다크 모드로 바꿔 줘')
    expect(document.documentElement.dataset.theme).toBe('dark')
    expect(loadState().state.theme).toBe('dark')
  })

  it('업무 지시는 시각과 부를 붙여 저장하고, 완료와 삭제를 할 수 있다', () => {
    const { unmount } = open('overview')
    openPanel()
    say('   ')
    expect(localStorage.getItem(KEY)).toBeNull()
    say('공모전 마감 좀 봐줘')
    expect(input()).toHaveValue('')
    unmount()
    render(<App />)
    openPanel()
    const item = screen.getByRole('checkbox', { name: '‘공모전 마감 좀 봐줘’ 완료' }).closest('li')!
    expect(item).toHaveTextContent('2027-01-04 09:00 KST')
    expect(item).toHaveTextContent('공모전·전략부')
    fireEvent.click(within(item).getByRole('checkbox'))
    expect(loadState().state.commands).toMatchObject([{ done: true }])
    expect(screen.getByRole('button', { name: '비서 채팅용 복사' })).toBeDisabled()
    click('전체', within(screen.getByRole('group', { name: '복사 범위' })))
    expect(screen.getByRole('button', { name: '비서 채팅용 복사' })).toBeEnabled()
    click('‘공모전 마감 좀 봐줘’ 삭제')
    click('확인')
    expect(loadState().state.commands).toEqual([])
  })

  it('저장하거나 복사하지 못하면 그대로 알린다', async () => {
    open('overview')
    openPanel()
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError')
    })
    say('제안서 초안 써줘')
    expect(screen.getByText(/브라우저에 저장하지 못했어요/)).toBeVisible()
    click('비서 채팅용 복사')
    expect(await screen.findByText(/복사하지 못했어요/)).toBeVisible()
  })

  it('기록이 없는 예전 파일을 가져와도 지금 기록을 지킨다', async () => {
    open('overview')
    openPanel()
    say('제안서 초안 써줘')
    click('명령창 닫기')
    fireEvent.change(screen.getByTestId('import'), { target: { files: [new File([exportJson(DEFAULTS, 0)], 'hq.json')] } })
    fireEvent.click(await screen.findByRole('button', { name: '확인' }))
    expect(await screen.findByText('JSON 파일을 가져왔습니다.')).toBeVisible()
    expect(loadState()).toMatchObject({ state: { commands: [{ text: '제안서 초안 써줘' }] }, corrupted: [] })
    openPanel()
    expect(screen.getByRole('checkbox', { name: /제안서 초안/ })).toBeVisible()
  })

  describe('음성인식', () => {
    class Fake {
      static last: Fake
      onresult?: ((e: object) => void) | null
      onerror?: ((e: object) => void) | null
      onend?: (() => void) | null
      start = vi.fn()
      abort = vi.fn()
      constructor() {
        Fake.last = this
      }
      hear = (transcript: string, isFinal: boolean, confidence = 0.9) => act(() => this.onresult?.({ results: [{ isFinal, 0: { transcript, confidence } }] }))
    }
    const listen = () => {
      vi.stubGlobal('webkitSpeechRecognition', Fake)
      open('overview')
      openPanel()
      click('말하기')
      return Fake.last
    }
    afterEach(() => vi.unstubAllGlobals())

    it('지원하지 않으면 안내하고 입력은 받는다', () => {
      open('overview')
      openPanel()
      expect(screen.getByText('이 브라우저는 음성인식을 지원하지 않아요. 아래에 입력해 주세요')).toBeVisible()
      expect(screen.queryByRole('button', { name: '말하기' })).toBeNull()
      expect(input()).toBeEnabled()
    })

    it('한국어로 듣고, 중간 결과를 보여 주다가 최종 결과를 한 번만 실행한다', () => {
      const mic = listen()
      expect(mic).toMatchObject({ lang: 'ko-KR', interimResults: true, continuous: false })
      expect(mic.start).toHaveBeenCalledOnce()
      expect(screen.getByText('듣고 있어요')).toBeVisible()
      mic.hear('제안서', false)
      expect(input()).toHaveValue('제안서')
      act(() => {
        const { onresult, onend } = mic
        const result = { results: [{ isFinal: true, 0: { transcript: '제안서 초안 써줘', confidence: 0.9 } }] }
        onresult!(result)
        mic.onresult?.(result)
        mic.onend?.()
        expect(onend).toBeTruthy()
      })
      expect(screen.queryByText('듣고 있어요')).toBeNull()
      expect(loadState().state.commands).toMatchObject([{ text: '제안서 초안 써줘', division: 'contest' }])
    })

    it('confidence가 0인 최종 결과는 인식이 끝난 뒤에 실행한다', () => {
      const mic = listen()
      mic.hear('프로젝트', true, 0)
      expect(location.hash).toBe('#/overview')
      mic.hear('프로젝트 승인 대기', true, 0)
      act(() => mic.onend!())
      expect(location.hash).toBe('#/projects?status=review')
    })

    it('중지하거나 명령창을 닫으면 마이크를 놓고 실행하지 않는다', () => {
      const mic = listen()
      mic.hear('프로젝트', false)
      click('중지')
      expect(mic.abort).toHaveBeenCalledOnce()
      expect(mic.onresult).toBeNull()
      expect(input()).toHaveValue('프로젝트')
      click('말하기')
      click('명령창 닫기')
      expect(Fake.last.abort).toHaveBeenCalledOnce()
      expect(location.hash).toBe('#/overview')
    })

    const fail = async (error: string) => {
      const mic = listen()
      await act(async () => {
        mic.onerror!({ error })
        mic.onend!()
      })
    }
    /** 실패한 뒤 마이크를 직접 열어 본 결과와 사이트 권한 */
    const device = (opened: string | null, state = 'denied') => {
      const stop = vi.fn()
      const getUserMedia = vi.fn(async () => {
        if (opened) throw new DOMException('', opened)
        return { getTracks: () => [{ stop }] }
      })
      vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { mediaDevices: { getUserMedia }, permissions: { query: async () => ({ state }) } }))
      return { stop, getUserMedia }
    }

    it.each([
      ['not-allowed', 'NotAllowedError', 'denied', /^마이크 권한이 꺼져 있어요.*not-allowed \/ NotAllowedError \/ denied/],
      ['not-allowed', 'NotAllowedError', 'granted', /사이트 권한은 허용인데 기기가 마이크를 막고.*granted/],
      ['service-not-allowed', null, 'granted', /마이크는 켜지는데.*작동하지 않아요.*service-not-allowed \/ ok \/ granted/],
      ['audio-capture', 'NotFoundError', 'granted', /마이크를 찾지 못했어요/],
      ['audio-capture', 'NotReadableError', 'granted', /통화나 녹음 중인 앱/],
    ])('%s 오류는 마이크를 열어 보고(%s, %s) 까닭과 코드를 알린다', async (error, opened, state, text) => {
      const { stop } = device(opened, state)
      await fail(error)
      expect(screen.getByText(text)).toBeVisible()
      expect(stop).toHaveBeenCalledTimes(opened ? 0 : 1) // 열어 본 마이크는 바로 놓는다.
      expect(screen.getByRole('button', { name: '말하기' })).toBeVisible()
    })

    it.each([
      ['no-speech', /말소리가 들리지/],
      ['network', /연결하지 못했어요/],
      ['aborted', /중간에 멈췄어요/],
      ['그 밖의 오류', /알아듣지 못했어요/],
    ])('%s 오류는 마이크를 열지 않고 사유와 코드를 알린다', async (error, text) => {
      const { getUserMedia } = device(null)
      await fail(error)
      expect(screen.getByText(text)).toHaveTextContent(`오류 코드: ${error}`)
      expect(getUserMedia).not.toHaveBeenCalled()
    })

    it('말을 시작하기 전에는 마이크를 따로 열지 않고, 확인하는 사이 다시 누르면 늦은 안내를 버린다', async () => {
      const { getUserMedia } = device(null)
      const mic = listen()
      expect(getUserMedia).not.toHaveBeenCalled()
      let open!: (stream: object) => void
      getUserMedia.mockImplementation(() => new Promise((resolve) => (open = resolve as typeof open)))
      act(() => {
        mic.onerror!({ error: 'not-allowed' })
        mic.onend!()
      })
      expect(screen.getByText(/마이크를 확인하고 있어요/)).toBeVisible()
      click('말하기')
      await act(async () => open({ getTracks: () => [] }))
      click('중지')
      expect(screen.queryByText(/오류 코드/)).toBeNull()
    })

    it('음성인식을 시작하다 예외가 나도 화면이 살아 있고 까닭을 알린다', async () => {
      vi.stubGlobal('webkitSpeechRecognition', class extends Fake {
        start = vi.fn(() => {
          throw new DOMException('', 'InvalidStateError')
        })
      })
      open('overview')
      openPanel()
      await act(async () => click('말하기'))
      expect(screen.getByText(/음성인식을 시작하지 못했어요.*오류 코드: start/)).toBeVisible()
      expect(screen.getByRole('button', { name: '말하기' })).toBeVisible()
      expect(input()).toBeEnabled()
    })
  })
})

it('화면을 그리다 오류가 나면 흰 화면 대신 새로고침을 안내한다', () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const Broken = () => {
    throw new Error('깨짐')
  }
  render(<ErrorBoundary><Broken /></ErrorBoundary>)
  expect(screen.getByRole('alert')).toHaveTextContent('화면을 표시하지 못했어요')
  expect(screen.getByRole('button', { name: '새로고침' })).toBeVisible()
})
