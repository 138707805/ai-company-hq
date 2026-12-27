import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { version } from '../package.json'
import App from './App'
import { QA_GATES } from './qa'

// jsdom에는 화면 너비와 CSS가 없다. 좁은 화면에만 나오는 것은 마크업에서 hidden이라 이름이 비므로 선택자로 찾고, 보이는 모습과 접근성 이름은 E2E에서 확인한다.
const open = (tab: string) => {
  location.hash = `#/${tab}`
  return render(<App />)
}
const nav = () => screen.getByRole('navigation')
const bar = () => [...nav().querySelectorAll<HTMLElement>('a:not(.more), button')]
const nameOf = (el: HTMLElement) => (el.querySelector('.narrow') ?? el).textContent
const chips = () => document.querySelector<HTMLElement>('ul[aria-label="업무 화면 전환"]')
const more = () => nav().querySelector('button[aria-label="더보기"]')!
const sheet = () => screen.queryByRole('dialog', { name: '더보기' })
const layer = (n: number) => vi.waitFor(() => expect(history.state?.layer ?? 0).toBe(n))
const openSheet = async () => {
  fireEvent.click(more())
  await layer(1)
  return within(sheet()!)
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'], now: Date.parse('2026-12-25T17:30:00+09:00') })
})

describe('하단 탭바', () => {
  it('좁은 화면에는 링크 다섯과 더보기 버튼만 두고, 나머지 열두 화면은 넓은 화면에만 둔다', () => {
    open('overview')
    expect(bar().map((el) => [el.tagName, el.getAttribute('href'), nameOf(el)?.replace(/6 대기 6건$/, '')])).toEqual([
      ['A', '#/overview', '홈'],
      ['A', '#/chat', '채팅'],
      ['A', '#/projects', '업무'],
      ['A', '#/schedule', '일정'],
      ['A', '#/qa', '검수'],
      ['BUTTON', null, '더보기'],
    ])
    expect(within(nav()).getAllByRole('link').map((a) => a.matches('.more'))).toEqual([false, false, true, false, true, false, true, true, true, true, true, true, false, true, true, true, true])
    expect(more()).toHaveAttribute('aria-haspopup', 'dialog')
    expect(more()).toHaveAttribute('aria-expanded', 'false')
  })

  it('넓은 화면의 이름은 열일곱 개다', () => {
    open('overview')
    const names = ['개요', '비서실 채팅', '조직도', '프로젝트', '공모전', '일정', '비용', '정보본부', '영상·미디어본부', '커리어', '실익관리본부', '보안실', '검수실', '법무실', '조직진단', '제안·개선함', '헌법·SOP']
    for (const [i, link] of within(nav()).getAllByRole('link').entries()) expect(link).toHaveAccessibleName(names[i])
    expect(within(nav()).queryByRole('button')).toBeNull()
  })

  it.each([
    [['projects', 'contests', 'media', 'career'], '업무'],
    [['org', 'diagnosis', 'proposals', 'security', 'legal', 'intel', 'costs', 'benefits', 'charter'], '더보기'],
    [['overview', 'chat', 'schedule', 'qa'], null],
  ])('#/%s에서는 %s 탭도 활성이다', (tabs, active) => {
    for (const tab of tabs) {
      const { unmount } = open(tab)
      expect(bar().filter((el) => el.matches('.here, button[aria-current]')).map(nameOf)).toEqual(active ? [active] : [])
      expect([...nav().querySelectorAll('[aria-current="page"]')].map((a) => a.getAttribute('href'))).toEqual([`#/${tab}`])
      unmount()
    }
  })

  it('검수 배지는 판정이 남은 수를 세고, 0이면 사라진다', () => {
    open('qa')
    const badge = () => nav().querySelector('.count')
    const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
    const link = nav().querySelector('a[href="#/qa"]')!
    expect(badge()).toHaveTextContent(/^6 대기 6건$/)
    const names = screen.getAllByRole('article').map((el) => el.getAttribute('aria-label') ?? el.querySelector('h3')!.textContent!)
    expect(names).toHaveLength(6)
    fireEvent.click(within(nav()).getByRole('link', { name: '프로젝트' }))
    click('IRONFRONT 검수 요청')
    expect(badge()).toHaveTextContent(/^7 대기 7건$/)
    fireEvent.click(link)
    for (const g of QA_GATES) fireEvent.click(screen.getByRole('checkbox', { name: `IRONFRONT ${g.name}` }))
    click('IRONFRONT 검수 통과')
    expect(badge()).toHaveTextContent(/^6 대기 6건$/)
    for (const name of names) {
      click(`${name} 반려`)
      fireEvent.change(screen.getByLabelText(/^반려 사유/), { target: { value: '여백' } })
      click('반려 확정')
    }
    expect(badge()).toBeNull()
    click('반려 6')
    click(`${names[0]} 재검수`)
    expect(badge()).toHaveTextContent(/^1 대기 1건$/)
  })
})

