import type { ViewProps } from '../App'
import { signalLeft } from '../acting'
import { AIS, MCP_AIS, MCP_PATH, aiName } from '../agents'
import AutoTriage from '../AutoTriage'
import DayReport from '../DayReport'
import { ACTING, DIRECTS, MODES, STATUS_LABEL, UNITS, isUrgent, modeOf } from '../data'
import { DEPUTIES, copyPlain, handover } from '../handover'
import type { Route } from '../history'
import { kstMinute, mergeProjects } from '../logic'
import { COST, LIMITS, MEASURED, agenda, countDueSoon } from '../ops'
import { usePush } from '../push'
import PushCard from '../PushCard'
import { ActingNow, ActingRules, PowerTable, dutyOf, headLabel } from './Acting'
import { NoteText } from './Agents'
import LiveBoard from './Live'
import { OrgTree } from './Org'
import { Bar, External, Meter, Mix } from './Projects'
import { ActingSwitch, Report } from './Unit'
import Urgent from './Urgent'

const PLACE: Partial<Record<Route['tab'], string>> = { projects: '프로젝트 보드', schedule: '일정 화면', costs: '비용 화면' }
const [CONSOLE, ...OTHERS] = LIMITS

export default function Overview(props: ViewProps) {
  const { state, update, announce, now, link, setMode, live } = props
  const acting = state.acting ?? false
  const push = usePush(props)
  const mode = modeOf(state.mode)
  const urgent = isUrgent(mode.id)
  const head = dutyOf(props).acting
  const projects = mergeProjects(state.projects)
  const count = (status: string) => projects.filter((p) => p.status === status).length
  const kpis: { label: string; value: number; unit: string; tone: string; to: Route }[] = [
    { label: STATUS_LABEL.active, value: count('active'), unit: '개 프로젝트', tone: 'active', to: { tab: 'projects', status: 'active' } },
    { label: STATUS_LABEL.review, value: count('review'), unit: '개 프로젝트', tone: 'review', to: { tab: 'projects', status: 'review' } },
    { label: 'D-7 이내 마감', value: countDueSoon(agenda(state, now)), unit: '건', tone: 'due', to: { tab: 'schedule' } },
    { label: STATUS_LABEL.done, value: count('done'), unit: '개 프로젝트', tone: 'done', to: { tab: 'projects', status: 'done' } },
  ]
  /** 카드 전체를 덮는 링크. 카드 안의 제목과 목록 구조는 그대로 둔다. */
  const cover = (name: string, to: Route) => <a className="cover" {...link(to)} aria-label={`${name}, ${PLACE[to.tab]}에서 보기`} />

  async function handOver({ id, short, url }: (typeof DEPUTIES)[number]) {
    const copying = copyPlain(handover(state, Date.now(), id))
    open(url, '_blank', 'noopener,noreferrer') // noopener면 늘 null이라 막혔는지 알 수 없다. 그래서 옆에 링크를 항상 둔다.
    if (await copying) announce(`인수인계문을 클립보드에 복사했어요. ${short}에 붙여넣으세요`)
    else announce('인수인계문을 복사하지 못했어요. 브라우저의 클립보드 권한을 확인하고 다시 눌러 주세요', true)
  }

  return (
    <>
      <div className="head">
        <h2>개요</h2>
        <p className="badge head-on">{headLabel(props)}</p>
        <p className={`badge mode-on ${urgent ? 'warn' : ''}`}>운영 모드: {mode.short}</p>
        {acting && <p className="badge warn acting-on">권한대행 모드 ON</p>}
        <Urgent {...props} />
      </div>
      <DayReport {...props} push={push} />
      <Report id="secretary" state={state} now={now} />
      <dl className="kpis" aria-label="핵심 지표">
        {kpis.map((k) => (
          <div key={k.label} className={k.value ? `kpi ${k.tone}` : 'kpi'}>
            <dt>{k.label}</dt>
            <dd>
              <strong>{k.value}</strong>
              {k.unit}
              {cover(`${k.label} ${k.value}${k.unit}`, k.to)}
            </dd>
          </div>
        ))}
      </dl>
      <PushCard push={push} kv={props.kv} />
      <LiveBoard {...props} />
      <div className="glance">
        <section className="card" aria-labelledby="mix-title">
          <h3 id="mix-title">
            프로젝트 구성 <span>{projects.length}</span>
          </h3>
          <Mix projects={projects} />
        </section>
        <section className="card limits" aria-labelledby="limits-title">
          <h3 id="limits-title">
            비용·한도 <small>{MEASURED} 기준</small>
          </h3>
          <div className={CONSOLE.value >= 95 ? 'meter hero hot' : 'meter hero'}>
            <p>
              {CONSOLE.brief} <b>{CONSOLE.value}%</b>
            </p>
            <p>
              <strong>${COST.console.spent}</strong> / ${COST.console.limit}
            </p>
            <Bar label={CONSOLE.brief} value={CONSOLE.value} />
          </div>
          {OTHERS.map((m) => (
            <Meter key={m.brief} label={m.brief} value={m.value} text={m.short ?? m.text} />
          ))}
          {cover('비용·한도', { tab: 'costs' })}
        </section>
      </div>

      <section aria-labelledby="org-title">
        <div className="head">
          <h2 id="org-title">조직도</h2>
          <p>붉은 선은 대표의 검수·승인을 기다리는 본부로 이어집니다.</p>
          <a className="live org-open" {...link({ tab: 'org' })}>조직도 크게 보기</a>
          <a className="live org-open" {...link({ tab: 'diagnosis' })}>조직진단 보기</a>
        </div>
        <OrgTree state={state} now={now} link={link} />
      </section>

      <section aria-labelledby="acting-title">
        <div className="head">
          <h2 id="acting-title">권한대행 설정</h2>
          <p>대표가 자리를 비운 동안 총괄 비서실이 지킬 경계입니다. 화면 표시와 안내만 바뀌고, 이 앱이 대신 실행하는 일은 없습니다.</p>
          <ActingSwitch state={state} update={update} announce={announce} />
        </div>
        <div className="modes" role="radiogroup" aria-label="운영 모드">
          {MODES.map((m) => (
            <label key={m.id} className="check">
              <input type="radio" name="mode" checked={m.id === mode.id} onChange={() => setMode(m.id)} />
              <span>
                <b>{m.name}</b>
                <small>{m.desc}</small>
              </span>
            </label>
          ))}
        </div>
        <div className={urgent ? 'handover urgent' : 'handover'}>
          <p>
            권한대행 서열 {AIS.map((a, i) => <span key={a.id}>{i > 0 && ' → '}{a.id === head ? <b>{a.name}</b> : a.name}</span>)}. {live.duty ? `지금 총괄 비서실은 ${aiName(head)}입니다.` : '지금 총괄은 실시간 연결을 켜야 확인합니다.'} {live.on ? '연결한 AI의 신호로 자동으로 정합니다.' : '실시간 연결을 켜면 연결한 AI의 신호로 자동으로 정합니다.'} 연결하지 않은 AI의 토큰이 떨어진 것은 앱이 알 수 없으니, 떨어지면 위에서 모드를 바꾸고 다음 순서에 넘겨 주세요.
          </p>
          {DEPUTIES.map((d) => (
            <div key={d.id}>
              <button type="button" className={urgent && d.id === mode.head ? 'primary' : undefined} onClick={() => handOver(d)}>{d.name} 대행 넘기기</button>
              <External href={d.url} label={`${d.short} 열기`}>{d.short} 열기</External>
            </div>
          ))}
          <p className="note">지금 현황을 인수인계문으로 복사하고 그 AI를 새 탭으로 엽니다. 새 탭이 열리지 않으면 옆의 ‘열기’를 누르세요. 업무 지시와 공모전 이름이 그대로 들어가니 붙여넣은 뒤 보내기 전에 확인하세요.</p>
        </div>
        <div className="card plate">
          <AutoTriage {...props} />
        </div>
        <div className="card acting-board" role="group" aria-label="권한대행 서열과 자동 복귀">
          <h3>권한대행 서열과 자동 복귀</h3>
          <p><ActingNow state={state} live={live} now={now} /></p>
          <ActingRules />
          <PowerTable />
        </div>
        <div className="card acting-board" role="group" aria-label="비서 AI 5종 연동 현황">
          <h3>비서 AI 5종 연동 현황</h3>
          <ul className="orders five-ais" aria-label="비서 AI 5종">
            {AIS.map(({ id, title, rank }) => {
              const agent = live.agents.find((a) => a.id === id)
              const left = signalLeft(agent?.seen, now)
              return (
                <li key={id}>
                  <div>
                    <span className={id === head ? 'badge on' : 'badge'}>{rank}순위</span> <b>{title}</b>{' '}
                    <span className="badge">{id === 'pickle' ? '실시간 자동 연동' : '수동 연결 코드'}</span>
                    <small>
                      {agent
                        ? agent.seen
                          ? `${left! >= 0 ? `신호 유효 ${Math.ceil(left! / 60_000)}분 남음` : '신호 끊김'} · 마지막 접속 ${kstMinute(Date.parse(agent.seen))} KST`
                          : '연결 코드만 만듦 · 아직 접속 전'
                        : '연결 코드 미발급'}
                    </small>
                  </div>
                </li>
              )
            })}
            {MCP_AIS.map(({ id, title, note }) => {
              const agent = live.agents.find((a) => a.id === id)
              return (
                <li key={id}>
                  <div>
                    <span className="badge">MCP</span> <b>{title}</b>{' '}
                    <span className={agent?.seen ? 'badge on' : 'badge wait'}>{agent?.seen ? 'MCP 연결됨' : '연동 준비됨 (미연결)'}</span>
                    <small>{aiName(id)}: <NoteText note={note} /></small>
                  </div>
                </li>
              )
            })}
          </ul>
          <p className="note">
            어사이드·GPT 닷츠는 공용 원격 MCP 주소 <code>{location.origin}{MCP_PATH}</code>로 연결합니다. 연결되기 전에는 서열 3종의 총괄대행 순서에 끼어들지 않고, 연결 키와 절차는 실시간 현황의 ‘AI 연결’에 있습니다.
          </p>
        </div>
        <table className="sheet-table bounds">
          <tbody>
            {ACTING.map((a) => (
              <tr key={a.title}>
                <th scope="row">
                  {a.title}
                  <small>{a.note}</small>
                </th>
                <td>
                  <ul>
                    {a.items.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section aria-labelledby="assign-title">
        <div className="head">
          <h2 id="assign-title">AI 자동 배정표</h2>
          <p>명령창에 쓴 업무 지시를 낱말 규칙으로 나눠 담당과 도구를 붙입니다.</p>
        </div>
        <table className="sheet-table">
          <thead>
            <tr>
              <th scope="col">작업</th>
              <th scope="col">담당</th>
              <th scope="col">도구</th>
            </tr>
          </thead>
          <tbody>
            {UNITS.map((u) => (
              <tr key={u.id}>
                <th scope="row">{u.work}</th>
                <td>{u.name}{DIRECTS.some((d) => d.id === u.id) && '(직속)'}</td>
                <td>{u.tool}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </>
  )
}
