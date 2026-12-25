import { describe, expect, it } from 'vitest'
import { TAB_IDS, hashOf, nextStep, parseHash, readEntry, type Entry } from './history'

describe('해시', () => {
  it('모든 탭의 해시를 다시 탭으로 읽는다', () => {
    for (const id of TAB_IDS) expect(parseHash(hashOf(id))).toBe(id)
  })

  it.each(['', '#', '#/', '#/foo', '#overview', '#/Projects', '#/projects/', '#/projects?x=1', '#/toString'])('“%s”은 모르는 해시이고 개요로 연다', (hash) => {
    expect(parseHash(hash)).toBeNull()
    expect(readEntry(hash, null)).toEqual({ tab: 'overview', layer: 0 })
  })

  it('엔트리 상태에서 열린 편집기 수를 읽는다', () => {
    expect(readEntry('#/contests', { layer: 2 })).toEqual({ tab: 'contests', layer: 2 })
    expect(readEntry('#/contests', {})).toEqual({ tab: 'contests', layer: 0 })
  })
})

describe('다음 히스토리 동작', () => {
  const at = (tab: Entry['tab'], layer = 0): Entry => ({ tab, layer })

  it.each<[string, Entry, Entry, ReturnType<typeof nextStep>]>([
    ['같은 화면이면 아무것도 하지 않는다', at('overview'), at('overview'), null],
    ['다른 탭은 엔트리를 하나 더한다', at('overview'), at('video'), { push: at('video') }],
    ['편집기를 열면 같은 탭에 하나 더한다', at('contests'), at('contests', 1), { push: at('contests', 1) }],
    ['겹쳐 열 때는 한 단계씩 더한다', at('projects', 1), at('projects', 3), { push: at('projects', 2) }],
    ['닫은 만큼 뒤로 간다', at('projects', 3), at('projects', 1), { go: -2 }],
    ['편집기에서 탭을 옮기면 그 엔트리를 바꿔 쓴다', at('contests', 1), at('video'), { replace: at('video') }],
    ['여럿이 열렸으면 마지막 하나까지 되돌린 뒤 바꿔 쓴다', at('projects', 3), at('video'), { go: -2 }],
  ])('%s', (_, now, want, step) => {
    expect(nextStep(now, want)).toEqual(step)
  })
})
