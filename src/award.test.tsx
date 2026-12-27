import { fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { AWARDS, ESTIMATE, OVERALL, awardsOf, queueId, sortAwards, tierMix, type AwardSort } from './award'
import { CONTESTS } from './data'
import { leftOf } from './ops'
import { CANDIDATES, ODDS } from './parts'
import { QA_GATES, QA_QUEUE, type QaState } from './qa'
import { saveKey } from './storage'

const now = Date.parse('2026-12-25T17:10:00+09:00')
const at = '2026-12-25T08:10:00.000Z'
const gates = QA_GATES.map((g) => g.id)
const CELL = 'Cell-Scientist v3 폴리싱'
const [LOVE, DAESUNG, YUNCHO] = ['사랑의열매 A·B 폴리싱', '대성 AI 광고 4편 (D v2 · C v1 · A v4 · B v3)', '《윤초》 v2 1차']

const open = (path: string) => {
  location.hash = `#/${path}`
  return render(<App />)
}
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
const text = (el: Element) => el.textContent!.replace(/\s+/g, ' ')
const bar = (name: string, scope: { getByRole: typeof screen.getByRole } = screen) => scope.getByRole('img', { name }).querySelector('i')!.style

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'], now })
})

describe('수상 가능성 자료', () => {
  it('아홉 항목의 Tier와 추정 구간이 확정한 값과 같고, 구간은 모두 아래가 위보다 작다', () => {
    expect(AWARDS.map((a) => [a.id, a.tier, a.odds])).toEqual([
      ['lovefruit-a', 1, [10, 20]], ['lovefruit-b', 1, [8, 15]], ['cell-scientist', 1, [8, 15]], ['orbit-scientist', 1, [7, 14]], ['sangju', 1, [5, 12]],
      ['daesung-ad', 2, [4, 8]], ['safelease', 3, [3, 7]], ['yuncho', 2, [2, 5]], ['genrank', 3, [1, 3]],
    ])
    expect(tierMix).toEqual([{ tier: 1, count: 5, odds: [5, 20] }, { tier: 2, count: 2, odds: [2, 8] }, { tier: 3, count: 2, odds: [1, 7] }])
    expect(OVERALL).toEqual({ entries: AWARDS.filter((a) => !a.submitted).length, odds: [39, 54] })
    expect(OVERALL.entries).toBe(7)
    for (const [low, high] of [OVERALL.odds, ...AWARDS.flatMap((a) => [a.odds, a.finals ?? [0, 1], a.both ?? [0, 1]])]) expect(low).toBeLessThan(high)
    expect(ODDS.map((o) => o.odds)).toEqual(sortAwards('odds').map((a) => a.odds))
  })

  it('검수 큐, 공모전, 출전 후보와 이어지고 마감이 서로 어긋나지 않는다', () => {
    const same = (a?: string, b?: string) => expect(leftOf({ at: a! }, now).deadline).toBe(leftOf({ at: b! }, now).deadline)
    for (const a of AWARDS) {
      if (a.itemId) same(a.at, QA_QUEUE.find((i) => i.id === a.itemId)!.at)
      if (a.contestId && a.at) same(a.at, CONTESTS.find((c) => c.id === a.contestId)!.deadline)
      if (a.candidate) same(a.at, CANDIDATES.find((c) => c.name === a.candidate)!.at)
    }
    expect(QA_QUEUE.map((i) => awardsOf(i.id).length)).toEqual([1, 1, 1, 2, 1, 1])
    expect(CONTESTS.every((c) => AWARDS.some((a) => a.contestId === c.id))).toBe(true)
    expect(AWARDS.filter((a) => !a.itemId).map(queueId)).toEqual(['safelease', 'genrank'])
  })

  it.each<[AwardSort, string[]]>([
    ['odds', ['lovefruit-a', 'lovefruit-b', 'cell-scientist', 'orbit-scientist', 'sangju', 'daesung-ad', 'safelease', 'yuncho', 'genrank']],
    ['due', ['cell-scientist', 'orbit-scientist', 'sangju', 'lovefruit-a', 'lovefruit-b', 'daesung-ad', 'yuncho', 'safelease', 'genrank']],
    ['tier', ['lovefruit-a', 'lovefruit-b', 'cell-scientist', 'orbit-scientist', 'sangju', 'daesung-ad', 'yuncho', 'safelease', 'genrank']],
  ])('%s 정렬의 순서', (by, ids) => {
    expect(sortAwards(by).map((a) => a.id)).toEqual(ids)
  })
})

