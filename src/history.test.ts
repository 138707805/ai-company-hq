import { describe, expect, it } from 'vitest'
import { UNITS } from './data'
import { TAB_IDS, divisionRoute, hashOf, nextStep, parseHash, readEntry, type Entry, type Root, type Route } from './history'

describe('해시', () => {
  it('모든 탭의 해시를 다시 탭으로 읽는다', () => {
    for (const id of TAB_IDS) expect(parseHash(hashOf(id))).toBe(id)
  })

  it.each(['', '#', '#/', '#/foo', '#overview', '#/Projects', '#/projects/', '#/projects?x=1', '#/toString'])('“%s”은 모르는 해시이고 개요로 연다', (hash) => {
    expect(parseHash(hash)).toBeNull()
    expect(readEntry(hash, null)).toEqual({ tab: 'overview', layer: 0, base: [] })
  })

  it('엔트리 상태에서 열린 편집기 수와 아래에 깔린 루트를 읽는다', () => {
    expect(readEntry('#/contests', { layer: 2, base: ['overview', 'org'] })).toEqual({ tab: 'contests', layer: 2, base: ['overview', 'org'] })
    expect(readEntry('#/contests', { layer: 1 })).toEqual({ tab: 'contests', layer: 1, base: [] }) // 2.1.0이 남긴 엔트리
    expect(readEntry('#/contests', {})).toEqual({ tab: 'contests', layer: 0, base: [] })
  })

  it.each<[string, object, string]>([
    ['#/projects?status=active', { status: 'active' }, '#/projects?status=active'],
    ['#/projects?division=career', { division: 'career' }, '#/projects?division=career'],
    ['#/projects?division=dev&status=done', { status: 'done', division: 'dev' }, '#/projects?status=done&division=dev'],
    ['#/projects?tag=%EC%98%81%EC%83%81', { tag: '영상' }, '#/projects?tag=%EC%98%81%EC%83%81'],
    ['#/projects?status=xxx', {}, '#/projects'],
    ['#/projects?division=zzz&status=review', { status: 'review' }, '#/projects?status=review'],
    ['#/projects?status=toString&tag=', {}, '#/projects'],
    ['#/projects?status=review&x=1', { status: 'review' }, '#/projects?status=review'],
  ])('“%s”에서 아는 필터만 읽고 주소를 정리한다', (hash, filter, clean) => {
    const entry = readEntry(hash, null)
    expect(entry).toEqual({ tab: 'projects', layer: 0, base: [], ...filter })
    expect(hashOf(entry.tab, entry)).toBe(clean)
  })

  it('필터가 없는 화면의 쿼리는 버린다', () => {
    expect(readEntry('#/contests?status=active', null)).toEqual({ tab: 'contests', layer: 0, base: [] })
  })

  it.each([
    ['#/video', 'media'],
    ['#/projects?division=security', 'security'],
    ['#/projects?status=done&division=security', 'security'],
    ['#/projects?division=legal', 'legal'],
    ['#/projects?division=intel', 'intel'],
    ['#/projects?division=schedule', 'schedule'],
    ['#/projects?tag=%ED%95%99%EC%8A%B5&division=cost', 'costs'],
  ])('예전 주소 “%s”는 %s 화면으로 연다', (hash, tab) => {
    expect(readEntry(hash, { layer: 1, base: ['org'] })).toEqual({ tab, layer: 1, base: ['org'] })
  })

  it('본부마다 일을 볼 수 있는 화면으로 잇는다', () => {
    expect(UNITS.map((u) => divisionRoute(u.id)).map((r) => hashOf(r.tab, r))).toEqual([
      '#/projects?division=dev', '#/contests', '#/media', '#/career', '#/intel', '#/schedule', '#/costs', '#/benefits', '#/security', '#/qa', '#/legal',
    ])
  })
})

