import { describe, expect, it } from 'vitest'
import { HEARTBEAT_TTL_MS, actingOf, isTransition, nextRankOf, queueMode, reasonOf, signalLeft, type Duty } from './acting'
import { AIS, BRIDGE, CEO_ONLY, MUSE_LIMIT, ORDER, RANKS, RANKED, SEALED, SEALED_LABEL, guide, isHandoff, opinionOf, type AiId, type LeadId } from './agents'

const now = Date.parse('2026-12-25T07:42:00+09:00')
/** 몇 분 전에 다녀갔는지로 신호를 적는다. 빼면 연결하지 않은 AI, null이면 코드만 만든 AI다. */
const duty = (ago: Partial<Record<LeadId, number | null>>, more: Partial<Duty> = {}): Duty => ({
  agents: (Object.entries(ago) as [LeadId, number | null][]).map(([id, min]) => ({ id, seen: min === null ? null : new Date(now - min * 60_000).toISOString() })),
  now,
  ...more,
})

describe('권한대행 서열', () => {
  it('4각 교대근무 서열은 피클 → 클로드 듀엣 → 뮤즈 → GPT 닷츠 1·2·3·4순위다', () => {
    expect(AIS.map((a) => [a.rank, a.title])).toEqual([[1, '피클 총괄 비서실'], [2, '클로드 듀엣 (Claude Duet)'], [3, '뮤즈 (Muse)']])
    expect(RANKS.map((a) => [a.rank, a.title])).toEqual([[1, '피클 총괄 비서실'], [2, '클로드 듀엣 (Claude Duet)'], [3, '뮤즈 (Muse)'], [4, 'GPT 닷츠 (ChatGPT Dots)']])
    expect(RANKS[3].sealed).toBe('ceo')
    expect(RANKED).toBe('1순위 피클 → 2순위 클로드 듀엣 → 3순위 뮤즈 → 4순위 GPT 닷츠')
    expect(ORDER).toBe('피클 → 클로드 듀엣 → 뮤즈 → GPT 닷츠')
  })

  it('브릿지의 일은 셋이 같고, 뮤즈는 결제·제출·승인·삭제를 승인을 받아도 맡지 않는다', () => {
    expect(BRIDGE).toHaveLength(7)
    expect(SEALED).toEqual(['금융·결제', '외부 최종 제출', '소속기관 승인', '삭제'])
    expect(AIS.map((a) => SEALED_LABEL[a.sealed])).toEqual(['CEO 승인 필수', 'CEO 승인 필수', '불가'])
    for (const name of SEALED) expect(MUSE_LIMIT).toContain(name)
    expect(MUSE_LIMIT).toMatch(/권한 없음 — 조사·정리·초안·인수인계·보고 보조 한정$/)
  })

  it('AI에 주는 안내문에 하트비트와 메모, 서열, 뮤즈의 제한이 있다', () => {
    const text = guide('https://hq.example')
    for (const part of ['POST https://hq.example/api/agent/heartbeat', 'POST https://hq.example/api/agent/note', 'handoff_note', `${HEARTBEAT_TTL_MS / 60_000}분 넘게`, RANKED, MUSE_LIMIT, CEO_ONLY]) expect(text).toContain(part)
  })
})

