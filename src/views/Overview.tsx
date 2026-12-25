import type { ViewProps } from '../App'
import { DIVISIONS, STATUS_LABEL } from '../data'
import { countDueSoon, mergeProjects } from '../logic'

export default function Overview({ state, now }: ViewProps) {
  const projects = mergeProjects(state.projects)
  const count = (status: string) => projects.filter((p) => p.status === status).length
  const kpis = [
    { label: STATUS_LABEL.active, value: count('active'), unit: '개 프로젝트', tone: 'active' },
    { label: STATUS_LABEL.review, value: count('review'), unit: '개 프로젝트', tone: 'review' },
    { label: 'D-7 이내 마감', value: countDueSoon(state.contests, now), unit: '개 공모전', tone: 'due' },
    { label: STATUS_LABEL.done, value: count('done'), unit: '개 프로젝트', tone: 'done' },
  ]

  return (
    <>
      <div className="head">
        <h2>개요</h2>
        <p>금색 선은 대표의 검수·승인을 기다리는 본부로 이어집니다.</p>
      </div>
      <dl className="kpis" aria-label="핵심 지표">
        {kpis.map((k) => (
          <div key={k.label} className={k.value ? `kpi ${k.tone}` : 'kpi'}>
            <dt>{k.label}</dt>
            <dd>
              <strong>{k.value}</strong>
              {k.unit}
            </dd>
          </div>
        ))}
      </dl>

      <section aria-labelledby="org-title">
        <h3 id="org-title" className="sr">조직도</h3>
        <ul className="org">
          <li>
            <div className="node ceo">
              <span aria-hidden="true">👔</span>
              <div>
                <h4>CEO(대표)</h4>
                <p>방향을 정하고 최종 승인합니다</p>
              </div>
            </div>
            <ul>
              <li className="branch">
                <div className="node">
                  <span aria-hidden="true">🗂️</span>
                  <div>
                    <h4>총괄 비서실</h4>
                    <p>검수·머지·배포와 브리핑을 맡습니다</p>
                  </div>
                </div>
                <ul className="divisions">
                  {DIVISIONS.map((d) => {
                    const own = projects.filter((p) => p.division === d.id)
                    const waiting = own.filter((p) => p.status === 'review').length
                    return (
                      <li key={d.id} className={waiting ? 'branch waiting' : 'branch'}>
                        <article className="node division">
                          <h4>
                            <span aria-hidden="true">{d.icon}</span> {d.name}
                          </h4>
                          {'lead' in d && <p className="lead">{d.lead}</p>}
                          <p>{d.role}</p>
                          <ul className="tags" aria-label="담당 영역">
                            {d.areas.map((a) => (
                              <li key={a}>{a}</li>
                            ))}
                          </ul>
                          <p className="counts">
                            <span>
                              활성 프로젝트 <b>{own.filter((p) => p.status !== 'done').length}</b>
                            </span>
                            {waiting > 0 && (
                              <span className="wait">
                                승인 대기 <b>{waiting}</b>
                              </span>
                            )}
                          </p>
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
    </>
  )
}
