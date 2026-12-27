import type { ViewProps } from '../App'
import type { PartOf } from '../data'
import { COST_CARDS, COST_CHECKS, MEASURED } from '../ops'
import { EXPIRIES } from '../parts'
import { Meter } from './Projects'
import { Facts, Left, Orders, UnitHead, usePart } from './Unit'

export default function Costs({ state, now, instruct, live, kv }: ViewProps) {
  const [part, setPart] = usePart<PartOf<'cost'>>()
  const keys = state.personal?.keys ?? []
  const key = keys.find((k) => k.at)
  return (
    <>
      <UnitHead
        id="cost"
        state={state}
        now={now}
        live={live}
        kv={kv}
        part={part}
        onPart={setPart}
        panel={part !== 'Claude/API' || <Orders label="만료 경보" items={[...keys, ...EXPIRIES]} now={now} onOrder={({ name }) => instruct({ name, division: 'cost', text: `${name} 만료 전 ` })} />}
      >
        <span className="badge">{MEASURED} 기준</span>
      </UnitHead>

      {!part && key && (
        <article className="alert" aria-label="API 키 만료 경고">
          <h3>
            ‘{key.name}’ {key.at} 만료
          </h3>
          <Left at={key.at!} now={now} />
          <p>교체 시 대표 승인이 필요합니다.</p>
        </article>
      )}

      <div className="tools">
        {COST_CARDS.filter((c) => !part || c.part === part).map((c) => (
          <article key={c.title} className="card cost" aria-label={c.title}>
            <h3>
              {c.title} {c.sub && <small>{c.sub}</small>}
              {c.badge && <span className="badge">{c.badge}</span>}
            </h3>
            {c.meters?.map((m) => (
              <Meter key={m.label} of={c.title} label={m.label} value={m.value} text={m.text} />
            ))}
            <Facts rows={c.rows.map((r) => [r.term, <>{r.text} {r.at && <Left at={r.at} now={now} plain />}</>])} />
          </article>
        ))}
      </div>
      <p className="note cost-note">2026-12-27 04:07에 새로 확인한 값은 Claude Code 주간 사용률이고, 나머지 비용은 다시 확인하지 못한 2026-12-25 실측값입니다.</p>

      <section aria-labelledby="checks-title">
        <div className="head">
          <h2 id="checks-title">0원 방어 체크리스트</h2>
          <p>지시를 누르면 내용을 채운 명령창이 열립니다.</p>
        </div>
        <Orders label="0원 방어 체크리스트" items={COST_CHECKS.filter((c) => !part || !c.part || c.part === part)} now={now} onOrder={({ name }) => instruct({ name, division: 'cost', text: `${name} ` })} />
      </section>
    </>
  )
}
