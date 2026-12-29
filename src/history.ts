import { DIVISIONS, STATUSES, TAGS, type DivisionId, type Status, type Tag, type UnitId } from './data'

export const TAB_IDS = ['overview', 'chat', 'org', 'projects', 'contests', 'schedule', 'costs', 'intel', 'media', 'career', 'benefits', 'security', 'qa', 'legal', 'diagnosis', 'proposals', 'charter'] as const
export type TabId = (typeof TAB_IDS)[number]

/** 프로젝트 화면의 필터. 해시의 쿼리(`#/projects?status=active&division=dev`)와 같은 값이다. */
export interface Filter {
  status?: Status | null
  division?: DivisionId | null
  tag?: Tag | null
}
export interface Route extends Filter {
  tab: TabId
  /** v2.26.1 `#/wall`: 크롬(헤더·탭바·푸터)을 모두 숨긴 AMOLED 검정 조직도 배경화면 모드. 탭은 기본 채팅으로 둔다. */
  wall?: boolean
  /** v2.27.1 주소에 `?wall=0`이 붙어 있다. `#/wall`에서 연 새 창이라 벽 모드로 돌려보내지 않는다. */
  wallOff?: boolean
}
/** 배경화면 모드의 주소. 탭 17개(TAB_IDS)에는 넣지 않는다. */
export const WALL_HASH = '#/wall'
/** 뒤로가기가 돌아오는 화면. 첫 화면인 채팅이 맨 아래, 상황판(개요)이 그 위, 조직도가 그 위이고, 나머지 화면은 그 위에 하나만 놓인다. */
export type Root = Extract<TabId, 'chat' | 'overview' | 'org'>
const ROOTS: readonly Root[] = ['chat', 'overview', 'org']
const isRoot = (tab: TabId): tab is Root => (ROOTS as readonly TabId[]).includes(tab)
/** 히스토리 엔트리 하나. layer는 그 엔트리에서 열려 있는 편집기·모달의 수, base는 그 아래에 깔린 루트들이다. */
export interface Entry extends Route {
  layer: number
  base: Root[]
}
export type Step = { go: number } | { push: Entry } | { replace: Entry }

const FILTERS = { status: STATUSES, division: DIVISIONS.map((d) => d.id), tag: TAGS } as const
const FILTER_KEYS = Object.keys(FILTERS) as (keyof Filter)[]

export function hashOf(tab: TabId, filter: Filter & { wall?: boolean } = {}) {
  if (filter.wall) return WALL_HASH
  const query = new URLSearchParams(FILTER_KEYS.flatMap((key) => (filter[key] ? [[key, filter[key]]] : []))).toString()
  return `#/${tab}${query && `?${query}`}`
}
/** `#/wall`에서 새 창으로 여는 주소. 그 창이 벽 모드에 끌려가지 않게 해제 표시를 붙인다. */
export function outsideHash(to: Route) {
  const hash = hashOf(to.tab, to)
  return `${hash}${hash.includes('?') ? '&' : '?'}wall=0`
}
export const sameRoute = (a: Route, b: Route) => hashOf(a.tab, a) === hashOf(b.tab, b)

/** 다른 이름으로 여는 주소. `#/video`는 2.0의 미디어 화면이다. */
const ALIASES: Record<string, TabId> = { '#/video': 'media', '#/constitution': 'charter' }
/** 아는 필터가 하나도 없는 쿼리는 모르는 해시로 본다. */
export function parseHash(hash: string): TabId | null {
  const [path, query] = hash.split('?')
  const params = new URLSearchParams(query)
  if (query !== undefined && !FILTER_KEYS.some((key) => params.has(key))) return null
  return ALIASES[path] ?? TAB_IDS.find((id) => hashOf(id) === path) ?? null
}

/** 필터는 프로젝트 화면에만 있고, 잘못된 값은 버린다. */
function parseFilter(hash: string): Filter {
  if (parseHash(hash) !== 'projects') return {}
  const params = new URLSearchParams(hash.split('?')[1])
  return Object.fromEntries(FILTER_KEYS.flatMap((key) => (FILTERS[key].some((v) => v === params.get(key)) ? [[key, params.get(key)]] : [])))
}

