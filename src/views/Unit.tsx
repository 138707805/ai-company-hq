import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import type { ViewProps } from '../App'
import { LEADERS, UNITS, type LeaderId, type UnitId } from '../data'
import { UnitStaff } from '../OrgStaff'
import { focusSoon } from '../focus'
import { freshnessOf, measuredOf } from '../freshness'
import { divisionRoute, sameRoute } from '../history'
import { kstMinute } from '../logic'
import { NONE, formatAt, leftOf, reportOf, type Order, type Span } from '../ops'
import { isOpen, qaItems, qaWaiting, type QaItem } from '../qa'

/** 프로젝트 보드의 조직도에서 누른 파트. 그 부의 화면이 열리면서 이어받는다. */
let carried: string | null = null
export const carryPart = (part: string | null) => {
  carried = part
}
/** 고른 실무 파트. 화면 안에서만 기억하고 히스토리에는 남기지 않는다. 같은 파트를 다시 누르면 풀린다. */
export function usePart<P extends string>() {
  const [part, setPart] = useState<P | null>(carried as P | null)
  useEffect(() => carryPart(null), [])
  return [part, (next: P | null) => setPart((now) => (now === next ? null : next))] as const
}
interface Parts<P extends string> {
  part: P | null
  onPart: (part: P | null) => void
  /** 고른 파트에서만 보이는 내용. 조직도 바로 아래에 제목과 함께 놓인다. 따로 더할 것이 없으면 true, 제목도 필요 없으면 비운다. */
  panel?: ReactNode
}

/** 검수실의 반려와 통과를 맡은 부의 보고에 붙인다. */
function Verdicts({ id, state }: { id: LeaderId } & Pick<ViewProps, 'state'>) {
  const waiting = qaWaiting(state.qa, state.projects).map((i) => i.id)
  const items = qaItems(state.qa).filter((i) => i.division === id && (i.verdict === 'reject' || waiting.includes(i.id)))
  if (!items.length) return null
  return (
    <ul className="verdicts" aria-label="검수 결과">
      {items.map((i) => (
        <li key={i.id}>
          {i.name} <span className={i.verdict === 'reject' ? 'badge reject' : 'badge wait'}>{i.verdict === 'reject' ? `반려: ${i.reason}` : 'CEO 결재 승인 대기'}</span>
        </li>
      ))}
    </ul>
  )
}

/** 손으로 적은 값의 기준 날짜. 하루가 지나면 갱신이 필요하다고 알린다. */
export function Snapshot({ date, now }: { date: string; now: number }) {
  const { stale, label, ageMs } = freshnessOf(date, now)
  return (
    <span className="snapshot" role="group" aria-label={`데이터 기준 ${date}, 손으로 적은 값${stale ? `, ${Math.floor(ageMs / 86_400_000)}일 지나 ${label}` : ''}`}>
      <span className="badge">데이터 기준 <time dateTime={date}>{date}</time></span> {stale && <span className="badge wait">{label}</span>}
    </span>
  )
}
/** 서버에서 실제로 받은 값이라는 표시. 손으로 적은 값(Snapshot)과 섞지 않는다. */
export const Realtime = ({ live: { on, at, error } }: Pick<ViewProps, 'live'>) => (on && at && !error ? <span className="badge live-now">실시간</span> : null)

/** 부장이나 실장이 화면 맨 위에서 올리는 세 줄 보고. 부와 직속 실에서는 바로 아래에 안쪽 조직도가 붙고, 파트를 누르면 그 아래에 실무 패널이 열린다. */
export function Report<P extends string>({ id, state, now, part, onPart, panel }: { id: LeaderId } & Partial<Parts<P>> & Pick<ViewProps, 'state' | 'now'>) {
  const lines = reportOf(id, state, now)
  const { leader } = LEADERS.find((l) => l.id === id)!
  const unit = UNITS.find((u) => u.id === id)
  const title = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    title.current?.scrollIntoView?.({ block: 'nearest' }) // 좁은 화면에서는 패널이 화면 아래에 열린다.
  }, [part])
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
        <Verdicts id={id} state={state} />
        <small>
          기준 시각 {kstMinute(now)} KST · 현황과 실측 자료에서 자동 계산 <Snapshot date={measuredOf(id)} now={now} />
        </small>
      </section>
      {unit && (
        <ul className="tree" aria-label={`${unit.name} 조직도`}>
          <li>
            <div className="node">
              <b>{leader}</b>
            </div>
            <ul className="branches">
              {unit.parts.map((name) => (
                <li key={name}>
                  <button type="button" id={`part-${name}`} className="node" aria-pressed={part === name} onClick={() => onPart?.(name as string as P)}>
                    {name}
                  </button>
                </li>
              ))}
            </ul>
          </li>
        </ul>
      )}
      {part && panel && (
        <section className="panel" aria-labelledby="panel-title">
          <div className="head">
            <h2 id="panel-title" ref={title}>{part} 실무 패널</h2>
            <button
              type="button"
              onClick={() => {
                onPart?.(null)
                focusSoon(`part-${part}`)
              }}
            >
              전체 보기
            </button>
          </div>
          {panel}
        </section>
      )}
    </>
  )
}

/** 부 이름과 한 줄 미션, 산하 팀·담당 AI, 그 아래 요약 보고 */
export function UnitHead<P extends string>({ id, children, ...props }: { id: UnitId; children?: ReactNode } & Parts<P> & Pick<ViewProps, 'state' | 'now' | 'live' | 'kv'>) {
  const unit = UNITS.find((u) => u.id === id)!
  return (
    <>
      <div className="head">
        <h2>{unit.name}</h2>
        {children}
        <p>{unit.role}</p>
        <UnitStaff id={id} agents={props.live.agents} kv={props.kv} />
      </div>
      <Report id={id} {...props} />
    </>
  )
}

/** 결과물을 검수실에 넘기는 버튼. 이미 큐에 있으면 다시 넣지 않고 검수실로 가는 링크가 되며, 반려된 것은 다시 넘길 수 있다. */
export function QaRequest({ item, name = item.name, state, link, requestQa }: { item: QaItem; name?: string } & Pick<ViewProps, 'state' | 'link' | 'requestQa'>) {
  const id = useId()
  const queued = qaItems(state.qa).find((i) => i.id === item.id || (item.linkedProject && i.linkedProject === item.linkedProject))
  if (!queued || queued.verdict === 'reject')
    return (
      <button
        type="button"
        className="qa-request"
        aria-label={`${name} 검수 요청`}
        onClick={() => {
          requestQa(queued ?? item)
          focusSoon(id)
        }}
      >
        검수 요청
      </button>
    )
  const text = isOpen(queued) ? '검수 요청됨' : '검수 통과'
  return (
    <a id={id} className="live qa-request" {...link({ tab: 'qa' })} aria-label={`${name} ${text}, 검수실 열기`}>
      {text}
    </a>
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

/** 직속 실과 부 열한 곳으로 가는 ‘부 이동’ 줄. 2.3.1부터는 탭바·업무 칩·더보기 시트가 대신해 CSS로 숨겨 둔다. */
export const UnitNav = ({ route, link }: Pick<ViewProps, 'route' | 'link'>) => (
  <ul className="units" aria-label="부 이동">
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
