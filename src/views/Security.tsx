import { useState } from 'react'
import type { ViewProps } from '../App'
import { APPS, APPS_CHECKED, STATUS_LABEL, isMode, modeOf, type HostedApp, type PartOf } from '../data'
import { divisionName } from '../commands'
import { copyPlain } from '../handover'
import { focusSoon } from '../focus'
import { OFFLINE, api, assistOf, linkAfter, signedIn, type Assist, type Reply } from '../kv'
import { brief, isRecord, kstMinute, mergeProjects, snapshot } from '../logic'
import { LoginForm, LoginState } from '../Login'
import { CARRIED, CONSOLES, INCIDENT_BANS, INCIDENT_DRAFT, INCIDENT_STEPS, MEASURED, SECURITY_AUDIT, SECURITY_DONE, SECURITY_LEFT } from '../ops'
import { usePush } from '../push'
import PushCard from '../PushCard'
import { AccountChecks, MoreApps } from './Accounts'
import Lab from './Lab'
import { PersonalCard } from './Personal'
import { UnitStaff } from '../OrgStaff'
import { Bar, External } from './Projects'
import { Facts, Orders, Report } from './Unit'

const CHECK = { ok: ['on', '확인'], warn: ['warn', '점검 필요'], todo: ['', '점검 필요'], unknown: ['', '확인 불가'] } as const

function Checks({ app }: { app: HostedApp }) {
  const row = (label: string, [state, note]: HostedApp['headers']) => (
    <div>
      <dt>{label}</dt>
      <dd>
        <span className={`badge ${CHECK[state][0]}`}>{CHECK[state][1]}</span> {note && <small>{note}</small>}
      </dd>
    </div>
  )
  return (
    <dl>
      {row('보안 헤더', app.headers)}
      {row('Dependabot', app.dependabot)}
      <div>
        <dt>공개 여부</dt>
        <dd>
          <span className="badge">{app.visibility}</span>
        </dd>
      </div>
      {row('민감정보 점검', app.secrets)}
    </dl>
  )
}

/** 실무 파트가 가리키는 구역. 누르면 그 구역으로 옮겨 가 초점을 두고 테두리로 짚는다. */
type Panel = ReturnType<typeof panelOf>
const panelOf = (id: string, picked: boolean) => ({ id, tabIndex: -1, className: picked ? 'picked' : undefined })
const PANELS: Record<PartOf<'security'>, string> = { '계정 점검': 'accounts', '헤더·시크릿': 'apps', 'Dependabot/CVE': 'dependabot', '로컬 포렌식': 'lab', 'KV 검문': 'kv', '원격·인프라': 'hub' }

