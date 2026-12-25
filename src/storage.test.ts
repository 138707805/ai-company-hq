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

describe('JSON 가져오기', () => {
  it('내보낸 파일을 가져오면 같은 상태가 된다', () => {
    expect(parseImport(exportJson(sample, Date.now()))).toEqual(sample)
  })

  it.each([
    ['깨진 JSON', '{', 'JSON 형식이 아닙니다'],
    ['다른 앱 파일', '{"app":"other","data":{}}', 'CEO HQ에서 내보낸 파일이 아닙니다'],
    ['배열', '[]', 'CEO HQ에서 내보낸 파일이 아닙니다'],
    ['다음 버전', exported({ schemaVersion: 2 }), '지원하지 않는 버전'],
    ['범위를 벗어난 진행률', exported({}, { projects: { ironfront: { progress: 101 } } }), 'projects'],
    ['없는 상태값', exported({}, { projects: { ironfront: { status: 'paused' } } }), 'projects'],
    ['없는 날짜', exported({}, { contests: { ...sample.contests, items: [{ ...sample.contests.items[0], deadline: '2027-02-31T10:00' }] } }), 'contests'],
    ['빠진 항목', exported({}, { checklist: undefined }), 'checklist'],
  ])('%s은 이유를 밝히고 거절한다', (_, text, message) => {
    expect(() => parseImport(text)).toThrow(message)
  })
})
