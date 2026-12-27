import type { ViewProps } from '../App'
import AutoTriage from '../AutoTriage'
import { focusSoon } from '../focus'
import { signedIn } from '../kv'
import { WATCHED, type LiveCheck, type LiveEvent } from '../live'
import { kstMinute } from '../logic'
import { LoginForm, LoginState } from '../Login'
import ActingPanel from './Acting'
import Agents from './Agents'
import Diagnosis from './Diagnosis'
import { External } from './Projects'
import { Realtime } from './Unit'

const KIND: Record<LiveEvent['kind'], string> = { pr: 'PR', merge: '머지', test: '테스트', deploy: '배포' }
const RESULT: Record<string, string> = { open: '열림', closed: '닫힘', merged: '완료', success: '성공', failure: '실패', error: '실패', cancelled: '취소', timed_out: '시간 초과', action_required: '확인 필요' }
const BAD = ['failure', 'error', 'timed_out', 'action_required']

export const At = ({ iso, label }: { iso: string; label: string }) => (
  <>
    {label} <time dateTime={iso}>{kstMinute(Date.parse(iso))} KST</time>
  </>
)
export const reach = ({ status }: LiveCheck) => (status >= 200 && status < 400 ? ['on', '접속됨'] : ['warn', status ? `응답 ${status}` : '응답 없음'])

/** 서버에서 실제로 받은 값만 보여 주는 구역. 연결하기 전에는 로그인하거나 연결을 켜는 칸만 있다. */
export default function LiveBoard(props: ViewProps) {
  const { kv, live, now, connect, logout, announce } = props
  const { on, at, error, clash, events, checks } = live
  const start = () => {
    live.start('')
    focusSoon('live-title') // 누른 버튼은 화면에서 사라진다.
  }
  const settle = (side: 'server' | 'mine') => {
    live.settle(side)
    focusSoon('live-title')
  }
  const stop = () => {
    live.stop()
    focusSoon('live-title')
  }
  return (
    <section className="live-board" aria-labelledby="live-title">
      <div className="head">
        <h2 id="live-title" tabIndex={-1}>실시간 현황</h2>
        <Realtime live={live} />
        <span className={on && at && !error ? 'badge on' : clash || error ? 'badge warn' : 'badge'}>{on ? (error ? '다시 연결하는 중' : at ? '연결됨' : '연결하는 중') : clash ? '멈춤' : '연결 전'}</span>
        <p>{at ? <><At iso={at} label="마지막으로 받은 시각" />. 이 구역은 서버에서 실제로 받은 값이고, 날짜가 적힌 다른 현황은 손으로 적은 스냅샷입니다.</> : '연결하면 지시·승인·검수·일정·법무 체크·릴레이 단계를 서버에 저장해 폰과 PC가 같은 상태를 봅니다.'}</p>
      </div>
      {signedIn(kv) && (
        <div className="card">
          <LoginState
            kv={kv}
            now={now}
            logout={logout}
            onLogout={() => {
              announce('로그아웃했습니다.')
              focusSoon('live-title')
            }}
          >
            {!on && !clash && <button type="button" className="primary" onClick={start}>실시간 연결 켜기</button>}
          </LoginState>
        </div>
      )}
      <div className="card">
        <AutoTriage {...props} />
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {clash ? (
        <div className="card stack">
          <p>서버와 이 브라우저에서 다르게 고친 항목이 <b>{clash}</b>건 있습니다. 어느 쪽에 맞출까요? 서버에 맞추면 지금 이 브라우저의 내용을 먼저 JSON 파일로 내려받습니다.</p>
          <div className="form-actions">
            <button type="button" className="primary" onClick={() => settle('server')}>서버에 맞추기</button>
            <button type="button" onClick={() => settle('mine')}>이 브라우저에 맞추기</button>
          </div>
        </div>
      ) : !on ? (
        <>
          {!signedIn(kv) && (
            <div className="card">
              <LoginForm id="live-token" label="실시간 연결" submit="연결" connect={connect} onLogin={start} />
              <p className="note">공모전 메모와 출전 전략은 서버로 보내지 않습니다.</p>
            </div>
          )}
          <Diagnosis {...props} />
        </>
      ) : (
        at && (
          <>
            <ActingPanel {...props} />
            <Agents {...props} />
            <Diagnosis {...props} />
            <div className="tools">
              <article className="card stack" aria-label="GitHub 소식">
                <h3>GitHub 소식</h3>
                {events.length ? (
                  <ul className="orders" aria-label="받은 소식">
                    {events.map((e) => (
                      <li key={e.id}>
                        <div>
                          <b>{e.title}</b> <span className="badge">{KIND[e.kind]}</span> <span className={BAD.includes(e.state) ? 'badge warn' : 'badge'}>{RESULT[e.state] ?? e.state}</span>
                          <small>{e.repo} · <At iso={e.at} label="받은 시각" /></small>
                        </div>
                        <External href={e.url} label={`${e.title} GitHub`}>보기</External>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="empty">아직 받은 소식이 없습니다. GitHub 웹훅을 등록한 뒤에 생긴 일부터 들어옵니다.</p>
                )}
              </article>
              <article className="card stack" aria-label="앱 접속 상태">
                <h3>앱 접속 상태</h3>
                <ul className="orders" aria-label="앱 접속">
                  {checks.flatMap((c) => {
                    const app = WATCHED.find((a) => a.id === c.id)
                    if (!app) return []
                    const [tone, text] = reach(c)
                    return (
                      <li key={c.id}>
                        <div>
                          <b>{app.name}</b> <span className={`badge ${tone}`}>{text}</span>
                          <small><At iso={c.at} label="확인한 시각" /></small>
                        </div>
                        <External href={app.live} label={`${app.name} 열기`}>열기</External>
                      </li>
                    )
                  })}
                </ul>
              </article>
            </div>
            <div className="form-actions">
              <button type="button" onClick={stop}>연결 끊기</button>
            </div>
          </>
        )
      )}
    </section>
  )
}