describe('지금 총괄', () => {
  it.each<[string, Parameters<typeof duty>[0], LeadId]>([
    ['셋 다 신호가 있으면 피클', { pickle: 1, claude: 1, muse: 1 }, 'pickle'],
    ['피클이 끊기면 듀엣', { pickle: 16, claude: 3, muse: 1 }, 'claude'],
    ['피클과 듀엣이 끊기면 뮤즈', { pickle: 40, claude: 16, muse: 1 }, 'muse'],
    ['듀엣이 돌아오면 뮤즈에서 듀엣', { pickle: 40, claude: 0, muse: 1 }, 'claude'],
    ['피클이 한 번 부르면 듀엣에서 피클', { pickle: 0, claude: 1, muse: 1 }, 'pickle'],
    ['코드만 만든 AI는 세지 않는다', { pickle: null, muse: 1 }, 'muse'],
    ['피클·듀엣·뮤즈가 끊기면 4순위 GPT 닷츠가 맡는다', { pickle: 40, claude: 16, muse: 16, dots: 1 }, 'dots'],
    ['닷츠도 끊기면 운영 모드로 돌아간다', { pickle: 40, claude: 16, muse: 16, dots: 20 }, 'pickle'],
    ['피클이 돌아오면 닷츠에서 피클로 자동 복귀한다', { pickle: 0, claude: 16, muse: 16, dots: 1 }, 'pickle'],
  ])('%s', (_, ago, want) => expect(actingOf(duty(ago))).toBe(want))

  it('14분은 살아 있고 16분은 끊긴 것이며, 기준은 바꿀 수 있다', () => {
    expect(actingOf(duty({ pickle: 14, claude: 1 }))).toBe('pickle')
    expect(actingOf(duty({ pickle: 15, claude: 1 }))).toBe('pickle')
    expect(actingOf(duty({ pickle: 16, claude: 1 }))).toBe('claude')
    expect(actingOf(duty({ pickle: 16, claude: 1 }, { ttl: 20 * 60_000 }))).toBe('pickle')
    expect(signalLeft(new Date(now - 14 * 60_000).toISOString(), now)).toBe(60_000)
    expect(signalLeft(null, now)).toBeNull()
  })

  it('아무도 신호가 없으면 운영 모드를 따른다', () => {
    expect(actingOf(duty({}))).toBe('pickle')
    expect(actingOf(duty({ pickle: 99, claude: 99 }, { mode: 'duet' }))).toBe('claude')
    expect(actingOf(duty({ muse: null }, { mode: 'muse' }))).toBe('muse')
  })

  it('CEO가 고정하면 신호와 상관없이 그 AI이고, 풀면 바로 자동으로 돌아온다', () => {
    const ago = { pickle: 1, muse: 60 }
    expect(actingOf(duty(ago, { manual: 'muse' }))).toBe('muse')
    expect(actingOf(duty(ago, { manual: null }))).toBe('pickle')
  })

  it('아무도 신호가 없어도 지금 맡은 AI(prev)의 다음 순위로 한 칸씩 내려가고, 1순위로 되돌아가지 않는다(v2.26.5)', () => {
    expect(nextRankOf('pickle')).toBe('claude')
    expect(nextRankOf('claude')).toBe('muse')
    expect(nextRankOf('muse')).toBe('dots')
    expect(nextRankOf('dots')).toBeUndefined()
    const down = (ago: Parameters<typeof duty>[0], prev: LeadId) => actingOf(duty(ago, { prev }))
    // 피클이 끊기고 아무도 살아 있지 않다 → 듀엣
    expect(down({ pickle: 16, claude: 20, muse: 20, dots: 20 }, 'pickle')).toBe('claude')
    // 피클·듀엣이 끊겼다 → 뮤즈 (신호가 없는 피클로 돌아가지 않는다)
    expect(down({ pickle: 40, claude: 16, muse: 20, dots: 20 }, 'claude')).toBe('muse')
    // 피클·듀엣·뮤즈가 끊겼다 → 닷츠
    expect(down({ pickle: 40, claude: 30, muse: 16, dots: 20 }, 'muse')).toBe('dots')
    // 닷츠까지 끊겼으면 마지막 순위인 닷츠가 그대로 머문다.
    expect(down({ pickle: 40, claude: 30, muse: 20, dots: 16 }, 'dots')).toBe('dots')
    // 한 번도 연결한 적이 없는 AI만 남았을 때도 다음 순위로 내려간다(듀엣이 막 연결을 끊은 상황).
    expect(down({ pickle: 40, claude: 16 }, 'claude')).toBe('muse')
    // 운영 모드의 AI를 한 번도 연결한 적이 없으면(초기 상태) 운영 모드를 따른다.
    expect(down({}, 'pickle')).toBe('pickle')
    expect(actingOf(duty({ pickle: 1, claude: 16 }, { prev: 'claude' }))).toBe('pickle') // 살아 있는 상위 AI가 있으면 바로 복귀 후보
  })
})

