import type { ReactNode } from 'react'
import type { ViewProps } from '../App'
import { LEADERS, UNITS, type LeaderId, type UnitId } from '../data'
import { divisionRoute, sameRoute } from '../history'
import { kstMinute } from '../logic'
import { MEASURED, NONE, formatAt, leftOf, reportOf, type Order, type Span } from '../ops'

/** 본부장이나 센터장이 화면 맨 위에서 올리는 세 줄 보고. 본부와 센터에서는 바로 아래에 안쪽 조직도가 붙는다. */
export function Report({ id, state, now }: { id: LeaderId } & Pick<ViewProps, 'state' | 'now'>) {
  const lines = reportOf(id, state, now)
  const { leader } = LEADERS.find((l) => l.id === id)!
  const unit = UNITS.find((u) => u.id === id)
  return (
    <>
      <section className={lines[2].text === NONE ? 'report' : 'report asking'} aria-labelledby="report-title">
        <h3 id="report-title">{leader} 요약 보고</h3>
        <dl>
          {lines.map(({ label, text }) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{text}</dd>
            </div>
          ))}
        </dl>
        <small>
          기준 시각 {kstMinute(now)} KST · 현황과 실측 자료에서 자동 계산(실측 {MEASURED})
        </small>
      </section>
      {unit && (
        <ul className="tree" aria-label={`${unit.name} 조직도`}>
          <li>
            <div className="node">
              <b>{leader}</b>
            </div>
            <ul className="branches">
              {unit.parts.map((part) => (
                <li key={part}>
                  <div className="node">{part}</div>
                </li>
              ))}
            </ul>
          </li>
        </ul>
      )}
    </>
  )
}

/** 본부 이름과 한 줄 미션, 그 아래 요약 보고 */
export function UnitHead({ id, children, ...props }: { id: UnitId; children?: ReactNode } & Pick<ViewProps, 'state' | 'now'>) {
  const unit = UNITS.find((u) => u.id === id)!
  return (
    <>
      <div className="head">
        <h2>{unit.name}</h2>
        {children}
        <p>{unit.role}</p>
      </div>
      <Report id={id} {...props} />
    </>
  )
}

/** 권한대행 모드 스위치. 개요와 조직도가 같은 값을 켜고 끈다. */
export function ActingSwitch({ state, update, announce }: Pick<ViewProps, 'state' | 'update' | 'announce'>) {
  const acting = state.acting ?? false
  return (
    <button
      type="button"
      role="switch"
      aria-checked={acting}
      className={acting ? 'primary' : undefined}
      onClick={() => update('acting', !acting) && announce(`권한대행 모드를 ${acting ? '껐습니다' : '켰습니다'}.`)}
    >
      권한대행 모드 {acting ? 'ON' : 'OFF'}
    </button>
  )
}

/** 좁은 화면의 ‘본부 이동’. 하단 탭바에 없는 본부까지 어느 화면에서든 한 번에 간다. */
export const UnitNav = ({ route, link }: Pick<ViewProps, 'route' | 'link'>) => (
  <ul className="units" aria-label="본부 이동">
    {UNITS.map((u) => {
      const to = divisionRoute(u.id)
      return (
        <li key={u.id}>
          <a {...link(to)} aria-label={u.name} aria-current={sameRoute(to, route) ? 'page' : undefined}>
            {u.short}
          </a>
        </li>
      )
    })}
  </ul>
)

export function Left({ at, end, now, plain }: Span & { now: number; /** 리셋처럼 챙길 일이 아닌 날짜 */ plain?: boolean }) {
  const { left } = leftOf({ at, end }, now)
  return <span className={`badge dday ${plain && left.tone !== 'past' ? '' : left.tone}`}>{left.label}</span>
}

export const When = ({ at, end }: Span) => (
  <span className="when">
    <time dateTime={at.length === 10 ? at : `${at}+09:00`}>{formatAt(at)}</time>
    {end && (
      <>
        {' ~ '}
        <time dateTime={end.length === 10 ? end : `${end}+09:00`}>{formatAt(end)}</time>
      </>
    )}
  </span>
)

export const Facts = ({ rows }: { rows: readonly (readonly [term: string, detail: ReactNode])[] }) => (
  <dl className="facts">
    {rows.map(([term, detail]) => (
      <div key={term}>
        <dt>{term}</dt>
        <dd>{detail}</dd>
      </div>
    ))}
  </dl>
)

/** 한 줄마다 D-day와 [지시]가 붙는 목록. onOrder가 없으면 버튼도 없다. */
export const Orders = ({ label, items, now, onOrder }: { label: string; items: Order[]; now: number; onOrder?: (order: Order) => void }) => (
  <ul className="orders" aria-label={label}>
    {items.map((o) => (
      <li key={o.name}>
        <div>
          <b>{o.name}</b> {o.at && <Left at={o.at} end={o.end} now={now} />}
          {o.note && <small>{o.note}</small>}
        </div>
        {onOrder && (
          <button type="button" aria-label={`${o.name} 지시`} aria-haspopup="dialog" onClick={() => onOrder(o)}>
            지시
          </button>
        )}
      </li>
    ))}
  </ul>
)