describe('검수 카드와 보고서', () => {
  it('여섯 카드의 제목 바로 아래에 Tier, 입상 추정, 검수자를 적고, 실측 전인 것은 그렇게 적는다', () => {
    open('qa')
    const lines = screen.getAllByRole('article').map((card) => {
      const line = card.querySelector('.qa-title')!.nextElementSibling!
      return [...line.children].map(text)
    })
    const measured = '검수자: 검수실(피클) 실측'
    expect(lines).toEqual([
      ['Tier 1', '입상 추정 8~15%', measured, ESTIMATE],
      ['Tier 1', '입상 추정 7~14%', measured, ESTIMATE],
      ['Tier 1', '입상 추정 5~12%', measured, ESTIMATE],
      ['Tier 1', 'A 입상 추정 10~20%', 'B 8~15%', 'A+B 동시 14~25%', measured, ESTIMATE],
      ['Tier 2', '입상 추정 4~8%', '본선 추정 18~28%', measured, ESTIMATE],
      ['Tier 2', '입상 추정 2~5%', '검수자: 검수실(피클) · 실측 전', ESTIMATE],
    ])
  })

  it('보고서의 수상 가능성 검토는 막대와 약점, 다음 액션, 근거 등급을 적고, 없는 값의 줄은 만들지 않는다', () => {
    open('qa')
    const push = vi.spyOn(history, 'pushState')
    const review = (name: string) => within(screen.getByRole('region', { name: `${name} 검수 보고서` })).getByRole('region', { name: `${name} 수상 가능성 검토` })
    const rows = (name: string) => [...review(name).querySelectorAll('dl > div')].map((row) => [text(row.querySelector('dt')!), [...row.querySelectorAll('li')].map(text).join(' / ') || text(row.querySelector('dd')!)])
    for (const name of [CELL, LOVE, DAESUNG, YUNCHO]) click(`${name} 보고서 보기`)
    expect(within(review(CELL)).getByText('자체 추정 입상 확률 8~15%')).toBeVisible()
    expect(rows(CELL)).toEqual([
      ['Tier', 'Tier 1'], ['입상 추정', '8~15%'], ['모의·실측 점수', '모의 84.5/100'], ['수상 약점 / 감점 요인', '익명 팀명·소속 승인 미완'], ['승산 올릴 다음 액션', '팀명 확정 + 승인 후 최종 제출'], ['근거 등급', '자체 추정 · 공식 확률 아님'],
    ])
    expect(bar(`${CELL} 입상 추정 확률`)).toMatchObject({ marginLeft: '32%', width: '28%' })
    expect(rows(LOVE)).toEqual([
      ['Tier', 'Tier 1'], ['입상 추정', 'A 10~20% · B 8~15%'], ['A+B 동시', '14~25%'], ['모의·실측 점수', 'A 모의 82/100 · B 모의 80/100'], ['수상 약점 / 감점 요인', '서명 사진 미첨부'],
      ['승산 올릴 다음 액션', 'A: B 동시 응모(14~25%) + 서명 사진 1장 즉시 제출 / B: A와 동일 서명 사진 첨부(A와 동시 응모 시 14~25%)'], ['근거 등급', ESTIMATE],
    ])
    expect(within(review(LOVE)).getAllByRole('img').map((el) => el.getAttribute('aria-label'))).toEqual([`A ${LOVE} 입상 추정 확률`, `B ${LOVE} 입상 추정 확률`])
    expect(rows(DAESUNG).slice(1, 4)).toEqual([['입상 추정', '4~8%'], ['본선 추정', '18~28%'], ['모의·실측 점수', '모의 D v2 81.8 · C v1 81.5 · A v4 77.8 · B v3 76.8']])
    expect(parseFloat(bar(`${DAESUNG} 본선 추정 확률`).marginLeft)).toBeCloseTo(60)
    expect(rows(YUNCHO).map(([term]) => term)).toEqual(['Tier', '입상 추정', '수상 약점 / 감점 요인', '승산 올릴 다음 액션', '근거 등급'])
    expect(push).not.toHaveBeenCalled()
  })

  it('추정이 없는 항목에는 수상 가능성을 지어내지 않고, 요청으로 들어온 GenRank에는 적는다', () => {
    open('projects')
    for (const name of ['IRONFRONT', 'GenRank 동네 호명부']) click(`${name} 검수 요청`)
    fireEvent.click(within(screen.getByRole('navigation')).getByRole('link', { name: '검수실' }))
    click('IRONFRONT 보고서 보기')
    expect(screen.getByRole('article', { name: 'IRONFRONT' })).not.toHaveTextContent(/Tier|추정/)
    expect(screen.getByRole('article', { name: 'GenRank 동네 호명부' })).toHaveTextContent('Tier 3입상 추정 1~3%검수자: 검수실(피클) · 실측 전')
    fireEvent.click(within(screen.getByRole('navigation')).getByRole('link', { name: '공모전' }))
    expect(screen.getByRole('region', { name: '포트폴리오 수상 기대값' })).toHaveTextContent(/동네 호명부」.*검수 상태 검수 중$/)
  })
})

