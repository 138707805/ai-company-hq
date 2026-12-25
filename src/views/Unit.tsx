import type { ReactNode } from 'react'
import type { ViewProps } from '../App'
import { UNITS, type UnitId } from '../data'
import { divisionRoute, sameRoute } from '../history'
import { formatAt, leftOf, type Order, type Span } from '../ops'

/** 본부 이름과 한 줄 미션 */
export function UnitHead({ id, children }: { id: UnitId; children?: ReactNode }) {
  const unit = UNITS.find((u) => u.id === id)!
  return (
    <div className="head">
      <h2>{unit.name}</h2>
      {children}
      <p>{unit.role}</p>
    </div>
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
