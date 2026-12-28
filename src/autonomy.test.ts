import { describe, expect, it } from 'vitest'
import { FAILOVER_COOLDOWN_MS, coalesceTransitions, isTransition, nextTransition, transitionDetail, type Duty, type LastTransition, type Transition } from './acting'
import type { LeadId } from './agents'
import {
  AUTONOMY_TIERS,
  INTENT_PRINCIPLES,
  autonomyPolicyView,
  classifyAutonomy,
  inferIntent,
  isAutonomyLogEntry,
  readLiveAutonomy,
  recentAutonomyDecisions,
  summarizeAutonomy,
  type AutonomyLogEntry,
} from './autonomy'

const NOW = Date.parse('2026-12-28T10:00:00+09:00')
const isoAgo = (min: number) => new Date(NOW - min * 60_000).toISOString()
const duty = (ago: Partial<Record<LeadId, number | null>>, more: Partial<Duty> = {}): Duty => ({
  agents: (Object.entries(ago) as [LeadId, number | null][]).map(([id, min]) => ({ id, seen: min === null ? null : isoAgo(min) })),
  now: NOW,
  ...more,
})

describe('3색 자율 판단 규칙', () => {
  it.each<[string, 'green' | 'yellow' | 'red']>([
    ['안양 오늘 날씨 요약해 줘', 'green'],
    ['이번 주 마감 확인해 줘', 'green'],
    ['일정 겹치는지 확인해 줘', 'green'],
    ['버그 원인 진단해 줘', 'green'],
    ['캐시 상태 점검해 줘', 'green'],
    ['PR #10 머지해 줘', 'yellow'],
    ['공모전 제출 패키지 준비해 줘', 'yellow'],
    ['거래처에 문의 메일 초안 써 줘', 'yellow'],
    ['저장소 이름 바꿔 줘', 'yellow'],
    ['앱 리메이크 결정 도와줘', 'yellow'],
    ['버그 고쳐 줘', 'yellow'],
    ['카드 결제해 줘', 'red'],
    ['유료 크레딧 충전해 줘', 'red'],
    ['학원에 전화 걸어서 확인해 줘', 'red'],
    ['오래된 기록 삭제해 줘', 'red'],
    ['겸직 여부 확인해 줘', 'red'],
    ['비밀번호 바꿔 줘', 'red'],
    ['여권 정보 정리해 줘', 'red'],
  ])('“%s” → %s', (text, tier) => {
    const got = classifyAutonomy(text)
    expect(got.tier).toBe(tier)
    expect(got.label).toBe(AUTONOMY_TIERS.find((t) => t.id === tier)!.label)
    expect(got.allowedAction).toBeTruthy()
    expect(got.remainingRisk).toBeTruthy()
    expect(got.reason).toBeTruthy()
    expect(Array.isArray(got.matchedRules)).toBe(true)
  })

  it('빨강은 초록·노랑 낱말이 함께 있어도 낮아지지 않고, AI 없이 결정적으로 같다', () => {
    const mixed = classifyAutonomy('결제하고 정리해서 요약해 줘')
    expect(mixed.tier).toBe('red')
    expect(mixed.matchedRules.some((m) => m.startsWith('red:'))).toBe(true)
    expect(mixed.matchedRules.some((m) => m.startsWith('green:'))).toBe(true)
    expect(classifyAutonomy('결제하고 정리해서 요약해 줘')).toEqual(mixed)
    expect(inferIntent('결제하고 정리해서 요약해 줘', 'red')).toBeUndefined()
    // 금액·번호 모양도 빨강
    expect(classifyAutonomy(['메일', ['a', 'b.co'].join('@'), '로 보내 줘'].join(' ')).tier).toBe('red')
  })

  it('규칙에 없는 애매한 문장은 노랑(1탭 대기)으로 사람에게 확인을 맡긴다', () => {
    const got = classifyAutonomy('두 번째 것 아무거나 처리해 줘')
    expect(got.tier).toBe('yellow')
    expect(got.reason).toContain('규칙 미분류')
  })

  it('애매한 초록·노랑에만 의도 유추를 기록하고, 빨강에는 쓰지 않는다', () => {
    expect(inferIntent('그거 좀 요약해 줘', 'green')).toContain('의도 유추:')
    expect(inferIntent('PR 그거 머지해 줘', 'yellow')).toContain('의도 유추:')
    expect(inferIntent('안양 오늘 날씨를 간단히 요약해 줘', 'green')).toBeUndefined()
    expect(inferIntent('카드 결제해 줘', 'red')).toBeUndefined()
  })

  it('정책 요약은 3단계와 추상 원칙만 담는다', () => {
    const policy = autonomyPolicyView()
    expect(policy.tiers.map((t) => t.id)).toEqual(['green', 'yellow', 'red'])
    expect(policy.gate).toContain('권한대행 ON')
    expect(policy.intentPrinciples).toEqual([...INTENT_PRINCIPLES])
    expect(policy.intentPrinciples.length).toBe(6)
  })
})