function KvCard({ state, update, now, announce, kv, setKv, connect, logout, live, panel }: ViewProps & { panel: Panel }) {
  const [tokens, setTokens] = useState('')
  const [result, setResult] = useState<{ text: string; error?: boolean; assist?: Assist } | null>(null)

  async function run(request: Promise<Reply>, done: (data: Record<string, unknown>) => string, advise?: (data?: Record<string, unknown>) => Assist) {
    setResult({ text: '확인하는 중입니다' })
    const { data, error } = await request
    const assist = advise?.(data)
    setKv(linkAfter(error))
    if (data) return setResult({ text: done(data), assist })
    if (error === OFFLINE) announce(OFFLINE)
    setResult({ text: error, error: error !== OFFLINE, assist })
  }
  const changed = (text: string) => {
    setResult({ text })
    focusSoon('kv-title') // 누른 버튼은 화면에서 사라진다.
  }
  const at = (iso: unknown) => (typeof iso === 'string' && !Number.isNaN(Date.parse(iso)) ? `${kstMinute(Date.parse(iso))} KST` : null)

  const current = snapshot(state.projects, state.contests, tokens, now)

  const check = () =>
    run(api('state', kv.token), ({ state: saved }) => {
      const found = isRecord(saved) ? saved : {}
      const synced = at(found.updatedAt) ? `마지막 동기화 ${at(found.updatedAt)}` : '아직 동기화한 현황이 없습니다'
      if (live.on || !isMode(found.mode) || found.mode === modeOf(state.mode).id) return synced
      update('mode', found.mode) // 다른 기기에서 바꾼 운영 모드를 따른다. 실시간 연결 중이면 서버 DB가 맞추므로 KV의 예전 값으로 되돌리지 않는다.
      return `${synced} · 운영 모드를 KV에 맞춰 ‘${modeOf(found.mode).name}’로 바꿨습니다`
    })
  const sync = () => run(api('command', kv.token, { action: 'sync', state: { ...current, mode: state.mode } }), ({ updatedAt }) => `현황을 동기화했습니다 ${at(updatedAt) ?? ''}`)
  const briefing = () => run(api('ask', kv.token, {}), () => '현황을 브리핑했습니다', (data) => assistOf(data) ?? { text: brief(current, now), by: '규칙 기반 요약 · 이 브라우저의 현황 기준' })

  return (
    <section {...panel} aria-labelledby="kv-title">
      <div className="head">
        <h2 id="kv-title" tabIndex={-1}>KV 직결 현황</h2>
        <p>앱을 열 때 로그인 상태를 확인합니다. 로그인했으면 홈의 보고와 알림 상태까지 불러오고, 그 밖에는 버튼을 누를 때만 이 사이트의 서버에 연결합니다.</p>
      </div>
      <div className="card kv">
        <p className="kv-mode">
          <span className={kv.connected ? 'badge on' : 'badge'}>{kv.connected ? 'KV 연결됨' : 'KV 미연결 · 로컬 모드'}</span>
          <span role="status">
            <span className={result?.error ? 'error' : undefined}>{result?.text}</span>
            {result?.assist && (
              <span className="assist">
                {result.assist.text}
                <small>{result.assist.by}</small>
              </span>
            )}
          </span>
        </p>
        {signedIn(kv) ? (
          <LoginState kv={kv} now={now} logout={logout} onLogout={() => changed('로그아웃했습니다')} />
        ) : (
          <LoginForm id="kv-token" label="CEO 로그인" connect={connect} onLogin={() => changed('로그인했습니다')} />
        )}
        <label>
          토큰 잔여량(선택)
          <input value={tokens} maxLength={200} onChange={(e) => setTokens(e.target.value)} placeholder="예: Claude 62% · Flow 40크레딧" />
          <small>동기화할 때 현황판에 함께 올립니다.</small>
        </label>
        <div className="form-actions">
          <button type="button" onClick={check}>연결 확인</button>
          <button type="button" onClick={briefing}>현황 브리핑</button>
          <button type="button" className="primary" onClick={sync}>지금 동기화</button>
        </div>
        <p className="note">동기화하면 프로젝트 이름·상태·진행률, 다가오는 공모전 이름·마감, 토큰 잔여량, 운영 모드가 올라갑니다. 올린 현황(/api/state)은 로그인했거나 CEO 토큰이 있어야 읽을 수 있고, 아니면 401로 막힙니다. 메모와 출전 전략은 올리지 않습니다. 현황 브리핑은 마지막으로 동기화한 현황을 Cloudflare Workers AI에 보내 요약합니다.</p>
      </div>
    </section>
  )
}

/** 관리자 화면은 각 서비스에서 본인이 직접 로그인한다. 여기에는 공식 주소의 링크만 둔다. */
const ConsoleHub = ({ panel, desktop }: { panel: Panel; desktop?: string }) => (
  <section {...panel} aria-labelledby="hub-title">
    <div className="head">
      <h2 id="hub-title">관리자 콘솔 직행 허브</h2>
      <p>보안상 관리자 계정은 각 서비스 공식 페이지에서 직접 본인 인증으로 제어합니다. 조회·점검·PR/패치 실행은 명령창으로 피클에 맡기세요.</p>
      <p>
        산하 원격·인프라팀: Chrome 원격 데스크톱{desktop && `(${desktop})`}과 GitHub·Cloudflare·Google·Anthropic·Render·Naver Cloud/No-IP 관리자 콘솔 {CONSOLES.length}곳 직행 허브를 관리합니다. 비밀번호·PIN·관리자 키는 웹앱에 저장하지 않으며 각 공식 페이지에서 본인 인증으로 직접 접속합니다.
      </p>
    </div>
    <div className="tools hub">
      {CONSOLES.map((c) => (
        <article key={c.name} className="card stack" aria-label={c.name}>
          <h3>{c.name}</h3>
          <p>
            <span className="badge">{c.status}</span>
          </p>
          <p>확인 필요: {c.check}</p>
          <div className="app-links">
            {c.links.map(([label, url]) => (
              <External key={url} href={url} label={`${c.name} ${label}`}>{label}</External>
            ))}
          </div>
        </article>
      ))}
    </div>
    <p className="note">상태는 {MEASURED} 기준으로 손으로 적은 값이고 실시간이 아닙니다. 이 앱은 관리자 비밀번호나 토큰을 저장하지 않고 대신 로그인하지 않습니다.</p>
  </section>
)

