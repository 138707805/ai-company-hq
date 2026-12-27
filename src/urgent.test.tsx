import { PERSONAL, savePersonal } from './test-personal'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Reporter } from './agents'
import App from './App'
import type { Command } from './commands'
import { mergeProjects } from './logic'
import { agenda, countDueSoon } from './ops'
import { qaItems, qaWaiting } from './qa'
import { qaItemOf } from './relay'
import { DEFAULTS, loadState, saveKey, type State } from './storage'
import { signatureOf, urgentOf } from './urgent'

const now = Date.parse('2026-12-25T08:00:00Z')
const order = (id: string, more: Partial<Command> = {}): Command => ({ id, at: '2026-12-25T00:00:00.000Z', text: `지시 ${id}`, division: 'schedule', done: false, ...more })
const report = (command: string, text: string, ai: Reporter = 'gpt') => ({ command, ai, state: 'done' as const, at: '2026-12-25T01:00:00.000Z', text })
const OWN = { ...DEFAULTS, personal: PERSONAL }
const count = (change: Partial<State>) => urgentOf({ ...OWN, ...change }, now)
const pass = { gates: ['rule', 'facts', 'look', 'ceo'], verdict: 'pass', at: '2026-12-25T01:00:00.000Z' } as const

describe('긴급 결재의 세 수', () => {
  const none = count({})

  it('마감은 일정에서, 승인 대기는 홈의 결재 대기(검수·승인 대기 프로젝트)와 같다', () => {
    expect(none).toEqual({ due: countDueSoon(agenda(OWN, now)), approval: mergeProjects({}).filter((p) => p.status === 'review').length, fix: 0 })
    expect(none.due).toBeGreaterThan(0)
    const done = agenda(OWN, now)
    expect(count({ schedule: done.map((i) => i.id), contests: { ...DEFAULTS.contests, done: done.flatMap((i) => i.contestId ?? []) } }).due).toBe(0)
  })

  it('승인 대기에는 릴레이 ④에 머문 지시를 더하되, 이미 센 검수 항목의 지시와 완료한 지시는 빼고, ③과 ⑤는 세지 않는다', () => {
    const relay = { a: { stage: 3 }, b: { stage: 4 }, c: { stage: 4 }, d: { stage: 5 } }
    const commands = [order('a'), order('b'), order('c', { done: true }), order('d')]
    expect(count({ commands, relay }).approval).toBe(none.approval + 1)
    const qa = { requests: [qaItemOf(order('b'), '보고')], marks: { 'command-b': { ...pass, gates: [...pass.gates] } } }
    expect(qaWaiting(qa, {}).some((i) => i.id === 'command-b')).toBe(true)
    expect(count({ commands, relay, qa }).approval).toBe(none.approval + 1) // 두 번 세지 않는다.
  })

  it('GPT 보완은 첫 줄이 보완이나 확인 필요이고 아직 ⑤ 전인 지시만 센다', () => {
    const commands = ['a', 'b', 'c', 'd', 'e'].map((id) => order(id, { done: id === 'e' }))
    const reports = [report('a', '보완 필요\n- 근거'), report('b', '확인 필요'), report('c', '통과 가능\n보완 필요'), report('d', '보완 필요'), report('e', '보완 필요'), report('gone', '보완 필요'), report('c', '보완 필요', 'claude')]
    expect(count({ commands, reports, relay: { d: { stage: 5 } } }).fix).toBe(2)
  })

  it('수가 하나라도 바뀌면 서명이 달라진다', () => {
    const base = { due: 1, approval: 12, fix: 0 }
    expect(new Set([base, { ...base, due: 11 }, { ...base, approval: 2 }, { ...base, fix: 1 }].map(signatureOf)).size).toBe(4)
  })
})

describe('개요의 긴급 결재 배너', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now, toFake: ['Date'] })
    location.hash = ''
    savePersonal()
  })
  afterEach(() => vi.useRealTimers())
  const banner = () => screen.queryByRole('region', { name: '긴급 결재' })

  it('항목마다 그 화면으로 가고, 0건인 항목은 적지 않는다', () => {
    saveKey('commands', [order('a')])
    saveKey('relay', { a: { stage: 4 } })
    saveKey('reports', [report('a', '확인 필요')])
    render(<App />)
    const links = within(banner()!).getAllByRole('link')
    expect(links.map((a) => [a.getAttribute('aria-label'), a.getAttribute('href')])).toEqual([
      [expect.stringMatching(/^긴급: D-7 이내 마감 \d+건, 일정 화면 열기$/), '#/schedule'],
      ['긴급: 승인 대기 4건, 검수실 화면 열기', '#/qa'],
      ['긴급: GPT 보완 필요 1건, 검수실 화면 열기', '#/qa'],
    ])
    fireEvent.click(links[1])
    expect(location.hash).toBe('#/qa')
    cleanup()
    localStorage.clear()
    savePersonal()
    location.hash = ''
    render(<App />)
    expect(within(banner()!).getAllByRole('link')).toHaveLength(2) // 기본 상태의 마감과 승인 대기(검수·승인 대기 프로젝트)
  })

  it('닫으면 같은 수치에서는 다시 열어도 숨고, 수치가 바뀌면 다시 보이며, 히스토리는 쌓지 않는다', () => {
    const push = vi.spyOn(history, 'pushState')
    const { unmount } = render(<App />)
    fireEvent.click(screen.getByRole('button', { name: '긴급 결재 배너 닫기' }))
    expect(banner()).toBeNull()
    expect(JSON.parse(localStorage.getItem('ceo-hq.urgent.dismissed')!)).toBe(signatureOf(count({})))
    expect(push).not.toHaveBeenCalled()
    unmount()
    const again = render(<App />)
    expect(banner()).toBeNull()
    again.unmount()
    saveKey('commands', [order('a')])
    saveKey('relay', { a: { stage: 4 } })
    render(<App />)
    expect(banner()).toHaveTextContent('승인 대기 4건')
  })

  it('셋이 모두 0이면 그리지 않는다', () => {
    const all = agenda(OWN, now)
    saveKey('schedule', all.map((i) => i.id))
    saveKey('contests', { ...DEFAULTS.contests, done: all.flatMap((i) => i.contestId ?? []) })
    saveKey('projects', Object.fromEntries(mergeProjects({}).filter((p) => p.status === 'review').map((p) => [p.id, { status: 'active' as const }])))
    render(<App />)
    expect(count(loadState().state)).toEqual({ due: 0, approval: 0, fix: 0 })
    expect(banner()).toBeNull()
  })
})
it('검수 큐의 기본 항목에는 통과한 것이 없어 승인 대기가 0에서 시작한다', () => expect(qaItems().filter((i) => i.verdict === 'pass')).toEqual([]))
