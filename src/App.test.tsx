import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { DEFAULTS, PREFIX, exportJson, loadState } from './storage'

const open = (tab: string) => {
  location.hash = `#/${tab}`
  return render(<App />)
}
const click = (name: string | RegExp, within_ = screen as Pick<typeof screen, 'getByRole'>) => fireEvent.click(within_.getByRole('button', { name }))

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'], now: Date.parse('2027-01-04T09:00:00+09:00') })
  vi.spyOn(window, 'confirm').mockReturnValue(true)
})

describe('헤더와 개요', () => {
  it('KPI와 조직도, 버전을 보여 준다', () => {
    open('overview')
    const kpi = (label: string) => within(screen.getByLabelText('핵심 지표')).getByText(label).parentElement
    expect(kpi('가동 중')).toHaveTextContent('4')
    expect(kpi('검수·승인 대기')).toHaveTextContent('3')
    expect(kpi('D-7 이내 마감')).toHaveTextContent('2')
    expect(kpi('완료')).toHaveTextContent('3')
    for (const name of [/개발본부/, /공모전·전략본부/, /영상·미디어제작본부/, /커리어·학습본부/, 'CEO(대표)', '총괄 비서실']) expect(screen.getByRole('heading', { name })).toBeVisible()
    expect(screen.getByText('v1.0.0')).toBeVisible()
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
    vi.mocked(confirm).mockReturnValueOnce(false)
    click('전체 데이터 초기화')
    expect(loadState().state.view).toBe('list')
    click('전체 데이터 초기화')
    expect(localStorage).toHaveLength(0)
  })

  it('손상된 저장 데이터가 있으면 알리고 앱은 계속 열린다', () => {
    localStorage.setItem(`${PREFIX}contests`, 'null')
    open('contests')
    expect(screen.getByRole('alert')).toHaveTextContent('손상')
    expect(screen.getByRole('heading', { name: 'GenRank 동네 호명부' })).toBeVisible()
  })
})