describe('공모전 워룸', () => {
  const portfolio = () => screen.getByRole('region', { name: '포트폴리오 수상 기대값' })
  const list = () => within(portfolio()).getByRole('list', { name: '수상 가능성 목록' })
  const rows = () => within(list()).getAllByRole('listitem')
  const names = () => rows().map((li) => text(li.querySelector('b')!))
  const block = (name: string) => screen.getByRole('checkbox', { name: `${name} 완료` }).closest('li')!.querySelector('.contest-blocks > :last-child')!
  const status = (el: Element) => text([...el.querySelectorAll('.badge')].at(-1)!)
  const judged = (id: string, verdict: 'pass' | 'reject'): QaState['marks'] => ({ [id]: { gates: verdict === 'pass' ? gates : [], verdict, at, ...(verdict === 'reject' && { reason: '여백' }) } })

  it('기대값 카드는 전체 추정과 Tier 분포, 아홉 줄을 적고, 확률마다 자체 추정이라고 밝힌다', () => {
    open('contests')
    expect(within(portfolio()).getByText('7편 동시 제출 시 1편 이상 입상 추정 39~54%').nextElementSibling).toHaveTextContent(ESTIMATE)
    expect(within(within(portfolio()).getByRole('list', { name: 'Tier 분포' })).getAllByRole('listitem').map(text)).toEqual(['Tier 1 5편(5~20%)', 'Tier 2 2편(2~8%)', 'Tier 3 2편(1~7%)'])
    expect(rows()).toHaveLength(9)
    for (const [i, a] of sortAwards('odds').entries()) {
      expect(text(rows()[i])).toContain(`Tier ${a.tier}입상 추정 ${a.odds[0]}~${a.odds[1]}%${a.finals ? '본선 추정 18~28%' : ''}${ESTIMATE}`)
      expect(text(rows()[i])).toContain(`수상 약점: ${a.weak}승산 올릴 액션: ${a.action}`)
      expect(bar(`${a.name} 입상 추정 확률`)).toMatchObject({ marginLeft: `${a.odds[0] * 4}%` })
    }
    expect(screen.queryAllByRole('article')).toHaveLength(0)
  })

  it('정렬 칩은 확률순에서 시작해 줄만 다시 놓고, 주소와 히스토리를 바꾸지 않으며, 폼을 닫고 돌아와도 고른 것을 지킨다', async () => {
    open('contests')
    const push = vi.spyOn(history, 'pushState')
    const chips = within(within(portfolio()).getByRole('group', { name: '수상 가능성 정렬' }))
    expect(chips.getAllByRole('button').map((b) => [b.textContent, b.getAttribute('aria-pressed')])).toEqual([['확률순', 'true'], ['마감순', 'false'], ['Tier순', 'false']])
    expect(names()[0]).toBe('사랑의열매 A 「복지 누락 영수증」')
    click('마감순')
    expect([names()[0], names().at(-1)]).toEqual(['Cell-Scientist v3', 'GenRank 「동네 호명부」'])
    click('Tier순')
    expect(rows().map((li) => text(li.querySelector('.badge')!))).toEqual(['Tier 1', 'Tier 1', 'Tier 1', 'Tier 1', 'Tier 1', 'Tier 2', 'Tier 2', 'Tier 3', 'Tier 3'])
    expect(push).not.toHaveBeenCalled()
    expect(location.hash).toBe('#/contests')

    click('새 항목 추가') // 편집 중이거나 파트를 고르면 카드를 접는다.
    expect(screen.queryByRole('region', { name: '포트폴리오 수상 기대값' })).toBeNull()
    click('취소')
    await vi.waitFor(() => expect(history.state?.layer ?? 0).toBe(0))
    expect(screen.getByRole('button', { name: 'Tier순' })).toHaveAttribute('aria-pressed', 'true')
    click('모의심사')
    expect(screen.queryByRole('region', { name: '포트폴리오 수상 기대값' })).toBeNull()
  })

  it('공모전 카드의 수상 가능성은 검수 큐의 지금 상태를 따르고, 직접 더한 공모전에는 없다', () => {
    const mine = { id: 'user-1', name: '새 공모전', deadline: '2027-01-05T10:00', tags: [], memo: '' }
    saveKey('contests', { items: [mine], done: [], removed: [] })
    const { unmount } = open('contests')
    expect(text(block('Cell-Scientist 사전제안서'))).toBe(`수상 가능성TierTier 1추정 확률입상 추정 8~15%${ESTIMATE}검수 상태검수 중(게이트 3/5)`)
    expect(text(block('대성 AI 광고'))).toContain('입상 추정 4~8%본선 추정 18~28%')
    expect(['상주시 대표축제', '대성 AI 광고', 'GenRank 동네 호명부'].map((name) => status(block(name)))).toEqual(['검수 중(게이트 3/5)', '검수 중(게이트 2/5)', '6차 제출 완료 · Tier 3 종료'])
    expect(rows().map(status)).toEqual([...Array(6).fill('검수 중'), '제출 완료·심사 대기', '검수 중', '6차 제출 완료 · Tier 3 종료'])
    expect(text(block('새 공모전'))).toMatch(/^출전 전략/)
    unmount()

    saveKey('qa', { requests: [], marks: { ...judged('cell-scientist-v3', 'pass'), ...judged('lovefruit-ab', 'reject'), 'daesung-ad': { gates: gates.slice(0, 3) } } })
    open('contests')
    expect(['Cell-Scientist 사전제안서', '대성 AI 광고'].map((name) => status(block(name)))).toEqual(['통과', '검수 중(게이트 3/5)'])
    expect(rows().slice(0, 4).map(status)).toEqual(['반려', '반려', '통과', '검수 중'])
  })

  it('검수실에서 판정하면 공모전 화면의 배지가 바로 바뀌고, 재검수하면 돌아온다', async () => {
    open('qa')
    const go = (name: string) => fireEvent.click(within(screen.getByRole('navigation')).getByRole('link', { name }))
    for (const gate of QA_GATES.filter((g) => ['anti', 'ceo'].includes(g.id))) fireEvent.click(screen.getByRole('checkbox', { name: `${CELL} ${gate.name}` }))
    click(`${CELL} 검수 통과`)
    go('공모전')
    expect(status(block('Cell-Scientist 사전제안서'))).toBe('통과')
    go('검수실')
    click('통과 1')
    click(`${CELL} 재검수`)
    go('공모전')
    expect(status(block('Cell-Scientist 사전제안서'))).toBe('검수 중(게이트 3/5)')
    go('검수실')
    click(`${CELL} 반려`)
    click('수치·근거 보완')
    await vi.waitFor(() => expect(history.state?.layer ?? 0).toBe(0))
    go('공모전')
    expect(status(block('Cell-Scientist 사전제안서'))).toBe('반려')
  })
})
