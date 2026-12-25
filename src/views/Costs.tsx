import type { ViewProps } from '../App'
import { COST, COST_CARDS, COST_CHECKS, MEASURED } from '../ops'
import { Bar } from './Projects'
import { Facts, Left, Orders, UnitHead } from './Unit'

export default function Costs({ state, now, instruct }: ViewProps) {
  return (
    <>
      <UnitHead id="cost" state={state} now={now}>
        <span className="badge">{MEASURED} 실측</span>
      </UnitHead>

      <article className="alert" aria-label="API 키 만료 경고">
        <h3>
          API 키 ‘{COST.key.name}’ {COST.key.until} 만료
        </h3>
        <Left at={COST.key.until} now={now} />
        <p>교체 시 대표 승인이 필요합니다.</p>
      </article>

      <div className="tools">
        {COST_CARDS.map((c) => (
          <article key={c.title} className="card cost" aria-label={c.title}>
            <h3>
              {c.title} {c.sub && <small>{c.sub}</small>}
              {c.badge && <span className="badge">{c.badge}</span>}
            </h3>
            {c.meters?.map((m) => (
              <div key={m.label} className={m.value >= 90 ? 'meter hot' : 'meter'}>
                <p>
                  {m.label} <b>{m.text}</b>
                </p>
                <Bar label={`${c.title} ${m.label}`} value={m.value} />
              </div>
            ))}
            <Facts rows={c.rows.map((r) => [r.term, <>{r.text} {r.at && <Left at={r.at} now={now} plain />}</>])} />
          </article>
        ))}
      </div>

      <section aria-labelledby="checks-title">
        <div className="head">
          <h2 id="checks-title">0원 방어 체크리스트</h2>
          <p>지시를 누르면 내용을 채운 명령창이 열립니다.</p>
        </div>
        <Orders label="0원 방어 체크리스트" items={COST_CHECKS} now={now} onOrder={({ name }) => instruct({ name, division: 'cost', text: `${name} ` })} />
      </section>
    </>
  )
}
