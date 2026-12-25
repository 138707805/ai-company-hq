import type { ViewProps } from '../App'
import { DIVISIONS, SECRETARIAT, SECURITY_DIRECT, UNITS, type UnitId } from '../data'
import { divisionRoute } from '../history'
import { unitMetrics } from '../ops'
import { ActingSwitch } from './Unit'

export default function Org({ state, update, announce, now, link }: ViewProps) {
  const metrics = unitMetrics(state, now)

  const node = (id: UnitId) => {
    const unit = UNITS.find((u) => u.id === id)!
    return (
      <article className="node division" aria-label={unit.name}>
        <h3>{unit.name}</h3>
        {id === 'security' && (
          <p className="badges">
            <span className="badge">총괄 비서실 직속</span> <span className="badge">CISO 게이트키퍼</span>
          </p>
        )}
        <p className="leader">{unit.leader}</p>
        <p>{unit.role}</p>
        {metrics[id].length > 0 && (
          <p className="figures">
            {metrics[id].map((m) => (
              <span key={m.label}>{`${m.label} ${m.value}${m.unit ?? ''}`}</span>
            ))}
          </p>
        )}
        <a className="cover" {...link(divisionRoute(id))} aria-label={`${unit.name}, ${unit.leader} 화면 열기`} />
      </article>
    )
  }

  return (
    <>
      <div className="head">
        <h2>조직도</h2>
        <p>칸을 누르면 그 본부 화면이 열리고, 맨 위에서 본부장이나 센터장의 요약 보고를 봅니다.</p>
      </div>
      <ul className="org chart">
        <li>
          <div className="node">
            <h3>CEO (범용)</h3>
            <p>방향을 정하고 최종 승인합니다</p>
          </div>
          <ul>
            <li className="branch">
              <article className="node division" aria-label={SECRETARIAT.name}>
                <h3>{SECRETARIAT.name}</h3>
                <p className="leader">비서 · {SECRETARIAT.leader}</p>
                <p>{SECRETARIAT.role}</p>
                <a className="cover" {...link({ tab: 'overview' })} aria-label={`${SECRETARIAT.name}, 개요 화면 열기`} />
                <ActingSwitch state={state} update={update} announce={announce} />
              </article>
              <ul className="direct">
                <li className="branch">{node(SECURITY_DIRECT.id)}</li>
              </ul>
              <ul className="divisions">
                {DIVISIONS.map((d) => (
                  <li key={d.id} className={metrics[d.id].some((m) => m.wait) ? 'branch waiting' : 'branch'}>
                    {node(d.id)}
                  </li>
                ))}
              </ul>
            </li>
          </ul>
        </li>
      </ul>
    </>
  )
}
