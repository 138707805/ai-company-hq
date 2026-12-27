import { fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import type { Command } from './commands'
import type { UnitId } from './data'
import { relatedChecks } from './legal'
import { QA_GATES, checkGate, judged, qaItems, requested, type QaState } from './qa'
import { flatten, merge } from './live'
import { CHECKPOINT, RELAY, advanced, autoAdvanced, canAdvance, forced, isRelay, linkedQa, qaItemOf, reasonOf, relayOf } from './relay'
import { DEFAULTS, exportJson, loadState, parseImport, saveKey, type State } from './storage'

const now = Date.parse('2026-12-25T08:00:00Z')
const order = (division: UnitId | null = 'schedule', more: Partial<Command> = {}): Command => ({ id: 'job', at: '2026-12-25T00:00:00.000Z', text: '다음 주 일정 정리', division, done: false, ...more })
const at = (stage: number) => ({ job: { stage } })
/** 그 지시를 검수 큐에 넣고 게이트를 count개 확인한 상태 */
function checked(command: Command, count: number = QA_GATES.length): QaState {
  let qa = requested(undefined, qaItemOf(command, '보고'))
  for (const { id } of QA_GATES.slice(0, count)) qa = checkGate(qa, linkedQa(command, qa)!, id)
  return qa
}
const view = (command: Command, change: Partial<State>) => relayOf(command, { ...DEFAULTS, ...change })
const legalOf = (command: Command) => relatedChecks(command).map((c) => c.id)

describe('단계 전이', () => {
  it('첫 단계에서 시작해 한 번에 하나씩, 검문까지는 막지 않고 넘어간다', () => {
    const command = order()
    let state: State = { ...DEFAULTS }
    const seen = [relayOf(command, state).stage]
    for (let i = 0; i < 5; i++) {
      state = { ...state, relay: advanced(command, state, now) }
      seen.push(relayOf(command, state).stage)
    }
    expect(seen).toEqual([1, 2, 3, 4, 4, 4]) // 검수가 없어 검문에서 멈춘다.
    expect(state.relay).toEqual({ job: { stage: 4, at: '2026-12-25T08:00:00.000Z' } })
    expect(RELAY).toHaveLength(5)
  })

  it('조건을 모두 채우면 결재로 넘어가고, 거기서 끝난다', () => {
    const command = order('contest')
    const state: State = { ...DEFAULTS, relay: at(4), qa: checked(command), legal: legalOf(command) }
    expect(view(command, state)).toMatchObject({ reasons: [], blocked: false, legal: { done: 2, all: 2 } })
    const relay = advanced(command, state, now)
    expect(relay.job.stage).toBe(5)
    expect(canAdvance(view(command, { ...state, relay }))).toBe(false)
    expect(advanced(command, { ...state, relay }, now)).toEqual(relay)
  })
})

describe('결재 앞의 검문', () => {
  const command = order('contest')
  const legal = legalOf(command)
  it.each<[string, Partial<State>, RegExp[]]>([
    ['검수 항목이 없음', { legal }, [/^연결된 검수 항목이 없습니다/]],
    ['게이트가 모자람', { legal, qa: checked(command, 3) }, [/^검수 게이트 3\/5만/]],
    ['법무가 하나 남음', { legal: legal.slice(1), qa: checked(command) }, [/^법무 체크 1\/2: 공모전 출품의 소속기관 승인 확인 남음$/]],
    ['법무가 모두 남음', { qa: checked(command) }, [/외 1건 남음$/]],
    ['둘 다 모자람', { qa: checked(command, 0) }, [/^검수 게이트 0\/5/, /^법무 체크 0\/2/]],
  ])('%s이면 막는다', (_, change, reasons) => {
    const state = { ...change, relay: at(CHECKPOINT) }
    const now4 = view(command, state)
    expect(now4.blocked).toBe(true)
    expect(canAdvance(now4)).toBe(false)
    expect(now4.reasons).toHaveLength(reasons.length)
    now4.reasons.forEach((r, i) => expect(r.text).toMatch(reasons[i]))
    expect(advanced(command, { ...DEFAULTS, ...state }, now)).toEqual(state.relay)
    expect(view(command, { ...change, relay: at(3) }).blocked).toBe(false) // 검문에 오기 전에는 막힌 것이 아니다.
  })

  it('게이트를 다 채웠어도 반려면 막고, 재검수해 통과하면 푼다', () => {
    const cleared = checked(command)
    const rejected = judged(cleared, linkedQa(command, cleared)!, 'reject', now, '출처 누락')
    expect(view(command, { qa: rejected, legal, relay: at(4) })).toMatchObject({ blocked: true, reasons: [{ from: 'qa', text: '검수실이 반려했습니다: 출처 누락' }] })
    const passed = judged(cleared, linkedQa(command, cleared)!, 'pass', now, '')
    expect(view(command, { qa: passed, legal, relay: at(4) }).blocked).toBe(false)
  })

  it('검수 항목은 지시에서 넘긴 것이 먼저이고, 없으면 같은 프로젝트의 것이다', () => {
    const linked = order('media', { projectId: 'daesung-ad' })
    expect(linkedQa(linked)?.linkedProject).toBe('daesung-ad')
    expect(linkedQa(linked, checked(linked, 0))?.id).toBe('command-job')
    expect(linkedQa(order('media'))).toBeUndefined()
    expect(qaItems().some((i) => i.linkedProject === undefined)).toBe(true) // 프로젝트가 없는 지시가 프로젝트 없는 항목에 붙지 않는다.
  })

  it('담당을 정하지 못한 지시도 검수실을 거쳐 지날 수 있다', () => {
    const loose = order(null, { text: '점심 메뉴' })
    expect(qaItemOf(loose, '').division).toBe('qa')
    expect(view(loose, { qa: checked(loose), relay: at(4) }).blocked).toBe(false)
  })
})

describe('GPT 검수와 이어지기', () => {
  const command = order()
  const gpt = (text: string) => [{ command: 'job', ai: 'gpt' as const, state: 'done' as const, at: '2026-12-25T01:00:00.000Z', text }]
  it.each<[string, string | null, boolean]>([['통과 가능\n- 좋음', '통과 가능', false], ['보완 필요\n- 근거', '보완 필요', true], ['확인 필요', '확인 필요', true], ['의견\n보완 필요', null, false]])('첫 줄 “%s”', (text, opinion, warned) => {
    expect(view(command, { reports: gpt(text) })).toMatchObject({ opinion, warned })
  })

  it('통과 가능이어도 게이트가 모자라면 막는다', () => {
    expect(view(command, { reports: gpt('통과 가능'), relay: at(4) })).toMatchObject({ blocked: true, ready: false })
  })

  it.each(['보완 필요', '확인 필요'])('%s면 게이트와 법무를 마쳤어도 막고 까닭을 적는다', (opinion) => {
    const state: State = { ...DEFAULTS, reports: gpt(`${opinion}\n- 근거`), relay: at(4), qa: checked(command) }
    const held = relayOf(command, state)
    expect(held).toMatchObject({ warned: true, blocked: true, ready: false, reasons: [{ from: 'gpt', text: `GPT 검수: ${opinion} — 보완 후 다시 받거나 사유를 적고 예외 통과하세요` }] })
    expect(canAdvance(held)).toBe(false)
    expect(advanced(command, state, now)).toEqual(at(4))
    expect(view(command, { ...state, relay: at(3) })).toMatchObject({ warned: true, blocked: false }) // 검문에 오기 전에는 주의만 한다.
  })

  it('통과 가능이고 게이트와 법무를 마치면 준비됨이고 넘어간다. 검수를 받지 않았으면 넘길 수는 있어도 준비됨은 아니다', () => {
    const contest = order('contest')
    const state: State = { ...DEFAULTS, reports: gpt('통과 가능'), relay: at(4), qa: checked(contest), legal: legalOf(contest) }
    expect(relayOf(contest, state)).toMatchObject({ reasons: [], blocked: false, ready: true })
    expect(advanced(contest, state, now).job).toEqual({ stage: 5, at: '2026-12-25T08:00:00.000Z' })
    const unseen = relayOf(contest, { ...state, reports: undefined })
    expect([unseen.ready, canAdvance(unseen)]).toEqual([false, true])
  })
})

describe('강제 예외 통과', () => {
  const command = order('contest')
  const reports = [{ command: 'job', ai: 'gpt' as const, state: 'done' as const, at: '2026-12-25T01:00:00.000Z', text: '보완 필요' }]
  const state: State = { ...DEFAULTS, reports, relay: at(4) }

  it.each(['', '  ', '가', ' 가 ', '\n\t가'])('사유 “%s”로는 넘기지 못한다', (reason) => {
    expect(reasonOf(reason)).toBeNull()
    expect(forced(command, state, reason, now)).toEqual(at(4))
  })

  it('사유를 적으면 ⑤로 가고, 언제 무엇을 넘겼는지 남긴다', () => {
    const relay = forced(command, state, ' 마감이 오늘이라\n먼저 냅니다 ', now)
    const when = '2026-12-25T08:00:00.000Z'
    expect(relay.job).toEqual({ stage: 5, at: when, override: { reason: '마감이 오늘이라 먼저 냅니다', at: when, by: 'ceo', overridden: ['gpt', 'qa', 'legal'] } })
    expect(relayOf(command, { ...state, relay })).toMatchObject({ stage: 5, blocked: false, override: relay.job.override })
    expect(isRelay(relay)).toBe(true)
  })

  it('반려도 넘길 수 있고, 넘긴 것만 적으며, 사유는 200자까지 담는다', () => {
    const cleared = checked(command)
    const qa = judged(cleared, linkedQa(command, cleared)!, 'reject', now, '출처 누락')
    const { override } = forced(command, { ...state, reports: undefined, legal: legalOf(command), qa }, '가'.repeat(300), now).job
    expect(override).toMatchObject({ overridden: ['qa'], reason: '가'.repeat(200) })
  })

  it('막히지 않았거나 검문에 있지 않으면 예외 기록을 남기지 않는다', () => {
    const open: State = { ...DEFAULTS, relay: at(4), qa: checked(command), legal: legalOf(command) }
    expect(forced(command, open, '급합니다', now)).toEqual(at(4))
    for (const stage of [1, 3, 5]) expect(forced(command, { ...state, relay: at(stage) }, '급합니다', now)).toEqual(at(stage))
  })

  it('기록은 서버로 그대로 오가고, 저장했다 열어도 남는다', () => {
    const saved: State = { ...DEFAULTS, commands: [command], relay: forced(command, state, '급합니다', now) }
    expect(merge(DEFAULTS, Object.entries(flatten(saved))).relay).toEqual(saved.relay)
    saveKey('relay', saved.relay)
    expect(loadState()).toMatchObject({ state: { relay: saved.relay }, corrupted: [] })
    expect(parseImport(exportJson(saved, now)).relay).toEqual(saved.relay)
  })
})

describe('자동 전이', () => {
  const command = order()
  const reports = (text: string) => [{ command: 'job', ai: 'gpt' as const, state: 'done' as const, at: '2026-12-25T01:00:00.000Z', text }]
  const ready: State = { ...DEFAULTS, autoRelay: true, commands: [command, order('contest', { id: 'other' })], reports: reports('통과 가능'), relay: { ...at(4), other: { stage: 4 } }, qa: checked(command) }

  it('켰고 준비된 지시만 ⑤로 넘기고, 다른 지시는 그대로 둔다', () => {
    const relay = autoAdvanced(ready)
    expect(relay).toEqual({ job: { stage: 5 }, other: { stage: 4 } })
    expect(isRelay(relay)).toBe(true)
    expect(autoAdvanced({ ...ready, relay: relay! })).toBeNull()
  })

  it.each<[string, Partial<State>]>([
    ['꺼져 있음', { autoRelay: false }],
    ['고른 적 없음', { autoRelay: undefined }],
    ['GPT 보완 필요', { reports: reports('보완 필요') }],
    ['GPT 검수를 받지 않음', { reports: [] }],
    ['게이트가 모자람', { qa: checked(command, 3) }],
    ['아직 ③', { relay: at(3) }],
  ])('%s이면 넘기지 않는다', (_, change) => expect(autoAdvanced({ ...ready, ...change })).toBeNull())
})

it('저장된 단계의 형식을 검사한다', () => {
  expect(isRelay({ a: { stage: 1 }, b: { stage: 5, at: '2026-12-25T00:00:00.000Z' } })).toBe(true)
  for (const bad of [[], { a: { stage: 0 } }, { a: { stage: 6 } }, { a: { stage: 1.5 } }, { a: { stage: '2' } }, { a: { stage: 2, at: '어제' } }]) expect(isRelay(bad)).toBe(false)
})

it('예외 통과 기록이 손상되면 받아들이지 않는다', () => {
  const override = { reason: '급합니다', at: '2026-12-25T00:00:00.000Z', by: 'ceo', overridden: ['gpt'] }
  const mark = (change: object, stage = 5) => ({ a: { stage, override: { ...override, ...change } } })
  expect(isRelay(mark({}))).toBe(true)
  for (const bad of [mark({}, 4), { a: { stage: 5, override: null } }, ...[{ reason: ' 가 ' }, { reason: '가'.repeat(201) }, { reason: 1 }, { at: '어제' }, { at: undefined }, { by: 'pickle' }, { overridden: [] }, { overridden: ['dev'] }, { overridden: [['gpt']] }, { overridden: 'gpt' }].map((c) => mark(c))]) expect(isRelay(bad), JSON.stringify(bad)).toBe(false)
  localStorage.setItem('ai-company-hq:v1:relay', JSON.stringify(mark({ by: 'pickle' })))
  expect(loadState()).toMatchObject({ corrupted: ['relay'], state: { relay: undefined } })
})

describe('#/qa의 자동 릴레이', () => {
  const command = order('contest', { text: '공모전 제안서' })
  beforeEach(() => {
    location.hash = '#/qa'
  })
  const bar = () => within(screen.getByRole('group', { name: '‘공모전 제안서’ 자동 릴레이' }))
  const next = () => bar().queryByRole<HTMLButtonElement>('button', { name: /다음 단계로$/ })
  const current = () => bar().getAllByRole('listitem').find((li) => li.getAttribute('aria-current') === 'step')!

  it('지시가 없으면 안내하고, 있으면 최신순으로 모두 놓는다', () => {
    const { unmount } = render(<App />)
    expect(screen.getByRole('region', { name: '자동 릴레이' })).toHaveTextContent('맡긴 지시가 없습니다')
    unmount()
    saveKey('commands', [command, order('dev', { id: 'new', text: '나중 지시' })])
    render(<App />)
    expect([...screen.getByRole('list', { name: '지시 릴레이' }).children].map((li) => li.querySelector('b')!.textContent)).toEqual(['나중 지시', '공모전 제안서'])
  })

  it('누를 때마다 한 단계씩 가다 검문에서 막히고, 검수와 법무를 마치면 결재까지 간다', () => {
    saveKey('commands', [command])
    const push = vi.spyOn(history, 'pushState')
    render(<App />)
    for (const name of RELAY.slice(0, 3)) {
      expect(current()).toHaveTextContent(name)
      fireEvent.click(next()!)
    }
    expect(current()).toHaveTextContent('④ 검수·법무 검문 막힘')
    expect(current()).toHaveClass('held')
    expect(next()).toBeDisabled()
    expect(next()).toHaveAccessibleDescription(/연결된 검수 항목이 없습니다.*법무 체크 0\/2/)
    expect(bar().getByRole('link', { name: '법무실 열기' })).toHaveAttribute('href', '#/legal')

    fireEvent.click(screen.getByRole('button', { name: '공모전 제안서 검수 요청' }))
    const card = within(screen.getByRole('article', { name: '공모전 제안서' }))
    expect(card.getByText('릴레이 ④ 검수·법무 검문')).toBeVisible()
    for (const g of QA_GATES) fireEvent.click(card.getByRole('checkbox', { name: `공모전 제안서 ${g.name}` }))
    expect(next()).toHaveAccessibleDescription(/^법무 체크 0\/2/)

    fireEvent.click(within(screen.getByRole('navigation')).getByRole('link', { name: '법무실' }))
    for (const { name } of relatedChecks(command)) fireEvent.click(screen.getByRole('checkbox', { name }))
    fireEvent.click(within(screen.getByRole('navigation')).getByRole('link', { name: '검수실' }))
    expect(current()).not.toHaveClass('held')
    fireEvent.click(next()!)
    expect(current()).toHaveTextContent('⑤ CEO 결재/완료')
    expect(next()).toBeNull()
    expect(loadState().state.relay?.job.stage).toBe(5)
    expect(push).not.toHaveBeenCalled()
  })

  const reports = (text: string) => [{ command: 'job', ai: 'gpt' as const, state: 'done' as const, at: '2026-12-25T01:00:00.000Z', text }]

  it('GPT가 보완 필요라 하면 사유를 적어야만 예외로 넘기고, 사유와 넘긴 검문을 보여 준다', () => {
    saveKey('commands', [command])
    saveKey('relay', at(4))
    saveKey('reports', reports('보완 필요'))
    const push = vi.spyOn(history, 'pushState')
    render(<App />)
    expect(next()).toBeDisabled()
    expect(next()).toHaveAccessibleDescription(/^GPT 검수: 보완 필요 — .*연결된 검수 항목이 없습니다.*법무 체크 0\/2/)
    expect(bar().getByRole('link', { name: '개요 열기' })).toHaveAttribute('href', '#/overview')
    const force = bar().getByRole('button', { name: '‘공모전 제안서’ 사유 입력 후 강제 예외 통과' })
    const reason = bar().getByRole('textbox', { name: /^예외 통과 사유/ })
    for (const text of ['', ' 가 ']) {
      fireEvent.change(reason, { target: { value: text } })
      expect(force).toBeDisabled()
    }
    fireEvent.change(reason, { target: { value: '마감이 오늘입니다' } })
    fireEvent.click(force)
    expect(current()).toHaveTextContent('⑤ CEO 결재/완료')
    expect(bar().getByText('CEO 결재까지 끝났습니다')).toBeVisible()
    expect(bar().getByText(/^예외 통과: 마감이 오늘입니다 ·/)).toHaveTextContent(/KST$/)
    expect(bar().getByText(/예외로 넘긴 것: GPT 검수·검수실·법무실$/)).toHaveTextContent('GPT 검수: 보완 필요')
    expect(loadState().state.relay?.job.override).toMatchObject({ reason: '마감이 오늘입니다', overridden: ['gpt', 'qa', 'legal'] })
    expect(push).not.toHaveBeenCalled()
  })

  it('준비되면 강조하고, 자동 전이를 켜면 바로 넘기며, 설정은 새로 열어도 남는다', () => {
    saveKey('commands', [command])
    saveKey('relay', at(4))
    saveKey('reports', reports('통과 가능'))
    saveKey('qa', checked(command))
    saveKey('legal', legalOf(command))
    const push = vi.spyOn(history, 'pushState')
    const { unmount } = render(<App />)
    const auto = () => screen.getByRole('switch', { name: /^릴레이 자동 전이/ })
    expect(bar().getByText('CEO 결재로 넘길 준비됨')).toBeVisible()
    expect(next()).toHaveClass('ready')
    expect(auto()).not.toBeChecked()
    expect(current()).toHaveTextContent('④')
    fireEvent.click(auto())
    expect(current()).toHaveTextContent('⑤ CEO 결재/완료')
    expect(bar().getByText(/예외 통과 없음$/)).toBeVisible()
    expect(loadState().state).toMatchObject({ autoRelay: true, relay: { job: { stage: 5 } } })
    unmount()
    render(<App />)
    expect(auto()).toBeChecked()
    fireEvent.click(auto())
    expect(loadState().state.autoRelay).toBe(false)
    expect(push).not.toHaveBeenCalled()
  })

  it('자동 전이를 켜 두어도 막는 것이 있으면 멈추고, 마지막 게이트를 채우는 순간 넘어간다', () => {
    saveKey('commands', [command])
    saveKey('relay', at(4))
    saveKey('reports', reports('통과 가능'))
    saveKey('qa', checked(command, 3))
    saveKey('legal', legalOf(command))
    saveKey('autoRelay', true)
    render(<App />)
    expect(current()).toHaveTextContent('④ 검수·법무 검문 막힘')
    const article = within(screen.getByRole('article', { name: '공모전 제안서' }))
    for (const gate of QA_GATES.slice(3)) fireEvent.click(article.getByRole('checkbox', { name: `공모전 제안서 ${gate.name}` }))
    expect(current()).toHaveTextContent('⑤ CEO 결재/완료')
  })
})
