import { describe, expect, it, vi } from 'vitest'
import { DEFAULTS, PREFIX, clearState, exportJson, loadState, parseImport, saveKey, type State } from './storage'

const sample: State = {
  theme: 'dark',
  view: 'list',
  projects: { ironfront: { progress: 70, status: 'review' } },
  contests: { items: [{ id: 'user-1', name: '새 공모전', deadline: '2027-03-01T18:00', tags: ['0원'], memo: '' }], done: ['genrank'], removed: ['sangju'] },
  pipeline: { 'daesung-a': 6 },
  checklist: { date: '2027-01-01', done: ['night'] },
}
const exported = (change: object = {}, data: object = {}) => JSON.stringify({ ...JSON.parse(exportJson(sample, 0)), ...change, ...(Object.keys(data).length && { data: { ...sample, ...data } }) })

describe('localStorage', () => {
  it('저장한 상태를 그대로 복원하고 키에 버전 접두사를 쓴다', () => {
    for (const key of Object.keys(sample) as (keyof State)[]) expect(saveKey(key, sample[key])).toBe(true)
    expect(loadState()).toEqual({ state: sample, corrupted: [] })
    expect(Object.keys(localStorage).every((k) => k.startsWith('ai-company-hq:v1:'))).toBe(true)
  })

  it('저장된 것이 없으면 기본값을 쓴다', () => {
    expect(loadState()).toEqual({ state: DEFAULTS, corrupted: [] })
  })

  it('손상된 키만 기본값으로 되돌리고 나머지는 살린다', () => {
    saveKey('view', 'list')
    localStorage.setItem(`${PREFIX}projects`, '{깨진 JSON')
    localStorage.setItem(`${PREFIX}pipeline`, '{"daesung-a":99}')
    const { state, corrupted } = loadState()
    expect(corrupted).toEqual(['projects', 'pipeline'])
    expect(state).toEqual({ ...DEFAULTS, view: 'list' })
  })

  it('저장 공간이 막히면 예외 대신 false를 돌려준다', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError')
    })
    expect(saveKey('view', 'list')).toBe(false)
  })

  it('초기화는 이 앱의 키만 지운다', () => {
    localStorage.setItem('other-app', 'keep')
    saveKey('theme', 'dark')
    clearState()
    expect(Object.keys(localStorage)).toEqual(['other-app'])
  })
})

describe('업무 지시 기록', () => {
  const KEY = 'ceo-hq.commands.v1'
  const commands: State['commands'] = [{ id: '1', at: '2027-01-04T00:00:00.000Z', text: '제안서 초안', division: 'contest', done: false }]

  it('별도 키에 저장하고 복원하며, 초기화하면 함께 지운다', () => {
    saveKey('commands', commands)
    expect(Object.keys(localStorage)).toEqual([KEY])
    expect(loadState()).toEqual({ state: { ...DEFAULTS, commands }, corrupted: [] })
    clearState()
    expect(localStorage).toHaveLength(0)
  })

  it.each(['{', 'null', '{}', '[{"id":"1"}]', JSON.stringify([{ ...commands[0], at: '어제' }]), JSON.stringify([{ ...commands[0], division: 'zzz' }])])('손상된 값 %s은 비운 채로 연다', (raw) => {
    localStorage.setItem(KEY, raw)
    expect(loadState()).toEqual({ state: DEFAULTS, corrupted: ['commands'] })
  })

  it('JSON 파일로 옮기고, 기록이 없는 예전 파일도 받는다', () => {
    expect(parseImport(exportJson({ ...sample, commands }, 0)).commands).toEqual(commands)
    expect(parseImport(exportJson(sample, 0))).not.toHaveProperty('commands')
    expect(() => parseImport(exported({}, { commands: [{ id: 1 }] }))).toThrow('commands')
  })
})

