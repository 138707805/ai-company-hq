import { describe, expect, it } from 'vitest'
import { UNITS } from './data'
import { TAB_IDS, divisionRoute, hashOf, nextStep, parseHash, readEntry, type Entry } from './history'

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

  it.each<[string, object, string]>([
    ['#/projects?status=active', { status: 'active' }, '#/projects?status=active'],
    ['#/projects?division=schedule', { division: 'schedule' }, '#/projects?division=schedule'],
    ['#/projects?division=cost', { division: 'cost' }, '#/projects?division=cost'],
    ['#/projects?division=dev&status=done', { status: 'done', division: 'dev' }, '#/projects?status=done&division=dev'],
    ['#/projects?tag=%EC%98%81%EC%83%81', { tag: '영상' }, '#/projects?tag=%EC%98%81%EC%83%81'],
    ['#/projects?status=xxx', {}, '#/projects'],
    ['#/projects?division=zzz&status=review', { status: 'review' }, '#/projects?status=review'],
    ['#/projects?division=intel', { division: 'intel' }, '#/projects?division=intel'],
    ['#/projects?status=toString&tag=', {}, '#/projects'],
    ['#/projects?status=review&x=1', { status: 'review' }, '#/projects?status=review'],
  ])('“%s”에서 아는 필터만 읽고 주소를 정리한다', (hash, filter, clean) => {
    const entry = readEntry(hash, null)
    expect(entry).toEqual({ tab: 'projects', layer: 0, ...filter })
    expect(hashOf(entry.tab, entry)).toBe(clean)
  })

  it('필터가 없는 화면의 쿼리는 버린다', () => {
    expect(readEntry('#/contests?status=active', null)).toEqual({ tab: 'contests', layer: 0 })
  })

  it.each(['#/projects?division=security', '#/projects?status=done&division=security'])('1.1의 보안센터 주소 “%s”는 보안센터 탭으로 연다', (hash) => {
    expect(readEntry(hash, null)).toEqual({ tab: 'security', layer: 0 })
  })

  it('본부마다 일을 볼 수 있는 화면으로 잇는다', () => {
    expect(UNITS.map((u) => divisionRoute(u.id)).map((r) => hashOf(r.tab, r))).toEqual([
      '#/projects?division=dev', '#/contests', '#/video', '#/projects?division=career', '#/projects?division=intel', '#/projects?division=schedule', '#/projects?division=cost', '#/security',
    ])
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
    ['필터를 가진 탭으로 가도 하나만 더한다', at('overview'), { ...at('projects'), status: 'active' }, { push: { ...at('projects'), status: 'active' } }],
    ['같은 탭에서 필터만 바뀌면 바꿔 쓴다', at('projects'), { ...at('projects'), status: 'done' }, { replace: { ...at('projects'), status: 'done' } }],
    ['필터를 풀 때도 바꿔 쓴다', { ...at('projects'), division: 'dev' }, at('projects'), { replace: at('projects') }],
    ['편집기가 열린 채 필터가 바뀌면 맨 아래 엔트리부터 고친다', at('projects', 2), { ...at('projects', 2), status: 'done' }, { go: -2 }],
    ['여럿이 열렸으면 마지막 하나까지 되돌린 뒤 바꿔 쓴다', at('projects', 3), at('video'), { go: -2 }],
  ])('%s', (_, now, want, step) => {
    expect(nextStep(now, want)).toEqual(step)
  })
})
