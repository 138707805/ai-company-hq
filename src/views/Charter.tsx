import { BRIDGE, SEALED } from '../agents'
import type { ViewProps } from '../App'
import { CHECKLIST, DAILY, LAWS, RULES, WEEKLY } from '../data'
import { checkedToday, kstDate, toggle } from '../logic'
import { ActingRules } from './Acting'
import DispatchTable from './Dispatch'

const Routine = ({ title, rows }: { title: string; rows: typeof DAILY }) => (
  <section className="card routine" aria-label={title}>
    <h3>{title}</h3>
    <dl>
      {rows.map((r) => (
        <div key={r.title}>
          <dt>{r.time}</dt>
          <dd>
            <b>{r.title}</b>
            {r.body}
          </dd>
        </div>
      ))}
    </dl>
  </section>
)

/** 1~5조는 LAWS, 6조는 권한대행 서열이다. */
const RULES_FROM = 7

export default function Charter({ state, update, now }: ViewProps) {
  const today = kstDate(now)
  const checked = checkedToday(state.checklist, today)
  const doneCount = CHECKLIST.filter((c) => checked.includes(c.id)).length

  return (
    <>
      <div className="head">
        <h2>5대 절대 헌법</h2>
        <p>모든 본부가 같은 기준으로 일합니다.</p>
      </div>
      <ol className="laws">
        {LAWS.map((law, i) => (
          <li key={law.title} className="card">
            <h3>
              제{i + 1}조 {law.title}
            </h3>
            <p>{law.body}</p>
            {law.exception && (
              <p>
                <b>예외</b> {law.exception}
              </p>
            )}
          </li>
        ))}
      </ol>
      <section className="card acting-board" aria-labelledby="acting-rules-title">
        <h3 id="acting-rules-title">권한대행 서열과 자동 복귀</h3>
        <p><span className="badge">제6조</span> 총괄 비서실을 맡는 순서입니다.</p>
        <ActingRules />
        <p><b>공통 브릿지</b> 연결한 AI 셋은 같은 통로에서 {BRIDGE.join(', ')}을 똑같이 할 수 있습니다. {SEALED.join(', ')}는 통로에 없습니다.</p>
      </section>
      <ol className="laws" start={RULES_FROM}>
        {RULES.map((rule, i) => (
          <li key={rule.title} className="card">
            <h3>
              제{RULES_FROM + i}조 {rule.title}
            </h3>
            <p>{rule.body}</p>
          </li>
        ))}
      </ol>
      <DispatchTable title="업무 분배 매트릭스" />

      <div className="head">
        <h2>운영 루틴(SOP)</h2>
        <p>체크리스트는 한국 시간 자정에 새로 시작합니다.</p>
      </div>
      <div className="sop">
        <section className="card" aria-label="오늘의 운영 체크리스트">
          <h3>
            오늘의 운영 체크리스트 <span>{doneCount}/{CHECKLIST.length}</span>
          </h3>
          <p>
            <time dateTime={today}>{today.replaceAll('-', '.')}</time>
          </p>
          <ul className="checklist">
            {CHECKLIST.map((c) => (
              <li key={c.id}>
                <label className="check">
                  <input type="checkbox" checked={checked.includes(c.id)} onChange={() => update('checklist', { date: today, done: toggle(checked, c.id) })} />
                  <span>{c.label}</span>
                </label>
              </li>
            ))}
          </ul>
        </section>
        <Routine title="일일 루틴" rows={DAILY} />
        <Routine title="주간 점검" rows={WEEKLY} />
      </div>
    </>
  )
}