describe('핑퐁 방지 쿨다운과 테스트 전환', () => {
  const lastFailback = (minAgo: number): LastTransition => ({ from: 'pickle', to: 'claude', at: isoAgo(minAgo), reason: 'timeout' })

  it('쿨다운 안의 자동 복귀(failback)는 참고, 5분이 지나면 한 번만 되돌린다', () => {
    const d = duty({ pickle: 0, claude: 1 })
    const blocked = nextTransition({ prev: 'claude', candidate: 'pickle', last: lastFailback(1), duty: d, now: NOW })
    expect(blocked).toEqual({ from: 'claude', acting: 'claude', reason: 'failback', record: false, suppressed: 'cooldown' })
    const allowed = nextTransition({ prev: 'claude', candidate: 'pickle', last: lastFailback(FAILOVER_COOLDOWN_MS / 60_000 + 1), duty: d, now: NOW })
    expect(allowed).toEqual({ from: 'claude', acting: 'pickle', reason: 'failback', record: true })
  })

  it('지금 맡은 AI의 신호가 진짜 끊겼으면 쿨다운 안이어도 넘긴다', () => {
    // claude가 20분 전에 끊겼고 pickle이 살아 있으면, 적어도 손실을 막기 위해 pickle로 간다.
    const d = duty({ pickle: 0, claude: 20 })
    const got = nextTransition({ prev: 'claude', candidate: 'pickle', last: lastFailback(1), duty: d, now: NOW })
    expect(got).toMatchObject({ acting: 'pickle', record: true, reason: 'failback' })
    // claude가 끊겨 다음 순위 muse가 맡는 timeout 승격은 쿨다운과 상관없이 즉시
    const d2 = duty({ pickle: 20, claude: 20, muse: 1 })
    const timeout = nextTransition({ prev: 'claude', candidate: 'muse', last: { from: 'pickle', to: 'claude', at: isoAgo(1), reason: 'timeout' }, duty: d2, now: NOW })
    expect(timeout).toEqual({ from: 'claude', acting: 'muse', reason: 'timeout', record: true })
  })

  it('CEO의 수동 고정과 즉시 해제(force)는 쿨다운을 건너뛴다', () => {
    const pinned = nextTransition({ prev: 'pickle', candidate: 'muse', last: { from: 'claude', to: 'pickle', at: isoAgo(1), reason: 'failback' }, duty: duty({ pickle: 0, muse: 1 }, { manual: 'muse' }), now: NOW })
    expect(pinned).toMatchObject({ acting: 'muse', record: true, reason: 'manual_override' })
    const forced = nextTransition({ prev: 'claude', candidate: 'pickle', last: lastFailback(1), duty: duty({ pickle: 0, claude: 1 }), now: NOW, force: true })
    expect(forced).toMatchObject({ acting: 'pickle', record: true })
  })

  it('총괄이 그대로면 기록하지 않고, 60초 안의 같은 전환은 하나로 합친다', () => {
    expect(nextTransition({ prev: 'pickle', candidate: 'pickle', last: null, duty: duty({ pickle: 0 }), now: NOW })).toEqual({ from: 'pickle', acting: 'pickle', record: false })
    const list: Transition[] = [
      { from: 'pickle', to: 'claude', at: isoAgo(0.5), reason: 'timeout' },
      { from: 'pickle', to: 'claude', at: isoAgo(0.7), reason: 'timeout' },
      { from: 'claude', to: 'pickle', at: isoAgo(2), reason: 'failback' },
      { from: 'pickle', to: 'claude', at: isoAgo(5), reason: 'timeout' },
    ]
    const out = coalesceTransitions(list)
    expect(out).toHaveLength(3)
    expect(out.map((t) => `${t.from}>${t.to}`)).toEqual(['pickle>claude', 'claude>pickle', 'pickle>claude'])
  })

  it('테스트 전환은 source:test로 표시해 기본 표시에서 거를 수 있고, 맥락 한 줄을 만든다', () => {
    const t: Transition = { from: 'pickle', to: 'muse', at: isoAgo(0), reason: 'manual_override', source: 'test', detail: transitionDetail('manual_override', 'pickle', 'muse', 2) }
    expect(t.source).toBe('test')
    expect(t.detail).toContain('CEO 수동 고정')
    expect(t.detail).toContain('인계 업무 2건')
    expect(transitionDetail('timeout', 'pickle', 'muse', 0)).toContain('피클 신호 15분 경과')
    expect(transitionDetail('failback', 'muse', 'pickle', 1)).toContain('피클 신호 복귀')
    // v2.26.0 이전에 남은 행(detail·source가 null)도 화면이 읽을 수 있어야 한다.
    expect(isTransition({ from: 'pickle', to: 'claude', at: isoAgo(1), reason: 'timeout', source: 'real', detail: null })).toBe(true)
    expect(isTransition({ from: 'pickle', to: 'claude', at: isoAgo(1), reason: 'timeout', source: null, detail: undefined })).toBe(true)
  })
})