describe('업무 칩', () => {
  it('업무 네 화면의 맨 위에만 있고, 지금 화면을 짚으며, 옮겨도 엔트리를 늘리지 않는다', () => {
    open('projects')
    const push = vi.spyOn(history, 'pushState')
    const link = (name: string) => within(chips()!).getByText(name)
    for (const [name, href, title] of [['공모전', '#/contests', '공모전·전략본부'], ['미디어', '#/media', '영상·미디어본부'], ['커리어', '#/career', '커리어·학습본부'], ['프로젝트', '#/projects', '실시간 프로젝트 보드']]) {
      fireEvent.click(link(name))
      expect(location.hash).toBe(href)
      expect([...chips()!.querySelectorAll('a')].map((a) => [a.textContent, a.getAttribute('href')])).toEqual([['프로젝트', '#/projects'], ['공모전', '#/contests'], ['미디어', '#/media'], ['커리어', '#/career']])
      expect([...chips()!.querySelectorAll('[aria-current="page"]')]).toEqual([link(name)])
      expect(screen.getByRole('main').firstElementChild).toBe(chips())
      expect(screen.getAllByRole('heading', { level: 2 })[0]).toHaveTextContent(title)
    }
    expect(push).not.toHaveBeenCalled()
    expect(screen.getAllByRole('navigation')).toHaveLength(1)
  })

  it.each(['overview', 'chat', 'org', 'schedule', 'costs', 'intel', 'security', 'qa', 'legal', 'charter'])('#/%s에는 없다', (tab) => {
    open(tab)
    expect(chips()).toBeNull()
  })
})

describe('더보기 시트', () => {
  it('아홉 화면과 저장 안내·설정을 차례로 두고, 지금 화면에 표시한다', async () => {
    open('security')
    const view = await openSheet()
    expect(sheet()).toHaveAttribute('aria-modal', 'true')
    expect(more()).toHaveAttribute('aria-expanded', 'true')
    expect(view.getAllByRole('listitem').map((li) => li.querySelector('span')!.textContent)).toEqual(['조직도', '조직진단', '제안·개선함', '보안실', '법무실', '정보본부', '비용', '실익관리본부', '헌법·SOP', '저장 안내·설정'])
    expect(view.getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(['#/org', '#/diagnosis', '#/proposals', '#/security', '#/legal', '#/intel', '#/costs', '#/benefits', '#/charter'])
    expect(view.getAllByRole('listitem').filter((li) => li.textContent!.includes('현재'))).toEqual([view.getByRole('link', { current: 'page' }).parentElement])
    expect(view.getByRole('link', { current: 'page' })).toHaveAccessibleName('보안실')
    for (const li of view.getAllByRole('listitem')) expect(li.querySelectorAll('svg')).toHaveLength(2)
  })

  it('항목을 누르면 그 화면으로 가고, 지금 화면을 눌러도 닫히며, 엔트리는 남지 않는다', async () => {
    open('overview')
    for (const [name, href] of [['비용', '#/costs'], ['헌법·SOP', '#/charter'], ['헌법·SOP', '#/charter']]) {
      fireEvent.click((await openSheet()).getByRole('link', { name }))
      expect(sheet()).toBeNull()
      await vi.waitFor(() => expect([location.hash, history.state]).toEqual([href, { layer: 0, base: ['overview'] }]))
    }
  })

  it.each([
    ['뒤로가기', () => history.back()],
    ['Escape', () => fireEvent.keyDown(document.body, { key: 'Escape' })],
    ['닫기 버튼', () => fireEvent.click(screen.getByRole('button', { name: '더보기 닫기' }))],
    ['배경', () => fireEvent.click(sheet()!)],
  ])('%s로 시트만 닫는다', async (_, close) => {
    open('contests')
    fireEvent.click((await openSheet()).getByRole('heading')) // 시트 안을 누르면 닫히지 않는다.
    expect(sheet()).not.toBeNull()
    act(() => void close())
    await vi.waitFor(() => expect(sheet()).toBeNull())
    await layer(0)
    expect(location.hash).toBe('#/contests')
    expect(more()).toHaveAttribute('aria-expanded', 'false')
  })

  it('저장 안내·설정은 시트를 닫고 맨 아래의 설정을 편다', async () => {
    open('projects')
    const details = screen.getByText('저장 안내·설정').closest('details')!
    for (let i = 0; i < 2; i++) { // 이미 펴져 있어도 접지 않는다.
      fireEvent.click((await openSheet()).getByRole('button', { name: '저장 안내·설정' }))
      expect(sheet()).toBeNull()
      expect(details.open).toBe(true)
      await vi.waitFor(() => expect(details.querySelector('summary')).toHaveFocus())
      await layer(0)
    }
    expect(within(details).getAllByRole('button')).toHaveLength(3)
  })

  it('확인창과 명령창은 바깥을 눌러도 닫히지 않는다', () => {
    open('overview')
    for (const name of ['명령창 열기', '전체 데이터 초기화']) {
      fireEvent.click(screen.getAllByRole('button', { name })[0]) // 명령창은 홈의 보고 카드에서도 연다. 앞의 것이 헤더의 버튼이다.
      const dialog = screen.getAllByRole('dialog').at(-1)!
      fireEvent.click(dialog)
      expect(dialog).toBeInTheDocument()
    }
  })
})

it('버전은 2.20.0이다', () => {
  open('overview')
  expect(version).toBe('2.20.0')
  expect(screen.getByTestId('app-version')).toHaveTextContent('v2.20.0')
})
