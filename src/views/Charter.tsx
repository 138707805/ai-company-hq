import { BRIDGE, SEALED } from '../agents'
import type { ViewProps } from '../App'
import { CHECKLIST, DAILY, LAW10, LAWS, RULES, WEEKLY } from '../data'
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
      <ol className="laws" start={RULES_FROM} aria-label="운영 원칙(제7~10조)">
        {RULES.map((rule, i) => (
          <li key={rule.title} className="card">
            <h3>
              제{RULES_FROM + i}조 {rule.title}
            </h3>
            <p>{rule.body}</p>
          </li>
        ))}
      </ol>
      <ol className="laws" start={LAW10.no} aria-label={`제${LAW10.no}조 ${LAW10.title}`}>
        <li className="card law10" aria-label={`제${LAW10.no}조 ${LAW10.title}`}>
          <h3>
            제{LAW10.no}조 {LAW10.title}
          </h3>
          <div className="law10-body">
            <p>
              <span className="badge">독립 검수 게이트</span> <b>{LAW10.gate}</b>
            </p>
            <p>{LAW10.purpose}</p>
            {LAW10.sections.map((section) => (
              <section key={section.title} aria-label={section.title}>
                <h4>{section.title}</h4>
                {'items' in section ? (
                  <ul>
                    {section.items.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                ) : (
                  <dl>
                    <div>
                      <dt>금지</dt>
                      <dd>
                        <ul>
                          {section.ban.map((item) => (
                            <li key={item}>{item}</li>
                          ))}
                        </ul>
                      </dd>
                    </div>
                    <div>
                      <dt>필수</dt>
                      <dd>
                        <ul>
                          {section.need.map((item) => (
                            <li key={item}>{item}</li>
                          ))}
                        </ul>
                      </dd>
                    </div>
                    {'honest' in section && (
                      <div>
                        <dt>정직 원칙</dt>
                        <dd>{section.honest}</dd>
                      </div>
                    )}
                  </dl>
                )}
              </section>
            ))}
          </div>
        </li>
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