describe('전환 사유', () => {
  it.each<[AiId, Parameters<typeof duty>[0], Partial<Duty>, string]>([
    ['pickle', { pickle: 16, claude: 1 }, {}, 'timeout'],
    ['claude', { claude: 16, muse: 1 }, {}, 'timeout'],
    ['muse', { claude: 0, muse: 1 }, {}, 'failback'],
    ['claude', { pickle: 0, claude: 1 }, {}, 'failback'],
    ['muse', { muse: 16 }, {}, 'timeout'], // 아무도 없어 운영 모드로 돌아간 것은 피클이 돌아온 것이 아니다.
    ['pickle', { pickle: 1 }, { manual: 'muse' }, 'manual_override'],
    ['muse', { pickle: 1 }, { manual: null }, 'failback'],
  ])('%s에서 바뀐 까닭 %#', (from, ago, more, want) => {
    const at = duty(ago, more)
    expect(reasonOf(from, actingOf(at), at)).toBe(want)
  })

  it('받은 기록의 형식을 검사한다', () => {
    const at = new Date(now).toISOString()
    expect(isTransition({ from: 'claude', to: 'pickle', at, reason: 'failback' })).toBe(true)
    for (const bad of [null, { from: 'gpt', to: 'pickle', at, reason: 'failback' }, { from: 'claude', to: 'pickle', at, reason: 'toString' }]) expect(isTransition(bad)).toBe(false)
  })
})

describe('AI를 정하지 않은 지시를 맡을 AI', () => {
  it.each<[string, Parameters<typeof duty>[0], Partial<Duty>, Duty['mode']]>([
    ['피클의 신호가 끊기면 다음 순위로 넘긴다', { pickle: 16, claude: 1 }, {}, 'duet'],
    ['피클을 연결한 적이 없으면 넘기지 않는다', { pickle: null, claude: 1 }, {}, undefined],
    ['고른 비상 모드의 AI가 살아 있으면 그 AI가 먼저다', { pickle: 1, muse: 1 }, { mode: 'muse' }, 'muse'],
    ['고른 비상 모드의 AI가 끊기면 살아 있는 상위 AI로 간다', { pickle: 1, muse: 16 }, { mode: 'muse' }, 'lead'],
    ['고정하면 고정한 AI다', { pickle: 1 }, { manual: 'muse' }, 'muse'],
    ['클로드 단독 모드는 듀엣으로 바꾸지 않는다', { claude: 1 }, { mode: 'claude' }, 'claude'],
    ['앞의 셋이 끊기고 닷츠만 살아 있으면 닷츠 비상 모드로 넘긴다', { pickle: 16, dots: 1 }, {}, 'dots'],
  ])('%s', (_, ago, more, want) => expect(queueMode(duty(ago, more))).toBe(want))
})

describe('GPT 검수의 첫 줄', () => {
  it.each<[string | undefined, string | null]>([
    ['통과 가능\n- 근거 충분', '통과 가능'],
    ['보완 필요\n- 통과 가능이라고 적힌 자료', '보완 필요'],
    ['**확인 필요.**\r\n- 링크', '확인 필요'],
    ['검수 의견입니다\n통과 가능', null], // 첫 줄만 인정한다.
    ['통과 가능하지 않음', null],
    ['', null],
    [undefined, null],
  ])('“%s” → %s', (text, want) => expect(opinionOf(text)).toBe(want))
})

it('인수인계 메모의 형식을 검사한다', () => {
  expect(isHandoff({ ai: 'muse', at: '2026-12-25T00:00:00.000Z', text: '남은 일' })).toBe(true)
  for (const bad of [{ ai: 'gemini', at: '2026-12-25T00:00:00.000Z', text: 'x' }, { ai: 'muse', at: '어제', text: 'x' }, { ai: 'muse', at: '2026-12-25T00:00:00.000Z' }]) expect(isHandoff(bad)).toBe(false)
})
