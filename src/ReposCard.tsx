import { useEffect, useEffectEvent, useRef, useState } from 'react'
import type { ViewProps } from './App'
import { UNAUTHORIZED, api, linkAfter, signedIn } from './kv'
import { isRecord } from './logic'
import { GITHUB_OWNER, pushedDay, type RepoBoard, type RepoFailure, type RepoInfo, type RepoState } from './repos'

const TONE: Record<RepoState, string> = { 활성: 'badge on', 휴면: 'badge', 보관: 'badge wait' }
const isBoard = (data: Record<string, unknown>): boolean => data.ok === true && Array.isArray(data.repos) && isRecord(data.totals)
const failureOf = (data: Record<string, unknown>): RepoFailure => ({
  ok: false,
  error: data.error === 'rate_limited' || data.error === 'github_error' || data.error === 'network' ? data.error : 'github_error',
  message: typeof data.message === 'string' ? data.message : 'GitHub 저장소 현황을 읽지 못했습니다.',
  ...(typeof data.retryAt === 'string' && { retryAt: data.retryAt }),
})

/** 마지막 성공 시각을 '방금' 또는 'N분 전'·'N일 전'으로 적는다. 시각을 읽을 수 없으면 null. */
export function repoAgo(iso: string | undefined, now = Date.now()): string | null {
  const t = iso ? Date.parse(iso) : NaN
  if (Number.isNaN(t)) return null
  const minutes = Math.max(0, Math.floor((now - t) / 60_000))
  if (minutes < 1) return '방금'
  if (minutes < 1440) return `${minutes}분 전`
  return `${Math.floor(minutes / 1440)}일 전`
}

/** GitHub 캐시 표시를 정직하게 1줄로 적는다. 새로 받은 응답도 갱신 시각을 숨기지 않는다. */
export function repoFreshness(board: Pick<RepoBoard, 'at' | 'updatedAt' | 'cached' | 'stale' | 'rateLimited' | 'staleReason' | 'retryAt'>, now = Date.now()): string {
  const ago = repoAgo(board.updatedAt ?? board.at, now)
  const when = ago ? `마지막 성공: ${ago}` : `마지막 성공: ${board.at.slice(0, 16).replace('T', ' ')} UTC`
  if (board.stale) {
    const why = board.rateLimited || board.staleReason === 'rate_limited' ? 'GitHub 한도로 캐시 표시 중' : board.staleReason === 'network' ? 'GitHub 연결 실패로 캐시 표시 중' : 'GitHub 응답 오류로 캐시 표시 중'
    return `${when} · ${why}${board.retryAt ? ` (한도 초기화 ${new Date(board.retryAt).toISOString().slice(11, 16)} UTC)` : ''}`
  }
  if (board.cached) return `캐시에서 표시 중 · ${when}`
  return `GitHub에서 새로 받음 · ${when}`
}

/** 개발부·유지보수팀의 GitHub 전체 저장소 현황 카드. 인증했을 때만 부르고, 실패·한도 초과는 숨기지 않는다. */
export default function ReposCard({ kv, setKv }: Pick<ViewProps, 'kv' | 'setKv'>) {
  const signed = signedIn(kv)
  const [board, setBoard] = useState<RepoBoard>()
  const [failure, setFailure] = useState<RepoFailure>()
  const [error, setError] = useState<string>()
  const [loading, setLoading] = useState(false)
  const [turn, setTurn] = useState(0)
  const recheck = useRef(false)

  async function load() {
    const force = recheck.current
    recheck.current = false
    setLoading(true)
    setError(undefined)
    const { data, error: failed } = await api(force ? 'repos?refresh=1' : 'repos', kv.token)
    setLoading(false)
    if (failed) {
      if (failed === UNAUTHORIZED) setKv(linkAfter(failed))
      setError(failed)
      return
    }
    if (data && isBoard(data)) {
      setBoard(data as unknown as RepoBoard)
      setFailure(undefined)
    } else if (data) {
      setFailure(failureOf(data))
      setBoard(undefined)
    }
  }
  const loadNow = useEffectEvent(load)
  useEffect(() => {
    if (signed) void loadNow()
  }, [signed, turn])

  if (!signed)
    return (
      <section className="card stack" aria-labelledby="repos-title">
        <h3 id="repos-title">GitHub 전체 저장소 (@{GITHUB_OWNER})</h3>
        <p className="note">로그인하면 공개 저장소 전체의 활성·휴면·보관, 최근 push, 열린 PR을 0원 GitHub REST API로 불러옵니다.</p>
      </section>
    )

  const repoRow = (r: RepoInfo) => (
    <li key={r.name}>
      <div>
        <b>{r.name}</b> <span className={TONE[r.state]}>{r.state}</span>{' '}
        {r.openPrs > 0 && <span className="badge wait">열린 PR {r.openPrs}</span>}
        <small>
          {r.language ?? '언어 미상'} · 최근 push {pushedDay(r.pushedAt)}
          {r.archived && ' · 보관(archived)'}
          {r.fork && ' · 포크'}
        </small>
      </div>
      <a className="live" href={r.url} target="_blank" rel="noopener noreferrer" aria-label={`${r.name} GitHub 열기(새 탭)`}>
        열기
      </a>
    </li>
  )

  return (
    <section className="card stack" aria-labelledby="repos-title">
      <h3 id="repos-title">GitHub 전체 저장소 (@{GITHUB_OWNER})</h3>
      <div className="form-actions">
        <button type="button" className="no-shrink" onClick={() => { recheck.current = true; setTurn(turn + 1) }} aria-busy={loading}>
          {loading ? '불러오는 중' : '새로고침'}
        </button>
        {board && (
          <span className="badge" role="status">
            전체 {board.totals.total} · 활성 {board.totals.active} · 휴면 {board.totals.dormant} · 보관 {board.totals.archived} · 열린 PR {board.totals.openPrs}
          </span>
        )}
      </div>
      {board && (
        <p className="note" data-testid="repos-updated">
          {repoFreshness(board)}
        </p>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {failure && (
        <p className="error" role="alert">
          {failure.message}
          {failure.retryAt && ` (한도 초기화 ${new Date(failure.retryAt).toISOString().slice(11, 16)} UTC)`}
        </p>
      )}
      {!board && !failure && !error && <p className="note">{loading ? 'GitHub에서 저장소 목록을 불러오는 중이에요.' : '아직 불러오지 않았어요.'}</p>}
      {board && (
        <>
          <p className="note">
            공개 저장소 {board.totals.total}곳을 최근 push 날짜({board.at.slice(0, 10)} UTC 기준)로 정리했습니다. 공개 저장소만 조회하고 비공개 저장소·민감정보는 담지 않습니다.
            {board.prNote && ` ${board.prNote}`}
          </p>
          {board.openPrs.length > 0 && (
            <ul className="orders" aria-label="열린 PR">
              {board.openPrs.map((p) => (
                <li key={`${p.repo}#${p.number}`}>
                  <div>
                    <b>{p.repo} #{p.number}</b> <span className="badge wait">열린 PR</span>
                    <small>{p.title}</small>
                  </div>
                  <a className="live" href={p.url} target="_blank" rel="noopener noreferrer" aria-label={`${p.repo} PR #${p.number} 열기(새 탭)`}>
                    열기
                  </a>
                </li>
              ))}
            </ul>
          )}
          <ul className="orders" aria-label="전체 저장소 현황">
            {board.repos.map(repoRow)}
          </ul>
        </>
      )}
    </section>
  )
}
