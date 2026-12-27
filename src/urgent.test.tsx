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

describe('상황판의 숫자 칩 (중복 긴급 결재 배너 대신)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now, toFake: ['Date'] })
    location.hash = '#/overview'
    savePersonal()
  })
  afterEach(() => vi.useRealTimers())
  const banner = () => screen.queryByRole('region', { name: '긴급 결재' })
  const chip = (name: RegExp) => within(screen.getByRole('group', { name: '상황판 숫자 칩' })).getByRole('link', { name })

  it('긴급 결재 배너 없이 숫자 칩 세 개로 요약하고, 칩은 그 화면으로 간다', () => {
    saveKey('commands', [order('a')])
    saveKey('relay', { a: { stage: 4 } })
    saveKey('reports', [report('a', '확인 필요')])
    render(<App />)
    expect(banner()).toBeNull() // 초슬림 상황판: 중복 긴급 배너를 두지 않는다.
    const chips = within(screen.getByRole('group', { name: '상황판 숫자 칩' })).getAllByRole('link')
    expect(chips.map((a) => [a.getAttribute('href'), a.textContent])).toEqual([
      ['#/qa', '결재4'], // 승인 대기 3 + 릴레이 ④ 지시 1
      ['#/schedule', expect.stringMatching(/^D-7\d+$/)],
      ['#/projects?status=active', '가동3'],
    ])
    fireEvent.click(chips[0])
    expect(location.hash).toBe('#/qa')
  })

  it('기본 상태에서는 결재 3건과 가동 3개를 적고, 수치가 바뀌면 칩이 따라간다', () => {
    render(<App />)
    expect(chip(/결재 대기 3건/)).toHaveTextContent('결재3')
    expect(chip(/가동 중 프로젝트 3개/)).toHaveTextContent('가동3')
    expect(banner()).toBeNull()
    cleanup()
    localStorage.clear()
    savePersonal()
    saveKey('commands', [order('a')])
    saveKey('relay', { a: { stage: 4 } })
    render(<App />)
    expect(chip(/결재 대기 4건/)).toHaveTextContent('결재4')
  })

  it('셋이 모두 0이면 칩도 0을 적고 배너는 없다', () => {
    const all = agenda(OWN, now)
    saveKey('schedule', all.map((i) => i.id))
    saveKey('contests', { ...DEFAULTS.contests, done: all.flatMap((i) => i.contestId ?? []) })
    saveKey('projects', Object.fromEntries(mergeProjects({}).filter((p) => p.status === 'review').map((p) => [p.id, { status: 'active' as const }])))
    render(<App />)
    expect(count(loadState().state)).toEqual({ due: 0, approval: 0, fix: 0 })
    expect(chip(/결재 대기 0건/)).toHaveTextContent('결재0')
    expect(banner()).toBeNull()
  })
})
it('검수 큐의 기본 항목에는 통과한 것이 없어 승인 대기가 0에서 시작한다', () => expect(qaItems().filter((i) => i.verdict === 'pass')).toEqual([]))
