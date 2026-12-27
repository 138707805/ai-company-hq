import { useEffect, useEffectEvent, useRef, useState } from 'react'
import type { ViewProps } from './App'
import CommandDetail, { type DetailCommand } from './CommandDetail'
import { remoteCommands, statusOf, type RemoteCommand } from './commandStatus'
import Icon from './Icon'
import { UNAUTHORIZED, api, linkAfter, signedIn } from './kv'
import { kstMinute } from './logic'
import { senderOf } from './sender'

type Props = Pick<ViewProps, 'state' | 'now' | 'kv' | 'setKv' | 'live' | 'link' | 'openCommand' | 'navigate'>

/** 켜 둔 화면에서도 서버가 바꾼 상태를 따라가도록 45초마다, 그리고 화면에 돌아올 때 한 번 더 불러온다. */
const EVERY = 45_000
/** 상황판에 보여 주는 최근 보고 줄 수. */
export const RECENT_SHOWN = 3

/** 상황판의 ‘최근 보고 3줄’. 로그인했으면 서버가 처리한 최근 지시를 불러와 한 줄씩 보여 주고, 누르면 공통 상세 창을 연다. */
export default function DayReport({ kv, setKv, live, link, navigate }: Props) {
  const signed = signedIn(kv)
  const [jobs, setJobs] = useState<RemoteCommand[]>()
  const [detail, setDetail] = useState<DetailCommand | null>(null)
  const [error, setError] = useState<string>()
  const [loading, setLoading] = useState(false)
  const turn = useRef(0)

  async function load() {
    const mine = ++turn.current
    setError(undefined)
    setLoading(true)
    const { data, error } = await api('commands?action=instruct&limit=5', kv.token)
    if (mine !== turn.current) return // 그사이에 다시 불렀다.
    setLoading(false)
    if (error === UNAUTHORIZED) setKv(linkAfter(error))
    setError(error)
    if (data) setJobs([...remoteCommands(data.commands).values()])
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
  function refresh() {
    void load()
    if (live.on) void live.refresh()
  }

  const shown = (jobs ?? []).slice(0, RECENT_SHOWN)
  return (
    <section className="card plate day" aria-labelledby="day-title">
      <div className="day-head">
        <Icon name="qa" />
        <h3 id="day-title">최근 보고</h3>
        {signed && (
          <button type="button" onClick={refresh} aria-busy={loading}>
            새로고침
          </button>
        )}
      </div>
      {!signed ? (
        <div className="day-login">
          <p>로그인하면 서버가 처리한 최근 보고를 여기에 보여 드려요.</p>
          <a className="live" {...link({ tab: 'security' })}>로그인</a>
        </div>
      ) : (
        <>
          {error && (
            <p className="error" role="alert">
              {error} <button type="button" onClick={() => void load()}>다시 시도</button>
            </p>
          )}
          {shown.length ? (
            <ul className="day-jobs" aria-label="최근 처리 결과">
              {shown.map((job) => {
                const { id, at, text, status, note, division } = job
                const { label, tone } = statusOf(status)
                return (
                  <li key={id} className="day-job">
                    <button type="button" className="day-job-open" onClick={() => setDetail(job)} aria-label={`‘${text}’ 전체 전문 보기`}>
                      <span className="badge">[{senderOf({ note, division })}]</span>
                      <span className={`badge ${tone}`}>{status === 'running' ? '처리 중' : label}</span>
                      <b className="day-job-text" title={text}>{text}</b>
                      <time dateTime={at}>{kstMinute(Date.parse(at))}</time>
                    </button>
                  </li>
                )
              })}
            </ul>
          ) : jobs ? (
            <p className="empty-line">아직 처리된 결과가 없어요.</p>
          ) : (
            !error && <p className="empty-line">처리 결과를 불러오는 중이에요.</p>
          )}
        </>
      )}
      {detail && (
        <CommandDetail
          key={`${detail.id}-${detail.status}`}
          item={detail}
          onClose={() => setDetail(null)}
          onChat={() => {
            setDetail(null)
            navigate({ tab: 'chat' })
          }}
        />
      )}
    </section>
  )
}