describe('2.0에서 더한 항목', () => {
  const command = { id: '1', at: '2026-12-01T00:00:00.000Z', text: '헤더 점검', division: 'security', done: false } as const

  it('1.1의 저장 데이터는 손상 처리 없이 그대로 열린다', () => {
    localStorage.setItem('ceo-hq.commands.v1', JSON.stringify([command]))
    localStorage.setItem(`${PREFIX}contests`, JSON.stringify(sample.contests))
    const { state, corrupted } = loadState()
    expect(corrupted).toEqual([])
    expect(state.commands).toEqual([command])
    expect(state.contests).toEqual(sample.contests)
    expect(state.acting).toBeUndefined()
    expect(state.mode).toBeUndefined()
  })

  it('권한대행 모드와 지시의 도구·프로젝트, 공모전의 새 항목을 저장하고 파일로 옮긴다', () => {
    const next: State = {
      ...sample,
      acting: true,
      mode: 'duet',
      commands: [{ ...command, tool: '로컬 분석', projectId: 'ironfront' }],
      contests: { ...sample.contests, items: [{ ...sample.contests.items[0], host: '주최', score: 84.5, status: '작성', idea: '' }] },
    }
    for (const key of Object.keys(next) as (keyof State)[]) saveKey(key, next[key])
    expect(loadState()).toEqual({ state: next, corrupted: [] })
    expect(localStorage.getItem(`${PREFIX}acting`)).toBe('true')
    expect(parseImport(exportJson(next, 0))).toEqual(next)
    expect(parseImport(exportJson(sample, 0))).not.toHaveProperty('acting')
    expect(parseImport(exportJson(sample, 0))).not.toHaveProperty('mode')
  })

  it.each([
    ['acting', { acting: 'on' }],
    ['mode', { mode: 'assist' }],
    ['mode', { mode: null }],
    ['commands', { commands: [{ ...command, tool: 1 }] }],
    ['contests', { contests: { ...sample.contests, items: [{ ...sample.contests.items[0], score: '84' }] } }],
    ['contests', { contests: { ...sample.contests, items: [{ ...sample.contests.items[0], idea: 3 }] } }],
  ])('형식이 다른 %s는 거절한다', (key, data) => {
    expect(() => parseImport(exported({}, data))).toThrow(key)
  })
})

describe('2.1에서 더한 일정 완료 체크', () => {
  it('자기 키에 저장하고, 파일로 옮기며, 없던 예전 데이터와 파일도 그대로 받는다', () => {
    const next: State = { ...sample, schedule: ['team-meeting'] }
    for (const key of Object.keys(next) as (keyof State)[]) saveKey(key, next[key])
    expect(localStorage.getItem(`${PREFIX}schedule`)).toBe('["team-meeting"]')
    expect(loadState()).toEqual({ state: next, corrupted: [] })
    expect(parseImport(exportJson(next, 0))).toEqual(next)
    expect(parseImport(exportJson(sample, 0))).not.toHaveProperty('schedule')
  })

  it.each([['글자', 'team-meeting'], ['숫자 배열', [1]], ['객체', {}]])('형식이 다른 %s는 거절한다', (_, schedule) => {
    expect(() => parseImport(exported({}, { schedule }))).toThrow('schedule')
    localStorage.setItem(`${PREFIX}schedule`, JSON.stringify(schedule))
    expect(loadState()).toEqual({ state: DEFAULTS, corrupted: ['schedule'] })
  })
})

describe('JSON 가져오기', () => {
  it('내보낸 파일을 가져오면 같은 상태가 된다', () => {
    expect(parseImport(exportJson(sample, Date.now()))).toEqual(sample)
  })

  it.each([
    ['깨진 JSON', '{', 'JSON 형식이 아닙니다'],
    ['다른 앱 파일', '{"app":"other","data":{}}', '범용 비서실에서 내보낸 파일이 아닙니다'],
    ['배열', '[]', '범용 비서실에서 내보낸 파일이 아닙니다'],
    ['다음 버전', exported({ schemaVersion: 2 }), '지원하지 않는 버전'],
    ['범위를 벗어난 진행률', exported({}, { projects: { ironfront: { progress: 101 } } }), 'projects'],
    ['없는 상태값', exported({}, { projects: { ironfront: { status: 'paused' } } }), 'projects'],
    ['없는 날짜', exported({}, { contests: { ...sample.contests, items: [{ ...sample.contests.items[0], deadline: '2027-02-31T10:00' }] } }), 'contests'],
    ['빠진 항목', exported({}, { checklist: undefined }), 'checklist'],
  ])('%s은 이유를 밝히고 거절한다', (_, text, message) => {
    expect(() => parseImport(text)).toThrow(message)
  })
})
