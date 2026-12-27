import { useEffect, useEffectEvent, useRef, useState } from 'react'
import type { ViewProps } from './App'
import { remoteCommands, statusOf, type RemoteCommand } from './commandStatus'
import Icon from './Icon'
import { UNAUTHORIZED, api, linkAfter, signedIn } from './kv'
import { kstMinute, mergeProjects } from './logic'
import { MEASURED, agenda, countDueSoon, upcoming } from './ops'
import type { Push } from './push'
import { memoOf, senderOf } from './sender'

type Props = Pick<ViewProps, 'state' | 'now' | 'kv' | 'setKv' | 'live' | 'link' | 'openCommand'> & { push: Push }

/** 홈 맨 위의 보고. 로그인했으면 서버가 처리한 최근 지시를 바로 불러와, 누가 올린 보고인지와 함께 보여 준다. */
export default function DayReport({ state, now, kv, setKv, live, link, openCommand, push }: Props) {
  const signed = signedIn(kv)
  const [open, setOpen] = useState(true)
  const [jobs, setJobs] = useState<{ list: RemoteCommand[]; /** 지시가 아닌 기록(결재, 일정)까지 센 수 */ all: number }>()
  const [error, setError] = useState<string>()
  const turn = useRef(0)

  async function load() {
    const mine = ++turn.current
    setError(undefined)
    const { data, error } = await api('commands?limit=5', kv.token)
    if (mine !== turn.current) return // 그사이에 다시 불렀다.
    if (error === UNAUTHORIZED) setKv(linkAfter(error))
    setError(error)
    if (data) setJobs({ list: [...remoteCommands(data.commands).values()], all: Array.isArray(data.commands) ? data.commands.length : 0 })
  }
  const loadNow = useEffectEvent(load)
  useEffect(() => {
    if (signed) void loadNow()
  }, [signed])
  function refresh() {
    void load()
    if (live.on) void live.refresh()
  }

  const items = agenda(state, now)
  const next = upcoming(items)[0]
  const waiting = mergeProjects(state.projects).filter((p) => p.status === 'review').length

  return (
    <section className="card plate day" aria-labelledby="day-title">
      <div className="day-head">
        <Icon name="qa" />
        <h3 id="day-title">비서실 보고</h3>
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? '접기' : '펼치기'}</button>
      </div>
      {open && (
        <>
          {!signed ? (
            <div className="day-login">
              <p>로그인하면 비서실이 처리한 결과를 여기에 바로 보여 드려요.</p>
              <a className="live" {...link({ tab: 'security' })}>로그인</a>
            </div>
          ) : (
            <>
              {error && (
                <p className="error" role="alert">
                  {error} <button type="button" onClick={() => void load()}>다시 시도</button>
                </p>
              )}
              {jobs?.list.length ? (
                <ul className="day-jobs" aria-label="최근 처리 결과">
                  {jobs.list.map(({ id, at, text, status, note, division }) => {
                    const { label, tone } = statusOf(status)
                    return (
                      <li key={id}>
                        <p>
                          <span className="badge">[{senderOf({ note, division })}]</span> <span className={`badge ${tone}`}>{status === 'running' ? '처리 중' : label}</span> <time dateTime={at}>{kstMinute(Date.parse(at))}</time>
                        </p>
                        <p title={text}><b>{text}</b></p>
                        {memoOf(note) && <p title={memoOf(note)}>{memoOf(note)}</p>}
                      </li>
                    )
                  })}
                </ul>
              ) : jobs ? (
                <p>{jobs.all ? `최근 기록 ${jobs.all}건은 결재·일정이고 지시는 없어요. 지난 지시는 명령창에서 볼 수 있어요.` : '아직 처리된 결과가 없어요.'}</p>
              ) : (
                !error && <p>처리 결과를 불러오는 중이에요.</p>
              )}
            </>
          )}
          <dl className="day-core" aria-label="오늘의 핵심">
            <div><dt>결재 대기</dt><dd><b>{waiting}</b>건</dd></div>
            <div><dt>D-7 이내</dt><dd><b>{countDueSoon(items)}</b>건</dd></div>
            <div><dt>가장 급한 마감</dt><dd>{next ? <><b>{next.left.label}</b> {next.name}</> : '없음'}</dd></div>
            <div><dt>실측 기준</dt><dd><time dateTime={MEASURED}>{MEASURED}</time></dd></div>
          </dl>
          <div className="day-actions">
            <button type="button" className="primary" onClick={openCommand}>명령창 열기</button>
            {signed && <button type="button" onClick={refresh}>새로고침</button>}
            <span className={push.on ? 'badge on' : 'badge'}>BY 알림 {push.on ? '켜짐' : '꺼짐'}</span>
          </div>
          <p className="note">단독 부서 업무는 그 부서가 직접 보고하고, 여러 부서가 협업한 일만 총괄 비서실이 취합해 보고합니다.</p>
        </>
      )}
    </section>
  )
}
