// GitHub 전체 저장소 전수 현황(개발부·유지보수팀). 0원 GitHub REST API 결과를 화면과 서버가 같은 규칙으로 추린다.
// 비공개 저장소·민감정보는 담지 않는다. GitHub가 실패하거나 한도에 걸리면 숨기지 않고 그대로 적는다.
import { cleanText, isRecord } from './logic'

export const GITHUB_OWNER = '138707805'
/** 최근 push가 이 일수 안이면 활성, 180일 안이면 휴면, 그보다 오래되거나 archived면 보관. */
export const ACTIVE_DAYS = 30
export const DORMANT_DAYS = 180
export const REPO_CACHE_MINUTES = 10

export type RepoState = '활성' | '휴면' | '보관'

export interface RepoInfo {
  name: string
  url: string
  description: string
  language: string | null
  archived: boolean
  fork: boolean
  pushedAt: string | null
  openIssues: number
  openPrs: number
  stars: number
  state: RepoState
}

export interface OpenPr {
  repo: string
  number: number
  title: string
  url: string
}

export interface RepoBoard {
  ok: true
  at: string
  owner: string
  cached: boolean
  totals: { total: number; active: number; dormant: number; archived: number; openPrs: number }
  openPrs: OpenPr[]
  repos: RepoInfo[]
  /** 열린 PR 조회만 실패했을 때의 정직한 안내 */
  prNote?: string
}

export interface RepoFailure {
  ok: false
  error: 'rate_limited' | 'github_error' | 'network'
  message: string
  status?: number
  retryAt?: string
}

export function repoState(archived: boolean, pushedAt: string | null, now: number): RepoState {
  if (archived) return '보관'
  const t = pushedAt ? Date.parse(pushedAt) : NaN
  if (Number.isNaN(t)) return '보관'
  const days = (now - t) / 86_400_000
  return days <= ACTIVE_DAYS ? '활성' : days <= DORMANT_DAYS ? '휴면' : '보관'
}

const pushUrl = (v: unknown) => (typeof v === 'string' && v.startsWith('https://github.com/') ? v : '')

/** GitHub REST 응답(저장소 목록 + 열린 PR 검색)을 요약한다. 모양이 틀린 항목은 버린다. */
export function summarizeRepos(rawRepos: unknown, rawOpenPrs: unknown, now: number): Pick<RepoBoard, 'totals' | 'openPrs' | 'repos'> {
  const prItems = isRecord(rawOpenPrs) && Array.isArray(rawOpenPrs.items) ? rawOpenPrs.items : []
  const openPrs: OpenPr[] = prItems
    .filter(isRecord)
    .map((p) => {
      const url = pushUrl(p.html_url)
      const repo = typeof p.repository_url === 'string' ? p.repository_url.split('/').pop() ?? '' : ''
      return { repo: cleanText(repo, 100), number: typeof p.number === 'number' ? p.number : 0, title: cleanText(p.title, 200), url }
    })
    .filter((p) => p.repo && p.url && p.number > 0)
  const perRepo = new Map<string, number>()
  for (const p of openPrs) perRepo.set(p.repo, (perRepo.get(p.repo) ?? 0) + 1)
  const list = (Array.isArray(rawRepos) ? rawRepos : [])
    .filter(isRecord)
    .map((r): RepoInfo | null => {
      const name = cleanText(r.name, 100)
      const url = pushUrl(r.html_url) || (name ? `https://github.com/${GITHUB_OWNER}/${name}` : '')
      if (!name || !url) return null
      const archived = r.archived === true
      const fork = r.fork === true
      const pushedAt = typeof r.pushed_at === 'string' && !Number.isNaN(Date.parse(r.pushed_at)) ? r.pushed_at : null
      return {
        name,
        url,
        description: cleanText(r.description, 160),
        language: typeof r.language === 'string' ? cleanText(r.language, 40) : null,
        archived,
        fork,
        pushedAt,
        openIssues: typeof r.open_issues_count === 'number' ? r.open_issues_count : 0,
        openPrs: perRepo.get(name) ?? 0,
        stars: typeof r.stargazers_count === 'number' ? r.stargazers_count : 0,
        state: repoState(archived, pushedAt, now),
      }
    })
    .filter((r): r is RepoInfo => r !== null)
    // 최근 push가 최신인 저장소부터
    .sort((a, b) => (Date.parse(b.pushedAt ?? '') || 0) - (Date.parse(a.pushedAt ?? '') || 0))
  const count = (state: RepoState) => list.filter((r) => r.state === state).length
  return {
    totals: { total: list.length, active: count('활성'), dormant: count('휴면'), archived: count('보관'), openPrs: openPrs.length },
    openPrs,
    repos: list,
  }
}

/** 화면에 적을 최근 push 날짜(YYYY-MM-DD, KST) */
export const pushedDay = (iso: string | null) => (iso ? new Date(Date.parse(iso) + 9 * 3_600_000).toISOString().slice(0, 10) : '기록 없음')
