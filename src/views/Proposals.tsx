import { useEffect, useEffectEvent, useRef, useState, type FormEvent } from 'react'
import type { ViewProps } from '../App'
import { statusOf, remoteCommands, type RemoteCommand } from '../commandStatus'
import { UNITS, type UnitId } from '../data'
import { UNAUTHORIZED, api, linkAfter, signedIn } from '../kv'
import { kstMinute } from '../logic'
import { LoginForm } from '../Login'
import { unitMetrics } from '../ops'
import {
  MAX_PROPOSALS,
  PROPOSAL_CATEGORIES,
  PROPOSAL_IMPACTS,
  cleanProposals,
  proposalCounts,
  type Proposal,
  type ProposalStatus,
} from '../proposals'

/** 켜 둔 화면에서도 서버의 변경을 따라가도록 45초마다, 화면에 돌아올 때 한 번 더 읽는다. */
const EVERY = 45_000
/** 1탭으로 바꿀 수 있는 상태. 처음 ‘제안’은 새 제안의 기본값이다. */
const NEXT: ProposalStatus[] = ['채택', '보류', '완료']

export default function Proposals({ state, now, kv, setKv, connect, announce }: ViewProps) {
  const signed = signedIn(kv)
  const [list, setList] = useState<Proposal[]>()
  const [commands, setCommands] = useState<RemoteCommand[]>([])
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [title, setTitle] = useState('')
  const [category, setCategory] = useState<(typeof PROPOSAL_CATEGORIES)[number]>('조직')
  const [dept, setDept] = useState('')
  const [impact, setImpact] = useState<(typeof PROPOSAL_IMPACTS)[number]>('보통')
  const [summary, setSummary] = useState('')
  const turn = useRef(0)

  async function load() {
    const mine = ++turn.current
    const [p, c] = await Promise.all([api('proposals', kv.token), api('commands?action=instruct&limit=100', kv.token)])
    if (mine !== turn.current) return
    for (const reply of [p, c]) if (reply.error === UNAUTHORIZED) setKv(linkAfter(reply.error))
    if (p.error) setError(p.error)
    else setError(undefined)
    if (p.data) setList(cleanProposals(p.data.proposals))
    if (c.data) setCommands([...remoteCommands(c.data.commands).values()])
  }
  const loadNow = useEffectEvent(load)
  useEffect(() => {
    if (!signed) return
    const run = () => {
      if (!document.hidden) void loadNow()
    }
    run()
    const timer = setInterval(run, EVERY)
    document.addEventListener('visibilitychange', run)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', run)
    }
  }, [signed])

  async function setStatus(p: Proposal, status: ProposalStatus) {
    if (busy || p.status === status) return
    setBusy(true)
    const { data, error: failed } = await api('proposals', kv.token, { id: p.id, status })
    setBusy(false)
    if (failed) {
      if (failed === UNAUTHORIZED) setKv(linkAfter(failed))
      announce(`‘${p.title}’ 상태를 바꾸지 못했어요. ${failed}`, true)
      return
    }
    if (data) setList(cleanProposals(data.proposals))
    announce(`‘${p.title}’ → ${status}`)
  }

  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const text = title.trim()
    if (!text || busy) return
    setBusy(true)
    const { data, error: failed } = await api('proposals', kv.token, { title: text, category, dept: dept.trim(), impact, summary: summary.trim() })
    setBusy(false)
    if (failed) {
      if (failed === UNAUTHORIZED) setKv(linkAfter(failed))
      announce(`제안을 더하지 못했어요. ${failed}`, true)
      return
    }
    if (data) setList(cleanProposals(data.proposals))
    setTitle('')
    setDept('')
    setSummary('')
    announce('새 제안을 더했습니다.')
  }

  const counts = proposalCounts(list ?? [])
  const metrics = unitMetrics(state, now)
  const monitor = UNITS.map((u) => {
    const mine = commands.filter((c) => c.division === u.id).sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
    const done = mine.filter((c) => c.status === 'done').length
    const latest = mine[0]
    return {
      id: u.id as UnitId,
      name: u.name,
      activity: metrics[u.id].text,
      rate: mine.length ? `${Math.round((done / mine.length) * 100)}% (${done}/${mine.length})` : '기록 없음',
      response: latest ? `${statusOf(latest.status).label} · ${kstMinute(Date.parse(latest.at))}` : '최근 응답 없음',
    }
  })
  const sorted = [...(list ?? [])].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))

  return (
    <>
      <div className="head">
        <h2>제안·개선함</h2>
        {signed && (
          <button type="button" onClick={() => void load()}>
            새로고침
          </button>
        )}
        <p>회사 운영에서 나온 제안과 개선점을 모으고, 대표가 채택·보류·완료로 바로 바꿉니다. 모두 0원으로 할 수 있는 일만 적습니다.</p>
      </div>

      {!signed ? (
        <div className="card stack">
          <p>로그인하면 서버(KV hq:proposals)에 저장된 제안·개선함과 부서별 모니터링을 불러오고, 상태를 바꾸거나 새 제안을 더할 수 있어요.</p>
          <LoginForm id="proposal-token" label="제안·개선함 로그인" submit="로그인" connect={connect} onLogin={() => undefined} />
        </div>
      ) : (
        <>
          {error && (
            <p className="error" role="alert">
              {error} <button type="button" onClick={() => void load()}>다시 시도</button>
            </p>
          )}
          <section className="card proposal-summary" aria-label="제안·개선함 요약">
            <p className="summary-bar">
              <span className="badge">제안 {counts.제안}</span> <span className="badge review">채택 {counts.채택}</span> <span className="badge wait">보류 {counts.보류}</span> <span className="badge on">완료 {counts.완료}</span>
            </p>
            <p className="note">
              제안 {counts.제안} · 채택 {counts.채택} · 보류 {counts.보류} · 완료 {counts.완료} · 최대 {MAX_PROPOSALS}건까지 보관합니다.
            </p>
          </section>

          <details className="card proposal-add">
            <summary>새 제안 추가</summary>
            <form className="stack proposal-form" aria-label="새 제안 추가" onSubmit={add}>
              <label htmlFor="proposal-title">제안 제목</label>
              <input id="proposal-title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} required placeholder="예: 일정 화면에 다음 주 교대 미리보기 추가" />
              <div className="proposal-row">
                <div>
                  <label htmlFor="proposal-category">분류</label>
                  <select id="proposal-category" value={category} onChange={(e) => setCategory(e.target.value as (typeof PROPOSAL_CATEGORIES)[number])}>
                    {PROPOSAL_CATEGORIES.map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="proposal-impact">영향</label>
                  <select id="proposal-impact" value={impact} onChange={(e) => setImpact(e.target.value as (typeof PROPOSAL_IMPACTS)[number])}>
                    {PROPOSAL_IMPACTS.map((i) => (
                      <option key={i} value={i}>{i}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="proposal-dept">담당 부서</label>
                  <input id="proposal-dept" value={dept} onChange={(e) => setDept(e.target.value)} maxLength={60} placeholder="예: 일정관리본부" />
                </div>
              </div>
              <label htmlFor="proposal-summary">요약</label>
              <textarea id="proposal-summary" value={summary} onChange={(e) => setSummary(e.target.value)} maxLength={600} rows={3} placeholder="무엇을 어떻게 개선하는지 적어 주세요" />
              <div className="form-actions">
                <button type="submit" className="primary" disabled={busy || !title.trim()}>제안 추가</button>
                <small className="note">비용은 늘 0원입니다.</small>
              </div>
            </form>
          </details>

          <section aria-labelledby="proposal-list-title">
            <h3 id="proposal-list-title">제안 목록 <span>{sorted.length}</span></h3>
            {list === undefined ? (
              <p className="empty">제안을 불러오는 중이에요.</p>
            ) : sorted.length ? (
              <ul className="proposals" aria-label="제안 목록">
                {sorted.map((p) => (
                  <li key={p.id} className="card proposal">
                    <div className="proposal-head">
                      <h4>{p.title}</h4>
                      <span className={p.status === '완료' ? 'badge on' : p.status === '채택' ? 'badge review' : p.status === '보류' ? 'badge wait' : 'badge'}>{p.status}</span>
                    </div>
                    <p className="proposal-meta">
                      <span className="badge">{p.category}</span> <span className="badge">영향 {p.impact}</span> <span className="badge">0원</span> <span className="badge">{p.dept}</span>
                    </p>
                    {p.summary && <p className="proposal-body">{p.summary}</p>}
                    <small className="proposal-time">
                      제안 {kstMinute(Date.parse(p.createdAt))} KST · 갱신 {kstMinute(Date.parse(p.updatedAt))} KST
                    </small>
                    <div className="proposal-actions" role="group" aria-label={`${p.title} 상태 바꾸기`}>
                      {NEXT.map((s) => (
                        <button key={s} type="button" aria-pressed={p.status === s} disabled={busy || p.status === s} onClick={() => void setStatus(p, s)}>
                          {s}
                        </button>
                      ))}
                      {p.status !== '제안' && (
                        <button type="button" className="ghost" disabled={busy} onClick={() => void setStatus(p, '제안')}>
                          제안으로
                        </button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="empty">아직 제안이 없습니다. 위에서 새 제안을 더해 보세요.</p>
            )}
          </section>

          <section className="card proposal-monitor" aria-labelledby="monitor-title">
            <h3 id="monitor-title">부서별 가동률·최근 응답 상태</h3>
            <p className="note">본부 화면의 현재 가동 지표와, 서버 명령 기록에서 최근 지시의 완료율·마지막 응답입니다. 지시가 없으면 기록 없음으로 적습니다.</p>
            <ul className="monitor-list" aria-label="부서별 모니터링">
              {monitor.map((m) => (
                <li key={m.id}>
                  <b>{m.name}</b>
                  <span>{m.activity}</span>
                  <span className="monitor-rate">완료율 {m.rate}</span>
                  <span className="monitor-response">최근 응답: {m.response}</span>
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
    </>
  )
}
