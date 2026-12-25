import type { ViewProps } from '../App'
import { DIVISIONS, STATUS_LABEL } from '../data'
import { divisionRoute, type Route } from '../history'
import { countDueSoon, mergeProjects } from '../logic'

const PLACE: Partial<Record<Route['tab'], string>> = { projects: '프로젝트 보드', contests: '공모전 D-day', video: '영상 제작 파이프라인' }

export default function Overview({ state, now, link }: ViewProps) {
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

  return (
    <>
      <div className="head">
        <h2>개요</h2>
        <p>붉은 선은 대표의 검수·승인을 기다리는 본부로 이어집니다.</p>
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
    </>
  )
}