const OWN_TAB: Partial<Record<UnitId, TabId>> = { contest: 'contests', media: 'media', career: 'career', intel: 'intel', schedule: 'schedule', cost: 'costs', benefits: 'benefits', security: 'security', qa: 'qa', legal: 'legal' }
/** 부의 일을 볼 수 있는 화면. 개발부만 프로젝트 보드를 쓰고 나머지는 자기 화면이 있다. */
export const divisionRoute = (id: UnitId): Route => (OWN_TAB[id] ? { tab: OWN_TAB[id] } : { tab: 'projects', division: id as DivisionId })

/** 맡은 프로젝트가 없는 곳의 예전 주소(`#/projects?division=intel`)는 빈 보드 대신 자기 화면으로 잇는다. */
const MOVED: (string | null)[] = ['security', 'qa', 'legal', 'intel', 'schedule', 'cost', 'benefits'] satisfies UnitId[]
function movedTab(hash: string) {
  const division = new URLSearchParams(hash.split('?')[1]).get('division')
  return parseHash(hash) === 'projects' && MOVED.includes(division) ? OWN_TAB[division as UnitId] : undefined
}

/** 벽 모드 표시(`?wall=1` 켜기 · `?wall=0` 끄기)를 화면을 정하는 나머지 주소에서 떼어 낸다. */
function takeWall(hash: string): { hash: string; mark?: string } {
  const [path, query] = hash.split('?')
  const params = new URLSearchParams(query)
  const mark = params.get('wall')
  if (mark !== '0' && mark !== '1') return { hash }
  params.delete('wall')
  return { hash: params.size ? `${path}?${params}` : path, mark }
}

export function readEntry(full: string, state: Partial<Pick<Entry, 'layer' | 'base'>> | null): Entry {
  const { layer = 0, base = [] } = state ?? {}
  const { hash, mark } = takeWall(full)
  if (hash === WALL_HASH) return { tab: 'chat', wall: true, layer, base }
  const at = { layer, base, ...(mark === '0' && { wallOff: true }) }
  const moved = movedTab(hash)
  return moved ? { tab: moved, ...at } : { tab: parseHash(hash) ?? 'chat', ...at, ...parseFilter(hash) }
}

/** 옮겨 갈 화면 아래에 남길 루트들. 채팅(첫 화면) → 상황판 → 조직도 순서로만 겹쳐 쌓인다. */
function baseFor(now: Entry, to: TabId): Root[] {
  const roots = isRoot(now.tab) ? [...now.base, now.tab] : now.base
  const upTo = ROOTS.indexOf(to as Root)
  return upTo < 0 ? roots : roots.filter((root) => ROOTS.indexOf(root) < upTo)
}

/** 지금 엔트리를 화면 상태에 맞추는 다음 한 단계. 이미 맞으면 null. */
export function nextStep(now: Entry, want: Omit<Entry, 'base'>): Step | null {
  if (now.tab !== want.tab) {
    const base = baseFor(now, want.tab)
    const extra = now.base.length + now.layer - base.length // 새 화면의 자리보다 위에 쌓인 엔트리 수
    if (extra > 0) return { go: -extra }
    const entry = { ...want, layer: 0, base }
    return extra ? { push: entry } : { replace: entry } // 루트에서 들어갈 때만 한 칸 늘고, 부끼리는 바꿔 쓴다.
  }
  const { base } = now
  // 필터만 다르면 맨 아래 엔트리를 바꿔 쓴다. 편집기 엔트리는 그 위에 다시 쌓는다.
  if (!sameRoute(now, want)) return now.layer ? { go: -now.layer } : { replace: { ...want, layer: 0, base } }
  if (now.layer > want.layer) return { go: want.layer - now.layer }
  if (now.layer < want.layer) return { push: { ...want, layer: now.layer + 1, base } }
  return null
}
