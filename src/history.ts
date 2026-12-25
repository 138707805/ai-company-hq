import { DIVISIONS, STATUSES, TAGS, type DivisionId, type Status, type Tag, type UnitId } from './data'

export const TAB_IDS = ['overview', 'projects', 'contests', 'video', 'security', 'charter'] as const
export type TabId = (typeof TAB_IDS)[number]

/** 프로젝트 화면의 필터. 해시의 쿼리(`#/projects?status=active&division=dev`)와 같은 값이다. */
export interface Filter {
  status?: Status | null
  division?: DivisionId | null
  tag?: Tag | null
}
export interface Route extends Filter {
  tab: TabId
}
/** 히스토리 엔트리 하나. layer는 그 엔트리에서 열려 있는 편집기·모달의 수다. */
export interface Entry extends Route {
  layer: number
}
export type Step = { go: number } | { push: Entry } | { replace: Entry }

const FILTERS = { status: STATUSES, division: DIVISIONS.map((d) => d.id), tag: TAGS } as const
const FILTER_KEYS = Object.keys(FILTERS) as (keyof Filter)[]

export function hashOf(tab: TabId, filter: Filter = {}) {
  const query = new URLSearchParams(FILTER_KEYS.flatMap((key) => (filter[key] ? [[key, filter[key]]] : []))).toString()
  return `#/${tab}${query && `?${query}`}`
}
export const sameRoute = (a: Route, b: Route) => hashOf(a.tab, a) === hashOf(b.tab, b)

/** 아는 필터가 하나도 없는 쿼리는 모르는 해시로 본다. */
export function parseHash(hash: string): TabId | null {
  const [path, query] = hash.split('?')
  const params = new URLSearchParams(query)
  if (query !== undefined && !FILTER_KEYS.some((key) => params.has(key))) return null
  return TAB_IDS.find((id) => hashOf(id) === path) ?? null
}

/** 필터는 프로젝트 화면에만 있고, 잘못된 값은 버린다. */
function parseFilter(hash: string): Filter {
  if (parseHash(hash) !== 'projects') return {}
  const params = new URLSearchParams(hash.split('?')[1])
  return Object.fromEntries(FILTER_KEYS.flatMap((key) => (FILTERS[key].some((v) => v === params.get(key)) ? [[key, params.get(key)]] : [])))
}

/** 보안센터가 본부였던 1.1의 주소(`#/projects?division=security`)는 보안센터 탭으로 잇는다. */
const isOldSecurity = (hash: string) => parseHash(hash) === 'projects' && new URLSearchParams(hash.split('?')[1]).get('division') === 'security'

export const readEntry = (hash: string, state: { layer?: number } | null): Entry =>
  isOldSecurity(hash) ? { tab: 'security', layer: state?.layer ?? 0 } : { tab: parseHash(hash) ?? 'overview', layer: state?.layer ?? 0, ...parseFilter(hash) }

const OWN_TAB: Partial<Record<UnitId, TabId>> = { contest: 'contests', media: 'video', security: 'security' }
/** 본부의 일을 볼 수 있는 화면. 공모전, 영상, 보안센터는 자기 탭이 있다. */
export const divisionRoute = (id: UnitId): Route => (OWN_TAB[id] ? { tab: OWN_TAB[id] } : { tab: 'projects', division: id as DivisionId })

/** 지금 엔트리를 화면 상태에 맞추는 다음 한 단계. 이미 맞으면 null. */
export function nextStep(now: Entry, want: Entry): Step | null {
  if (now.tab !== want.tab) {
    const entry = { ...want, layer: 0 }
    if (now.layer > 1) return { go: 1 - now.layer }
    return now.layer ? { replace: entry } : { push: entry } // 편집기 엔트리는 새 탭으로 바꿔 써서 남기지 않는다.
  }
  // 필터만 다르면 맨 아래 엔트리를 바꿔 쓴다. 편집기 엔트리는 그 위에 다시 쌓는다.
  if (!sameRoute(now, want)) return now.layer ? { go: -now.layer } : { replace: { ...want, layer: 0 } }
  if (now.layer > want.layer) return { go: want.layer - now.layer }
  if (now.layer < want.layer) return { push: { ...want, layer: now.layer + 1 } }
  return null
}
