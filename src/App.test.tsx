import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { DEFAULTS, PREFIX, exportJson, loadState } from './storage'

const open = (tab: string) => {
  location.hash = `#/${tab}`
  return render(<App />)
}
const click = (name: string | RegExp, within_ = screen as Pick<typeof screen, 'getByRole'>) => fireEvent.click(within_.getByRole('button', { name }))

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'], now: Date.parse('2027-01-04T09:00:00+09:00') })
})

describe('헤더와 개요', () => {
  it('KPI와 조직도, 버전을 보여 준다', () => {
    open('overview')
    const kpi = (label: string) => within(screen.getByLabelText('핵심 지표')).getByText(label).parentElement
    expect(kpi('가동 중')).toHaveTextContent('4')
    expect(kpi('검수·승인 대기')).toHaveTextContent('3')
    expect(kpi('D-7 이내 마감')).toHaveTextContent('2')
    expect(kpi('완료')).toHaveTextContent('3')
    for (const name of ['개발본부', '공모전·전략본부', '영상·미디어제작본부', '커리어·학습본부', '정보센터', '보안센터', 'CEO(대표)', '총괄 비서실']) expect(screen.getByRole('heading', { name })).toBeVisible()
    expect(screen.getByText('v1.1.0')).toBeVisible()
  })

  it('조직도는 여섯 본부를 보여 주고, 정보센터와 보안센터의 역할과 담당 영역을 적는다', () => {
    open('overview')
    const divisions = within(screen.getByRole('region', { name: '조직도' })).getAllByRole('article')
    expect(divisions).toHaveLength(6)
    for (const [i, name, role, areas] of [
      [4, '정보센터', '공개 뉴스와 정책·CVE 소식을 자동으로 모아 요약합니다', ['공개 OSINT', 'AI·우주·국제안보', '정책·CVE']],
      [5, '보안센터', '본인 계정·저장소·웹앱을 방어하고 보안 앱과 사업을 기획합니다', ['방어 보안', '취약점 탐지', '이상 접속 로그']],
    ] as const) {
      const card = within(divisions[i])
      expect(card.getByRole('heading', { name })).toBeVisible()
      expect(card.getByText(role)).toBeVisible()
      expect(card.getAllByRole('listitem').map((li) => li.textContent)).toEqual(areas)
    }
  })

  it('탭 링크로 화면을 바꾼다', async () => {
    open('overview')
    fireEvent.click(screen.getByRole('link', { name: '공모전' }))
    expect(await screen.findByRole('heading', { name: '공모전 D-day' })).toBeVisible()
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
    vi.stubGlobal('matchMedia', () => ({ matches: true }))
    open('overview')
    vi.unstubAllGlobals()
    expect(screen.getByRole('button', { name: '라이트 모드로 바꾸기' })).toBeVisible()
    expect(localStorage).toHaveLength(0)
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
    expect(screen.getByRole('article')).toHaveAccessibleName('대성 AI 광고 A·B')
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
  const names = () => screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)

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
    fireEvent.click(screen.getByLabelText('GenRank 동네 호명부 완료'))
    const done = screen.getByText('완료한 항목 1개').closest('details')!
    expect(done).not.toHaveAttribute('open')
    expect(done).toHaveTextContent('GenRank 동네 호명부')
    expect(loadState().state.contests.done).toEqual(['genrank'])
  })
})

describe('영상 파이프라인과 체크리스트', () => {
  it('단계를 누르면 현재·다음 단계와 진행률이 바뀌고 저장된다', () => {
    open('video')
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
    expect(screen.getByRole('heading', { name: 'GenRank 동네 호명부' })).toBeVisible()
  })
})

describe('뒤로가기', () => {
  const tab = () => screen.getByRole('navigation').querySelector('[aria-current]')!.textContent
  const go = (name: string) => fireEvent.click(screen.getByRole('link', { name }))
  const traverse = (delta: number) =>
    act(async () => {
      const done = new Promise((resolve) => addEventListener('popstate', resolve, { once: true }))
      history.go(delta)
      await done
      await new Promise((resolve) => setTimeout(resolve, 20)) // hashchange와 뒤따르는 정리까지 기다린다.
    })
  const layer = (n: number) => vi.waitFor(() => expect(history.state?.layer ?? 0).toBe(n))

  it.each(['', '#/foo'])('해시가 “%s”이면 엔트리를 늘리지 않고 개요로 바꾼다', (hash) => {
    location.hash = hash
    const before = history.length
    render(<App />)
    expect(location.hash).toBe('#/overview')
    expect(tab()).toContain('개요')
    expect(history).toHaveLength(before)
  })

  it('같은 탭은 엔트리를 만들지 않고, 뒤로가기는 직전 탭으로 돌아간다', async () => {
    open('overview')
    const push = vi.spyOn(history, 'pushState')
    go('개요')
    expect(push).not.toHaveBeenCalled()
    go('프로젝트')
    go('공모전')
    expect(push).toHaveBeenCalledTimes(2)
    document.documentElement.scrollTop = 500
    await traverse(-1)
    expect(tab()).toContain('프로젝트')
    expect(document.documentElement.scrollTop).toBe(0)
    await traverse(-1)
    expect(tab()).toContain('개요')
    expect(push).toHaveBeenCalledTimes(2)
  })

  it('확인창, 편집기, 탭 순서로 하나씩 되돌린다', async () => {
    open('overview')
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
    expect(tab()).toContain('개요')
  })

  it.each([
    ['취소', () => click('취소')],
    ['Escape', () => fireEvent.keyDown(document.body, { key: 'Escape' })],
  ])('%s로 폼을 닫으면 엔트리도 정리한다', async (_, close) => {
    open('overview')
    go('공모전')
    for (let i = 0; i < 3; i++) {
      click('새 항목 추가')
      await layer(1)
      close()
      expect(screen.queryByRole('form')).toBeNull()
      await layer(0)
    }
    await traverse(-1)
    expect(tab()).toContain('개요')
  })

  it('조합 중인 글자를 지우는 Escape는 폼을 닫지 않는다', () => {
    open('contests')
    click('새 항목 추가')
    fireEvent.keyDown(screen.getByLabelText('이름'), { key: 'Escape', isComposing: true })
    expect(screen.getByRole('form')).toBeVisible()
  })

  it('폼을 연 채 다른 탭으로 가면 폼 엔트리는 남지 않는다', async () => {
    open('contests')
    click('새 항목 추가')
    await layer(1)
    const before = history.length
    go('영상제작')
    expect(location.hash).toBe('#/video')
    expect(history).toHaveLength(before)
    await traverse(-1)
    expect(tab()).toContain('공모전')
    expect(screen.queryByRole('form')).toBeNull()
  })
})

