import type { ViewProps } from '../App'
import { ACTING, DIVISIONS, MODES, SECURITY_DIRECT, STATUS_LABEL, UNITS, modeOf } from '../data'
import { DUET, copyPlain, handover } from '../handover'
import { divisionRoute, type Route } from '../history'
import { countDueSoon, mergeProjects } from '../logic'
import { External } from './Projects'

const PLACE: Partial<Record<Route['tab'], string>> = { projects: '프로젝트 보드', contests: '공모전 화면', video: '영상 제작 파이프라인', security: '보안센터 화면' }

export default function Overview({ state, update, announce, now, link, setMode }: ViewProps) {
  const acting = state.acting ?? false
  const mode = modeOf(state.mode)
  const urgent = mode.id === 'duet'
  const projects = mergeProjects(state.projects)
  const count = (status: string) => projects.filter((p) => p.status === status).length
  const kpis: { label: string; value: number; unit: string; tone: string; to: Route }[] = [
    { label: STATUS_LABEL.active, value: count('active'), unit: '개 프로젝트', tone: 'active', to: { tab: 'projects', status: 'active' } },
    { label: STATUS_LABEL.review, value: count('review'), unit: '개 프로젝트', tone: 'review', to: { tab: 'projects', status: 'review' } },
    { label: 'D-7 이내 마감', value: countDueSoon(state.contests, now), unit: '개 공모전', tone: 'due', to: { tab: 'contests' } },
    { label: STATUS_LABEL.done, value: count('done'), unit: '개 프로젝트', tone: 'done', to: { tab: 'projects', status: 'done' } },
  ]
  /** 카드 전체를 덮는 링크. 카드 안의 제목과 목록 구조는 그대로 둔다. */
  const cover = (name: string, to: Route) => <a className="cover" {...link(to)} aria-label={`${name}, ${PLACE[to.tab]}에서 보기`} />

  async function handOver() {
    const copying = copyPlain(handover(state, Date.now()))
    open(DUET, '_blank', 'noopener,noreferrer') // noopener면 늘 null이라 막혔는지 알 수 없다. 그래서 옆에 링크를 항상 둔다.
    if (await copying) announce('인수인계문을 클립보드에 복사했어요. 듀엣에 붙여넣으세요')
    else announce('인수인계문을 복사하지 못했어요. 브라우저의 클립보드 권한을 확인하고 다시 눌러 주세요', true)
  }

  return (
    <>
      <div className="head">
        <h2>개요</h2>
        <p>붉은 선은 대표의 검수·승인을 기다리는 본부로 이어집니다.</p>
        <p className={`badge mode-on ${urgent ? 'wait' : ''}`}>{mode.name}</p>
        {acting && <p className="badge wait acting-on">권한대행 모드 ON</p>}
      </div>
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

      <section aria-labelledby="org-title">
        <h3 id="org-title" className="sr">조직도</h3>
        <ul className="org">
          <li>
            <div className="node">
              <h4>CEO(대표)</h4>
              <p>방향을 정하고 최종 승인합니다</p>
            </div>
            <ul>
              <li className="branch">
                <div className="node">
                  <h4>총괄 비서실</h4>
                  <p>검수·머지·배포와 브리핑을 맡습니다</p>
                </div>
                <ul className="direct">
                  <li className="branch">
                    <article className="node division">
                      <div className="unit-title">
                        <h4>{SECURITY_DIRECT.name}</h4>
                        <span className="badge">총괄 비서실 직속</span>
                      </div>
                      <p>{SECURITY_DIRECT.role}</p>
                      <ul className="tags" aria-label="담당 영역">
                        {SECURITY_DIRECT.areas.map((a) => (
                          <li key={a}>{a}</li>
                        ))}
                      </ul>
                      {cover(SECURITY_DIRECT.name, divisionRoute(SECURITY_DIRECT.id))}
                    </article>
                  </li>
                </ul>
                <ul className="divisions">
                  {DIVISIONS.map((d) => {
                    const own = projects.filter((p) => p.division === d.id)
                    const waiting = own.filter((p) => p.status === 'review').length
                    return (
                      <li key={d.id} className={waiting ? 'branch waiting' : 'branch'}>
                        <article className="node division">
                          <h4>{d.name}</h4>
                          <p>{d.role}</p>
                          <ul className="tags" aria-label="담당 영역">
                            {d.areas.map((a) => (
                              <li key={a}>{a}</li>
                            ))}
                          </ul>
                          {'lead' in d && <p className="lead">{d.lead}</p>}
                          <p className="counts">
                            <span>
                              활성 프로젝트 <b>{own.filter((p) => p.status !== 'done').length}</b>
                            </span>
                            {waiting > 0 && (
                              <span className="badge wait">
                                승인 대기 <b>{waiting}</b>
                              </span>
                            )}
                          </p>
                          {cover(d.name, divisionRoute(d.id))}
                        </article>
                      </li>
                    )
                  })}
                </ul>
              </li>
            </ul>
          </li>
        </ul>
      </section>

      <section aria-labelledby="acting-title">
        <div className="head">
          <h2 id="acting-title">권한대행 보드</h2>
          <p>대표가 자리를 비운 동안 총괄 비서실이 지킬 경계입니다. 화면 표시와 안내만 바뀌고, 이 앱이 대신 실행하는 일은 없습니다.</p>
          <button
            type="button"
            role="switch"
            aria-checked={acting}
            className={acting ? 'primary' : undefined}
            onClick={() => update('acting', !acting) && announce(`권한대행 모드를 ${acting ? '껐습니다' : '켰습니다'}.`)}
          >
            권한대행 모드 {acting ? 'ON' : 'OFF'}
          </button>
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
          <button type="button" className={urgent ? 'primary' : undefined} onClick={handOver}>클로드 듀엣 대행 넘기기</button>
          <External href={DUET} label="듀엣 열기">듀엣 열기</External>
          <p className="note">지금 현황을 인수인계문으로 복사하고 클로드 듀엣을 새 탭으로 엽니다. 새 탭이 열리지 않으면 ‘듀엣 열기’를 누르세요. 업무 지시와 공모전 이름이 그대로 들어가니 붙여넣은 뒤 보내기 전에 확인하세요.</p>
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
                <td>{u.name}{u.id === SECURITY_DIRECT.id && '(직속)'}</td>
                <td>{u.tool}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </>
  )
}