describe('다음 히스토리 동작', () => {
  const at = (tab: Entry['tab'], base: Root[] = [], layer = 0): Entry => ({ tab, layer, base })
  const to = (tab: Entry['tab'], layer = 0) => ({ tab, layer })

  it.each<[string, Entry, Omit<Entry, 'base'>, ReturnType<typeof nextStep>]>([
    ['같은 화면이면 아무것도 하지 않는다', at('overview'), to('overview'), null],
    ['본부에서 같은 본부를 다시 눌러도 아무것도 하지 않는다', at('media', ['overview']), to('media'), null],

    ['개요에서 본부로 들어가면 하나 더한다', at('overview'), to('media'), { push: at('media', ['overview']) }],
    ['조직도에서 본부로 들어가도 하나 더한다', at('org', ['overview']), to('media'), { push: at('media', ['overview', 'org']) }],
    ['개요에서 조직도로 가도 하나 더한다', at('overview'), to('org'), { push: at('org', ['overview']) }],
    ['필터를 가진 화면으로 가도 하나만 더한다', at('overview'), { ...to('projects'), status: 'active' }, { push: { ...at('projects', ['overview']), status: 'active' } }],

    ['본부에서 본부로 가면 바꿔 쓴다', at('contests', ['overview']), to('security'), { replace: at('security', ['overview']) }],
    ['조직도로 들어온 본부도 본부끼리는 바꿔 쓴다', at('contests', ['overview', 'org']), to('costs'), { replace: at('costs', ['overview', 'org']) }],
    ['바로 접속한 본부에서도 바꿔 쓴다', at('contests'), to('costs'), { replace: at('costs') }],

    ['본부에서 바로 아래 개요로 되돌아간다', at('costs', ['overview']), to('overview'), { go: -1 }],
    ['본부에서 바로 아래 조직도로 되돌아간다', at('costs', ['overview', 'org']), to('org'), { go: -1 }],
    ['조직도 아래에 있는 개요로도 되돌아간다', at('costs', ['overview', 'org']), to('overview'), { go: -2 }],
    ['조직도에서 개요로 되돌아간다', at('org', ['overview']), to('overview'), { go: -1 }],
    ['개요로 들어온 본부에서 조직도로 가면 바꿔 쓴다', at('costs', ['overview']), to('org'), { replace: at('org', ['overview']) }],
    ['바로 접속한 본부에서 루트로 가면 바꿔 쓴다', at('costs'), to('overview'), { replace: at('overview') }],
    ['바로 접속한 조직도에서 개요로 가면 바꿔 쓴다', at('org'), to('overview'), { replace: at('overview') }],

    ['편집기를 열면 같은 화면에 하나 더한다', at('contests', ['overview']), to('contests', 1), { push: at('contests', ['overview'], 1) }],
    ['겹쳐 열 때는 한 단계씩 더한다', at('projects', [], 1), to('projects', 3), { push: at('projects', [], 2) }],
    ['닫은 만큼 뒤로 간다', at('projects', ['overview'], 3), to('projects', 1), { go: -2 }],
    ['본부의 편집기에서 다른 본부로 가면 편집기부터 되돌린다', at('contests', ['overview'], 2), to('media'), { go: -2 }],
    ['본부의 편집기에서 개요로 가면 한 번에 되돌아간다', at('contests', ['overview'], 1), to('overview'), { go: -2 }],
    ['개요의 명령창에서 본부로 가면 그 엔트리를 바꿔 쓴다', at('overview', [], 1), to('media'), { replace: at('media', ['overview']) }],
    ['개요에 둘이 열렸으면 마지막 하나까지 되돌린다', at('overview', [], 2), to('media'), { go: -1 }],

    ['같은 화면에서 필터만 바뀌면 바꿔 쓴다', at('projects', ['org']), { ...to('projects'), status: 'done' }, { replace: { ...at('projects', ['org']), status: 'done' } }],
    ['필터를 풀 때도 바꿔 쓴다', { ...at('projects'), division: 'dev' }, to('projects'), { replace: at('projects') }],
    ['편집기가 열린 채 필터가 바뀌면 맨 아래 엔트리부터 고친다', at('projects', [], 2), { ...to('projects', 2), status: 'done' }, { go: -2 }],
  ])('%s', (_, now, want, step) => {
    expect(nextStep(now, want)).toEqual(step)
  })

  /** 브라우저 히스토리를 흉내 내어 화면에 맞을 때까지 움직인다. */
  function browser(first: Route) {
    const stack: Entry[] = [{ ...first, layer: 0, base: [] }]
    let i = 0
    return {
      stack: () => stack.slice(0, i + 1).map((e) => hashOf(e.tab, e).slice(2)),
      show(want: Route, layer = 0) {
        for (let n = 0; n < 10; n++) {
          const step = nextStep(stack[i], { ...want, layer })
          if (!step) return
          if ('go' in step) i += step.go
          else if ('push' in step) stack.splice(++i, Infinity, step.push)
          else stack[i] = step.replace
          expect(i).toBeGreaterThanOrEqual(0)
        }
        throw new Error('멈추지 않는다')
      },
    }
  }

  it('개요 → 개발본부 → 공모전 → 보안센터 → 비용본부는 개요 위에 엔트리 하나로 남는다', () => {
    const { show, stack } = browser({ tab: 'overview' })
    for (const id of ['dev', 'contest', 'security', 'cost'] as const) show(divisionRoute(id))
    expect(stack()).toEqual(['overview', 'costs'])
    show({ tab: 'overview' })
    expect(stack()).toEqual(['overview'])
  })

  it.each(TAB_IDS)('%s로 열고 어떤 순서로 옮겨도 개요는 맨 아래이고, 본부는 맨 위에 하나뿐이다', (first) => {
    for (const a of TAB_IDS)
      for (const b of TAB_IDS)
        for (const c of TAB_IDS) {
          const { show, stack } = browser({ tab: first })
          for (const [tab, layer] of [[a, 0], [a, 2], [b, 0], [b, 1], [c, 0]] as const) show({ tab }, layer)
          const path = stack()
          expect(path.at(-1)).toBe(c)
          if (path.includes('overview')) expect(path.lastIndexOf('overview')).toBe(0)
          expect(path.slice(0, -1).filter((tab) => tab !== 'overview' && tab !== 'org')).toEqual([])
          expect(new Set(path).size).toBe(path.length)
        }
  })
})
