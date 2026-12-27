import { useEffect, useEffectEvent, useRef, useState } from 'react'
import type { ViewProps } from './App'
import Artifacts from './Artifacts'
import CommandDetail, { type DetailCommand } from './CommandDetail'
import { remoteCommands, statusOf, type RemoteCommand } from './commandStatus'
import Icon from './Icon'
import { UNAUTHORIZED, api, linkAfter, signedIn } from './kv'
import { kstMinute } from './logic'
import { MEASURED, agenda, countDueSoon, upcoming } from './ops'
import type { Push } from './push'
import { memoOf, senderOf } from './sender'
import { waitingReviews } from './urgent'

type Props = Pick<ViewProps, 'state' | 'now' | 'kv' | 'setKv' | 'live' | 'link' | 'openCommand' | 'navigate' | 'announce'> & { push: Push }

/** 켜 둔 화면에서도 서버가 바꾼 상태를 따라가도록 45초마다, 그리고 화면에 돌아올 때 한 번 더 불러온다. */
const EVERY = 45_000

/** 홈 맨 위의 보고. 로그인했으면 서버가 처리한 최근 지시를 바로 불러와, 누가 올린 보고인지와 결과물까지 함께 보여 준다. */
export default function DayReport({ state, now, kv, setKv, live, link, openCommand, navigate, announce, push }: Props) {
  const signed = signedIn(kv)
  const [open, setOpen] = useState(true)
  const [jobs, setJobs] = useState<RemoteCommand[]>()
  const [detail, setDetail] = useState<DetailCommand | null>(null)
  const [error, setError] = useState<string>()
  const turn = useRef(0)

  async function load() {
    const mine = ++turn.current
    setError(undefined)
    const { data, error } = await api('commands?action=instruct&limit=5', kv.token)
    if (mine !== turn.current) return // 그사이에 다시 불렀다.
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

  /** 보이는 보고 전체를 글로 복사한다. */
  async function copyReports() {
    const list = jobs ?? []
    if (!list.length) return
    const text = list.map((j) => `[${senderOf({ note: j.note, division: j.division })}] ${j.text}${memoOf(j.note) ? `\n${memoOf(j.note)}` : ''}`).join('\n\n')
    try {
      await navigator.clipboard.writeText(text)
      announce(`보고 ${list.length}건을 복사했습니다.`)
    } catch {
      announce('복사하지 못했어요. 브라우저의 클립보드 권한을 확인해 주세요.', true)
    }
  }

  const items = agenda(state, now)
  const next = upcoming(items)[0]
  const waiting = waitingReviews(state)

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
              {jobs?.length ? (
                <ul className="day-jobs" aria-label="최근 처리 결과">
                  {jobs.map((job) => {
                    const { id, at, text, status, note, division, artifacts } = job
                    const { label, tone } = statusOf(status)
                    return (
                      <li
                        key={id}
                        className="day-job"
                        onClick={(e) => {
                          // 결과물 버튼·전문 보기 버튼은 자기 일만 하고, 항목 나머지를 누르면 상세 창을 연다.
                          if ((e.target as HTMLElement).closest('button, a')) return
                          setDetail(job)
                        }}
                      >
                        <p>
                          <span className="badge">[{senderOf({ note, division })}]</span> <span className={`badge ${tone}`}>{status === 'running' ? '처리 중' : label}</span> <time dateTime={at}>{kstMinute(Date.parse(at))}</time>
                        </p>
                        <p className="day-job-text" title={text}><b>{text}</b></p>
                        {memoOf(note) && <p className="day-job-memo" title={memoOf(note)}>{memoOf(note)}</p>}
                        <button type="button" className="detail-open" aria-label={`‘${text}’ 전체 전문 보기`} onClick={() => setDetail(job)}>
                          전체 전문 보기
                        </button>
                        <Artifacts artifacts={artifacts} />
                      </li>
                    )
                  })}
                </ul>
              ) : jobs ? (
                <p>아직 처리된 결과가 없어요.</p>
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
            {signed && jobs && jobs.length > 0 && <button type="button" onClick={copyReports}>보고 복사</button>}
            {signed && <a className="live" {...link({ tab: 'chat' })}>비서실 채팅으로 이어가기</a>}
            <span className={push.on ? 'badge on' : 'badge'}>BY 알림 {push.dayLabel}</span>
          </div>
          <p className="note">단독 부서 업무는 그 부서가 직접 보고하고, 여러 부서가 협업한 일만 총괄 비서실이 취합해 보고합니다. 보고를 누르면 진행 타임라인·전체 전문·결과물을 펼쳐 봅니다.</p>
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
