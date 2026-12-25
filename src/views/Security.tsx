import { useState } from 'react'
import type { ViewProps } from '../App'
import { APPS, APPS_CHECKED, STATUS_LABEL, isMode, modeOf, type HostedApp } from '../data'
import { divisionName } from '../commands'
import { OFFLINE, api, assistOf, type Assist, type Reply } from '../kv'
import { brief, isRecord, kstMinute, mergeProjects, snapshot } from '../logic'
import { MEASURED, SECURITY_AUDIT, SECURITY_DONE, SECURITY_LEFT } from '../ops'
import Lab from './Lab'
import { Bar, External } from './Projects'
import { Facts, Orders, Report } from './Unit'

const CHECK = { ok: ['done', '확인'], warn: ['wait', '점검 필요'], todo: ['', '점검 필요'], unknown: ['', '확인 불가'] } as const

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

function KvCard({ state, update, now, announce, kv, setKv }: ViewProps) {
  const [tokens, setTokens] = useState('')
  const [result, setResult] = useState<{ text: string; error?: boolean; assist?: Assist } | null>(null)

  async function run(request: Promise<Reply>, done: (data: Record<string, unknown>) => string, advise?: (data?: Record<string, unknown>) => Assist) {
    setResult({ text: '확인하는 중입니다' })
    const { data, error } = await request
    const assist = advise?.(data)
    if (data) {
      setKv({ connected: true })
      setResult({ text: done(data), assist })
      return
    }
    if (error === OFFLINE) {
      setKv({ connected: false })
      announce(OFFLINE)
    }
    setResult({ text: error, error: error !== OFFLINE, assist })
  }
  const at = (iso: unknown) => (typeof iso === 'string' && !Number.isNaN(Date.parse(iso)) ? `${kstMinute(Date.parse(iso))} KST` : null)

  const current = snapshot(state.projects, state.contests, tokens, now)

  const check = () =>
    run(api('state'), ({ state: saved }) => {
      const found = isRecord(saved) ? saved : {}
      const synced = at(found.updatedAt) ? `마지막 동기화 ${at(found.updatedAt)}` : '아직 동기화한 현황이 없습니다'
      if (!isMode(found.mode) || found.mode === modeOf(state.mode).id) return synced
      update('mode', found.mode) // 다른 기기에서 바꾼 운영 모드를 따른다.
      return `${synced} · 운영 모드를 KV에 맞춰 ‘${modeOf(found.mode).name}’로 바꿨습니다`
    })
  const sync = () => run(api('command', kv.token, { action: 'sync', state: { ...current, mode: state.mode } }), ({ updatedAt }) => `현황을 동기화했습니다 ${at(updatedAt) ?? ''}`)
  const briefing = () => run(api('ask', kv.token, {}), () => '현황을 브리핑했습니다', (data) => assistOf(data) ?? { text: brief(current, now), by: '규칙 기반 요약 · 이 브라우저의 현황 기준' })

  return (
    <section aria-labelledby="kv-title">
      <div className="head">
        <h2 id="kv-title">KV 직결 현황</h2>
        <p>버튼을 누를 때만 이 사이트의 서버에 연결합니다.</p>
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
        <label>
          CEO 토큰
          <input type="password" autoComplete="off" value={kv.token} onChange={(e) => setKv({ token: e.target.value })} aria-describedby="kv-token-hint" />
          <small id="kv-token-hint">이 탭의 메모리에만 두며, 새로고침하면 사라집니다. 저장하거나 내보내지 않습니다.</small>
        </label>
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
        <p className="note">동기화하면 프로젝트 이름·상태·진행률, 다가오는 공모전 이름·마감, 토큰 잔여량, 운영 모드가 올라가고, 이 사이트 주소를 아는 사람은 /api/state에서 읽을 수 있습니다. 메모와 출전 전략은 올리지 않습니다. 현황 브리핑은 마지막으로 동기화한 현황을 Cloudflare Workers AI에 보내 요약합니다.</p>
      </div>
    </section>
  )
}

export default function Security(props: ViewProps) {
  const { state, instruct, now } = props
  const projects = mergeProjects(state.projects)

  return (
    <>
      <div className="head">
        <h2>보안센터</h2>
        <span className="badge">총괄 비서실 직속</span>
        <p>전 앱·저장소·계정을 방어하고, 분석은 브라우저 안에서만 합니다.</p>
      </div>
      <Report id="security" state={state} now={now} />

      <section aria-labelledby="defense-title">
        <div className="head">
          <h2 id="defense-title">1차 방어 조치 현황</h2>
          <p>
            <time dateTime={MEASURED}>{MEASURED}</time> 감사·조치 기준, 실시간 아님.
          </p>
        </div>
        <div className="tools">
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

      <section aria-labelledby="apps-title">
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

      <KvCard {...props} />
      <Lab now={now} />
    </>
  )
}
