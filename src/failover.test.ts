// 무인 폴백 엔진의 순수 로직 — 상태 정리·상태 보기·/wall.html 라벨·쪽지 발신자(system-fallback).
import { describe, expect, it } from 'vitest'
import {
  FAILOVER_AFTER_MS,
  FAILOVER_EVERY_MINUTES,
  FAILOVER_KEY,
  FAILOVER_RUNS_KEEP,
  cleanFailoverRun,
  cleanFailoverState,
  emptyFailoverState,
  failoverLabel,
  failoverStatusOf,
  type FailoverRun,
} from './failover'
import { RELAY_IDS, RELAY_SYSTEM_ID, RELAY_SYSTEM_NAME, cleanRelayList, isRelayId, isRelayMessage, isRelayPeer, parseRelayDraft, relayAiName, relaySummary } from './relayBridge'

const AT = '2026-12-30T04:10:00.000Z'
const run = (more: Partial<FailoverRun> = {}): FailoverRun => ({
  at: AT,
  trigger: 'auto',
  ok: true,
  by: 'workers-ai',
  acting: 'claude',
  ms: 120,
  processed: { relay: 3, commands: 1, radar: 1, alert: 1, wake: 0 },
  ...more,
})
const hhmm = (iso: string) => new Date(Date.parse(iso) + 9 * 3_600_000).toISOString().slice(11, 16)

describe('무인 폴백 상태 정리·보기', () => {
  it('빈 값·깨진 값은 빈 상태로 본다', () => {
    for (const raw of [null, undefined, 1, 'x', [], {}]) expect(cleanFailoverState(raw)).toEqual(emptyFailoverState())
  })

  it('믿을 수 있는 실행 기록만 남기고, 모르는 provider·잘못된 acting은 버린다', () => {
    expect(cleanFailoverRun({ ...run(), acting: 'gemini' })).toBeNull()
    expect(cleanFailoverRun({ ...run(), at: 'not-a-date' })).toBeNull()
    expect(cleanFailoverRun({ ...run(), by: 'openai-paid' })).toMatchObject({ by: 'none' })
    expect(cleanFailoverRun({ ...run(), trigger: 'hack' })).toMatchObject({ trigger: 'auto' })
    expect(cleanFailoverRun({ ...run(), processed: { relay: -1, commands: 999, radar: 'x', alert: 2, wake: 1 } })).toMatchObject({
      processed: { relay: 0, commands: 0, radar: 0, alert: 2, wake: 1 },
    })
    expect(cleanFailoverRun({ ...run(), ok: 'yes' })).toMatchObject({ ok: false })
    expect(cleanFailoverRun({ ...run(), messageIds: ['a', 3, 'b'] })).toMatchObject({ messageIds: ['a', 'b'] })
  })

  it('지난 실행은 최근 것만 남기고, last가 없으면 마지막 실행으로 채운다', () => {
    const state = cleanFailoverState({
      checkedAt: AT,
      episode: { startedAt: AT, alertedAt: null, radarAt: null, forced: 'x' },
      runs: [run({ at: '2026-12-30T01:00:00.000Z' }), run({ at: '2026-12-30T02:00:00.000Z' }), { broken: true }, ...Array.from({ length: 8 }, (_, i) => run({ at: `2026-12-30T0${i}:30:00.000Z` }))],
      handledRelay: ['a', 2, '', 'b'],
      handledCommands: null,
    })
    expect(state.runs).toHaveLength(FAILOVER_RUNS_KEEP)
    expect(state.last?.at).toBe(state.runs.at(-1)?.at)
    expect(state.episode).toEqual({ startedAt: AT, alertedAt: null, radarAt: null })
    expect(state.handledRelay).toEqual(['a', 'b'])
    expect(state.handledCommands).toEqual([])
  })

  it('상태 보기: 기준 20분 · 5분 점검 · 강제 시험 구간은 active로 세지 않는다', () => {
    expect(failoverStatusOf(emptyFailoverState())).toMatchObject({
      engine: 'unattended-failover',
      thresholdMinutes: FAILOVER_AFTER_MS / 60_000,
      checkEveryMinutes: FAILOVER_EVERY_MINUTES,
      active: false,
      last: null,
      checkedAt: null,
    })
    expect(FAILOVER_AFTER_MS).toBe(20 * 60_000)
    expect(FAILOVER_KEY).toBe('hq:failover')
    const real = failoverStatusOf(cleanFailoverState({ episode: { startedAt: AT, alertedAt: AT, radarAt: null }, last: run() }))
    expect(real).toMatchObject({ active: true, handoffAlertAt: AT, last: { ok: true, processed: { relay: 3, commands: 1, radar: 1, alert: 1 } } })
    const forced = failoverStatusOf(cleanFailoverState({ episode: { startedAt: AT, alertedAt: null, radarAt: null, forced: true }, last: run({ trigger: 'force-test' }) }))
    expect(forced.active).toBe(false)
  })

  it('상태 줄 라벨: 성공만 OK, 시험은 시험 OK, 실패는 오류, 기록이 없으면 대기', () => {
    const status = (last: FailoverRun | null, extra: object = {}) => ({ ...failoverStatusOf(emptyFailoverState()), last, ...extra })
    expect(failoverLabel(null, hhmm)).toBe('무인엔진 대기')
    expect(failoverLabel(status(null), hhmm)).toBe('무인엔진 대기')
    expect(failoverLabel(status(run()), hhmm)).toBe('무인엔진 OK · 13:10')
    expect(failoverLabel(status(run({ trigger: 'force-test' })), hhmm)).toBe('무인엔진 시험 OK · 13:10')
    expect(failoverLabel(status(run({ ok: false, error: 'ai_failed' })), hhmm)).toBe('무인엔진 오류 · 13:10')
  })
})