describe('판단 기록 분리와 요약', () => {
  const entry = (tier: AutonomyLogEntry['tier'], source: AutonomyLogEntry['source'], i: number): AutonomyLogEntry => ({
    id: `l${i}`,
    at: isoAgo(10 - i),
    actor: 'auto',
    commandPreview: `지시 ${i}`,
    tier,
    why: '돈·결제(결제) 규칙',
    decision: tier === 'red' ? '무조건 보류' : tier === 'yellow' ? '준비 후 1탭 대기' : '자동 실행',
    actionTaken: '보류로 표시 · 자동 실행 없음',
    result: '대표 승인 대기',
    remainingRisk: '자동 처리 금지',
    provider: 'rule',
    source,
  })
  const logs = [entry('green', 'auto', 0), entry('yellow', 'manual', 1), entry('red', 'auto', 2), entry('red', 'test', 3), entry('green', 'test', 4)]

  it('기본 목록은 테스트 기록을 숨기고 최신순 10건까지 준다', () => {
    const real = recentAutonomyDecisions(logs)
    expect(real.map((l) => l.id)).toEqual(['l2', 'l1', 'l0'])
    expect(recentAutonomyDecisions(logs, { includeTest: true }).map((l) => l.id)).toEqual(['l4', 'l3', 'l2', 'l1', 'l0'])
    expect(recentAutonomyDecisions(logs, { limit: 2 }).map((l) => l.id)).toEqual(['l2', 'l1'])
  })

  it('요약은 실제 기록만 세고 테스트 수는 따로 센다', () => {
    expect(summarizeAutonomy(logs)).toEqual({ total: 3, green: 1, yellow: 1, red: 1, testCount: 2, lastAt: logs[2].at })
  })

  it('기록 형식과 화면용 스냅샷을 검사한다', () => {
    expect(isAutonomyLogEntry(logs[0])).toBe(true)
    expect(isAutonomyLogEntry({ ...logs[0], tier: 'blue' })).toBe(false)
    const snap = { policy: autonomyPolicyView(), recentDecisions: [logs[0]], summary: summarizeAutonomy([logs[0]]) }
    expect(readLiveAutonomy(snap)?.recentDecisions).toHaveLength(1)
    expect(readLiveAutonomy({ policy: { tiers: [] }, recentDecisions: [], summary: {} })).toBeNull()
    expect(readLiveAutonomy(null)).toBeNull()
  })
})