describe('개요 링크와 프로젝트 필터', () => {
  const pressed = (group: string) => within(screen.getByRole('group', { name: group })).getAllByRole('button', { pressed: true }).map((b) => b.textContent)

  it('KPI와 본부 카드는 목적지를 밝히는 링크다', () => {
    open('overview')
    const links = within(screen.getByRole('main')).getAllByRole('link')
    expect(links.map((a) => [a.getAttribute('aria-label'), a.getAttribute('href')])).toEqual([
      ['가동 중 4개 프로젝트, 프로젝트 보드에서 보기', '#/projects?status=active'],
      ['검수·승인 대기 3개 프로젝트, 프로젝트 보드에서 보기', '#/projects?status=review'],
      ['D-7 이내 마감 2개 공모전, 공모전 D-day에서 보기', '#/contests'],
      ['완료 3개 프로젝트, 프로젝트 보드에서 보기', '#/projects?status=done'],
      ['개발본부, 프로젝트 보드에서 보기', '#/projects?division=dev'],
      ['공모전·전략본부, 공모전 D-day에서 보기', '#/contests'],
      ['영상·미디어제작본부, 영상 제작 파이프라인에서 보기', '#/video'],
      ['커리어·학습본부, 프로젝트 보드에서 보기', '#/projects?division=career'],
      ['정보센터, 프로젝트 보드에서 보기', '#/projects?division=intel'],
      ['보안센터, 프로젝트 보드에서 보기', '#/projects?division=security'],
    ])
    for (const link of links) expect(link.querySelector('a, button, input')).toBeNull()
  })

  it('쿼리로 열면 필터가 켜지고, 칩을 바꾸면 엔트리를 늘리지 않고 주소만 바꾼다', () => {
    open('projects?status=review')
    expect(pressed('상태 필터')).toEqual(['검수·승인 대기'])
    expect(pressed('본부 필터')).toEqual(['전체'])
    expect(screen.getAllByRole('article')).toHaveLength(3)
    const push = vi.spyOn(history, 'pushState')
    click('공모전·전략본부')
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
    click('명령창 열기')
    say('다크 모드로 바꿔 줘')
    expect(document.documentElement.dataset.theme).toBe('dark')
    expect(loadState().state.theme).toBe('dark')
  })

  it('업무 지시는 시각과 본부를 붙여 저장하고, 완료와 삭제를 할 수 있다', () => {
    const { unmount } = open('overview')
    click('명령창 열기')
    say('   ')
    expect(localStorage.getItem(KEY)).toBeNull()
    say('공모전 마감 좀 봐줘')
    expect(input()).toHaveValue('')
    unmount()
    render(<App />)
    click('명령창 열기')
    const item = screen.getByRole('checkbox', { name: '‘공모전 마감 좀 봐줘’ 완료' }).closest('li')!
    expect(item).toHaveTextContent('2027-01-04 09:00 KST')
    expect(item).toHaveTextContent('공모전·전략본부')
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
    click('명령창 열기')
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
    click('명령창 열기')
    say('제안서 초안 써줘')
    click('명령창 닫기')
    fireEvent.change(screen.getByTestId('import'), { target: { files: [new File([exportJson(DEFAULTS, 0)], 'hq.json')] } })
    fireEvent.click(await screen.findByRole('button', { name: '확인' }))
    expect(await screen.findByText('JSON 파일을 가져왔습니다.')).toBeVisible()
    expect(loadState()).toMatchObject({ state: { commands: [{ text: '제안서 초안 써줘' }] }, corrupted: [] })
    click('명령창 열기')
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
      click('명령창 열기')
      click('말하기')
      return Fake.last
    }
    afterEach(() => vi.unstubAllGlobals())

    it('지원하지 않으면 안내하고 입력은 받는다', () => {
      open('overview')
      click('명령창 열기')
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

    it.each([
      ['not-allowed', /권한이 꺼져/],
      ['no-speech', /말소리가 들리지/],
      ['network', /연결하지 못했어요/],
      ['그 밖의 오류', /알아듣지 못했어요/],
    ])('%s 오류는 사유를 알린다', (error, text) => {
      const mic = listen()
      act(() => {
        mic.onerror!({ error })
        mic.onend!()
      })
      expect(screen.getByText(text)).toBeVisible()
      expect(screen.getByRole('button', { name: '말하기' })).toBeVisible()
    })
  })
})