describe('쪽지의 무인 폴백 발신자(system-fallback)', () => {
  it('주소로 지정할 수 있는 값(RELAY_IDS)은 그대로 다섯이고, 무인 폴백은 발신자로만 읽어 준다', () => {
    expect(RELAY_IDS).toEqual(['pickle', 'claude', 'muse', 'dots', 'all'])
    expect(RELAY_SYSTEM_ID).toBe('system-fallback')
    expect(isRelayId(RELAY_SYSTEM_ID)).toBe(true)
    expect(isRelayPeer(RELAY_SYSTEM_ID)).toBe(false)
    expect(isRelayPeer('all')).toBe(true)
    for (const id of RELAY_IDS) expect(isRelayPeer(id)).toBe(true)
    expect(relayAiName(RELAY_SYSTEM_ID)).toBe(RELAY_SYSTEM_NAME)
    expect(relayAiName(RELAY_SYSTEM_ID)).toBe('무인 폴백')
  })

  it('사람·AI는 from·to로 system-fallback을 내세울 수 없다(서버만 쓴다)', () => {
    const draft = (more: object) => ({ from: 'pickle', to: 'claude', topic: '제목', body: '본문', ...more })
    expect(parseRelayDraft(draft({ from: RELAY_SYSTEM_ID }))).toEqual({ ok: false, error: 'invalid_from' })
    expect(parseRelayDraft(draft({ to: RELAY_SYSTEM_ID }))).toEqual({ ok: false, error: 'invalid_to' })
    expect(parseRelayDraft({ to: 'claude', topic: '제목', body: '본문' }, 'claude')).toMatchObject({ ok: true, draft: { from: 'claude', to: 'claude' } })
  })

  it('저장된 쪽지 중 발신자가 system-fallback인 것은 살리고, 받는 쪽이 system-fallback인 깨진 줄은 버린다', () => {
    const base = { topic: '무인엔진 경보', body: '내용', needsReply: false, status: 'unread', createdAt: AT }
    const list = cleanRelayList([
      { ...base, id: 'a', from: RELAY_SYSTEM_ID, to: 'claude' },
      { ...base, id: 'b', from: 'pickle', to: RELAY_SYSTEM_ID },
      { ...base, id: 'c', from: RELAY_SYSTEM_ID, to: 'all' },
      { ...base, id: 'd', from: 'pickle', to: 'claude' },
    ])
    expect(list.map((m) => m.id)).toEqual(['a', 'c', 'd'])
    expect(list.every(isRelayMessage)).toBe(true)
    // 받는 AI(claude) 앞 미읽음 요약에 무인 폴백 쪽지가 들어간다(최신순).
    expect(relaySummary(list, 'claude').latest.map((m) => m.id)).toEqual(['d', 'a'])
  })
})