/** 침해가 의심될 때의 순서. 방어와 신고 준비만 돕는다. */
function Incident({ link, announce }: Pick<ViewProps, 'link' | 'announce'>) {
  async function copy() {
    if (await copyPlain(INCIDENT_DRAFT)) announce('타임라인 초안을 복사했습니다. 빈칸을 채워 신고할 때 쓰세요.')
    else announce('복사하지 못했습니다. 브라우저의 클립보드 권한을 확인해 주세요', true)
  }
  return (
    <section aria-labelledby="incident-title">
      <div className="head">
        <h2 id="incident-title">침해 징후 대응 보조</h2>
        <p>의심되면 ①부터 차례로 합니다. 이 앱은 신고하거나 보내지 않습니다.</p>
      </div>
      <div className="tools incident">
        {INCIDENT_STEPS.map((s, i) => (
          <article key={s.title} className="card stack" aria-label={s.title}>
            <h3>{s.title}</h3>
            <p>{s.body}</p>
            {i === INCIDENT_STEPS.length - 1 && (
              <div className="card-actions">
                <button type="button" onClick={copy}>타임라인 초안 복사</button>
                <a className="live" {...link({ tab: 'legal' })}>법무실 화면 열기</a>
              </div>
            )}
          </article>
        ))}
        <article className="card stack" aria-label="하지 않을 일">
          <h3>하지 않을 일</h3>
          <ul className="bans">
            {INCIDENT_BANS.map((b) => (
              <li key={b}>{b}</li>
            ))}
          </ul>
        </article>
      </div>
    </section>
  )
}

