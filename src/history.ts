export const TAB_IDS = ['overview', 'projects', 'contests', 'video', 'charter'] as const
export type TabId = (typeof TAB_IDS)[number]

/** 히스토리 엔트리 하나. layer는 그 엔트리에서 열려 있는 편집기·모달의 수다. */
export interface Entry {
  tab: TabId
  layer: number
}
export type Step = { go: number } | { push: Entry } | { replace: Entry }

export const hashOf = (tab: TabId) => `#/${tab}`
export const parseHash = (hash: string) => TAB_IDS.find((id) => hashOf(id) === hash) ?? null
export const readEntry = (hash: string, state: { layer?: number } | null): Entry => ({ tab: parseHash(hash) ?? 'overview', layer: state?.layer ?? 0 })

/** 지금 엔트리를 화면 상태에 맞추는 다음 한 단계. 이미 맞으면 null. */
export function nextStep(now: Entry, want: Entry): Step | null {
  if (now.tab !== want.tab) {
    const entry = { tab: want.tab, layer: 0 }
    if (now.layer > 1) return { go: 1 - now.layer }
    return now.layer ? { replace: entry } : { push: entry } // 편집기 엔트리는 새 탭으로 바꿔 써서 남기지 않는다.
  }
  if (now.layer > want.layer) return { go: want.layer - now.layer }
  if (now.layer < want.layer) return { push: { tab: now.tab, layer: now.layer + 1 } }
  return null
}