export default function Security(props: ViewProps) {
  const { state, instruct, now } = props
  const projects = mergeProjects(state.projects)
  const [part, setPart] = useState<PartOf<'security'> | null>(null)
  const push = usePush(props)
  const panel = (name: PartOf<'security'>) => panelOf(PANELS[name], part === name)
  const silent = APPS.filter((a) => a.dependabot[0] !== 'ok')

  return (
    <>
      <div className="head">
        <h2>보안실</h2>
        <span className="badge">총괄 비서실 직속</span>
        <p>전 앱·저장소·계정을 방어하고, 분석은 브라우저 안에서만 합니다.</p>
        <UnitStaff id="security" agents={props.live.agents} kv={props.kv} />
      </div>
      <Report
        id="security"
        state={state}
        now={now}
        part={part}
        onPart={(next: PartOf<'security'> | null) => {
          setPart(next)
          requestAnimationFrame(() => {
            const target = document.getElementById(PANELS[next!])!
            target.scrollIntoView?.() // 초점만 옮기면 긴 구역은 가운데가 보인다.
            target.focus({ preventScroll: true })
          })
        }}
      />

      <ConsoleHub panel={panel('원격·인프라')} desktop={props.state.personal?.desktop} />

      <section aria-labelledby="defense-title">
        <div className="head">
          <h2 id="defense-title">1차 방어 조치 현황</h2>
          <p>
            <time dateTime={CARRIED}>{CARRIED}</time> 감사·조치 기준, 실시간 아님.
          </p>
        </div>
        <div className="tools defense">
          <article className="card stack" aria-label="조치 완료">
            <h3>
              조치 완료 <span>{SECURITY_DONE.length}</span>
            </h3>
            <Orders label="조치 완료" items={SECURITY_DONE} now={now} />
          </article>
          <article className="card stack" aria-label="남은 조치">
            <h3>
              남은 조치 <span>{SECURITY_LEFT.length}</span>
            </h3>
            <Orders label="남은 조치" items={SECURITY_LEFT} now={now} onOrder={({ name }) => instruct({ name, division: 'security', text: `${name} ` })} />
          </article>
          <article className="card stack" aria-label="감사 요약">
            <h3>감사 요약</h3>
            <Facts rows={SECURITY_AUDIT} />
          </article>
        </div>
      </section>

      <Incident {...props} />

      <section {...panel('계정 점검')} aria-labelledby="accounts-title">
        <AccountChecks {...props} />
      </section>
      <MoreApps {...props} />

      <section {...panel('헤더·시크릿')} aria-labelledby="apps-title">
        <div className="head">
          <h2 id="apps-title">전 앱 관리 대시보드</h2>
          <p>
            배지는 <time dateTime={APPS_CHECKED}>{APPS_CHECKED}</time> 수동 점검 스냅샷, 실시간 아님. 직접 확인하지 못한 것은 점검 필요나 확인 불가로 적습니다.
          </p>
        </div>
        <div className="apps">
          {APPS.map((app) => {
            const project = projects.find((p) => p.id === app.projectId)
            return (
              <article key={app.id} className="card app" aria-label={app.name}>
                <h3>{app.name}</h3>
                <p>{divisionName(app.division)} 담당</p>
                <Checks app={app} />
                {project ? (
                  <div className="app-progress">
                    <span className={`badge ${project.status}`}>{STATUS_LABEL[project.status]}</span>
                    <div className="progress">
                      <Bar label={app.name} value={project.progress} />
                      <b>{project.progress}%</b>
                    </div>
                  </div>
                ) : (
                  <p className="app-progress">연결된 프로젝트가 없습니다</p>
                )}
                <div className="app-links">
                  <External href={app.repo} label={`${app.name} GitHub`}>GitHub</External>
                  <External href={app.live} label={`${app.name} 실서비스 ${app.host}`}>{app.host}</External>
                  {app.mirror && <External href={app.mirror} label={`${app.name} 보조 주소`}>보조</External>}
                </div>
                <button type="button" aria-label={`${app.name} 직접 지시`} aria-haspopup="dialog" onClick={() => instruct({ name: app.name, division: app.division, projectId: app.projectId })}>
                  직접 지시
                </button>
              </article>
            )
          })}
        </div>
      </section>

      <section {...panel('Dependabot/CVE')} aria-labelledby="dependabot-title">
        <div className="head">
          <h2 id="dependabot-title">Dependabot·CVE 현황</h2>
          <p>알림이 켜지기 전에는 새 취약점을 자동으로 알 수 없습니다. 링크는 GitHub의 저장소별 Dependabot 화면입니다.</p>
        </div>
        <div className="card dependabot">
          <Facts
            rows={[
              ['알림', <><span className={silent.length ? 'badge warn' : 'badge on'}>꺼짐 {silent.length}/{APPS.length}</span> <small>운영 중인 앱 기준 · {CARRIED} 확인값, {APPS_CHECKED}에는 재확인 불가(403)</small></>],
              ['감사 결과', SECURITY_AUDIT.slice(2).map(([level, count]) => `${level} ${count}`).join(' · ')],
              ['패치', `${SECURITY_DONE[0].name}: ${SECURITY_DONE[0].note}`],
            ]}
          />
          <ul aria-label="저장소별 Dependabot">
            {APPS.map((a) => (
              <li key={a.id}>
                <External href={`${a.repo}/security/dependabot`} label={`${a.name} Dependabot`}>{a.name}</External> <span className={`badge ${CHECK[a.dependabot[0]][0]}`}>{a.dependabot[1]}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <PersonalCard {...props} />
      <KvCard {...props} panel={panel('KV 검문')} />
      <PushCard push={push} kv={props.kv} />
      <Lab now={now} panel={panel('로컬 포렌식')} />
    </>
  )
}
