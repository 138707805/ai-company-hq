import { useState } from 'react'
import type { ViewProps } from '../App'
import { CALENDAR_TEAM, type PartOf } from '../data'
import { kstDate } from '../logic'
import { SHIFT_LABEL, agenda, coversDate, formatAt, shiftCycle, upcoming, type Shift } from '../ops'
import { AUTOMATIONS } from '../parts'
import { Orders, UnitHead, When, usePart } from './Unit'

const WEEK = ['월', '화', '수', '목', '금', '토', '일']

export default function Schedule({ state, now, check, instruct }: ViewProps) {
  const [part, setPart] = usePart<PartOf<'schedule'>>()
  const [offset, setOffset] = useState(0)
  const items = agenda(state, now)
  const open = upcoming(items)
  const today = kstDate(now)
  const cycle = shiftCycle(today, offset)
  const weeks = [0, 7, 14, 21].map((i) => cycle.slice(i, i + 7))

  const plans = (
    <section aria-labelledby="plans-title">
      <div className="head">
        <h2 id="plans-title">핵심 일정</h2>
        <p>
          가까운 순서입니다. 남은 일정 <b>{open.length}</b>건, 야간근무 겹침 <b>{open.filter((i) => i.clash).length}</b>건. 공모전 마감은 공모전 화면과 함께 바뀝니다.
        </p>
      </div>
      <ul className="contests plans">
        {(part === '마감 D-Day' ? open : items).map((i) => (
          <li key={i.id} className={`card contest plan ${i.done ? 'finished' : i.left.tone}`}>
            <div className="contest-body">
              <span className={`badge dday ${i.done ? 'past' : i.left.tone}`}>{i.done ? '완료' : i.left.label}</span>
              <div>
                <h3>{i.name}</h3>
                {i.clash && <span className="badge warn">{i.clash}</span>}
                {i.note && <span className={i.note === '승인 필요' ? 'badge wait' : 'badge'}>{i.note}</span>}
                <When at={i.at} end={i.end} />
              </div>
            </div>
            <div className="contest-actions">
              <label className="check">
                <input type="checkbox" checked={i.done} aria-label={`${i.name} 완료 체크`} onChange={() => check(i)} />
                완료 체크
              </label>
              <button type="button" aria-label={`${i.name} 일정 지시`} aria-haspopup="dialog" onClick={() => instruct({ name: i.name, division: 'schedule', text: `${i.at.slice(0, 10)} ${i.name} 준비 ` })}>
                일정 지시
              </button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
  const shifts = (
    <section aria-labelledby="shifts-title">
      <div className="head">
        <h2 id="shifts-title">28일 교대근무</h2>
        <p>
          {formatAt(cycle[0].date)} ~ {formatAt(cycle.at(-1)!.date)}. 주간 7일 뒤 야간 1일과 비번 2일을 되풀이합니다.
        </p>
        <div className="pager">
          <button type="button" onClick={() => setOffset(offset - 1)}>이전 4주</button>
          <button type="button" disabled={!offset} onClick={() => setOffset(0)}>이번 4주</button>
          <button type="button" onClick={() => setOffset(offset + 1)}>다음 4주</button>
        </div>
      </div>
      <ul className="legend" aria-label="근무 표시">
        {(Object.keys(SHIFT_LABEL) as Shift[]).map((s) => (
          <li key={s}><span className={`shift ${s}`}>{SHIFT_LABEL[s]}</span></li>
        ))}
        <li><i className="mark" />일정</li>
        <li><i className="mark hot" />야간근무 겹침</li>
      </ul>
      <table className="shifts">
        <caption className="sr">날짜별 근무와 일정</caption>
        <thead>
          <tr>
            {WEEK.map((d) => (
              <th key={d} scope="col">{d}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {weeks.map((week) => (
            <tr key={week[0].date}>
              {week.map(({ date, shift }) => {
                const [, month, day] = date.split('-').map(Number)
                const plans = items.filter((i) => !i.done && coversDate(i, date))
                return (
                  <td key={date} className={`shift ${shift}`} aria-current={date === today ? 'date' : undefined}>
                    <time dateTime={date}>{date === cycle[0].date || day === 1 ? `${month}/${day}` : day}</time>
                    <span>{date === today && <b>오늘 </b>}{SHIFT_LABEL[shift]}</span>
                    {plans.length > 0 && (
                      <span className="marks">
                        {plans.map((p) => (
                          <span key={p.id} aria-hidden="true">
                            <i className={p.clash ? 'mark hot' : 'mark'} />
                            <small>{p.short ?? p.name}</small>
                          </span>
                        ))}
                        <span className="sr">{plans.map((p) => p.name).join(', ')}</span>
                      </span>
                    )}
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )

  return (
    <>
      <UnitHead
        id="schedule"
        state={state}
        now={now}
        part={part}
        onPart={setPart}
        panel={
          part !== '자동 알림' || (
            <>
              <p className="note">등록해 둔 자동 예약 {AUTOMATIONS.length}건입니다. 이 화면은 목록만 보여 주고 실행하지는 않습니다.</p>
              <Orders label="자동 예약" items={AUTOMATIONS} now={now} onOrder={({ name }) => instruct({ name, division: 'schedule', text: `자동 예약 ‘${name}’ ` })} />
            </>
          )
        }
      >
        <span className="badge">산하 {CALENDAR_TEAM.name}</span> <span className="badge">{CALENDAR_TEAM.tool}</span>
      </UnitHead>
      {part === '캘린더·교대' && shifts}
      {part !== '자동 알림' && plans}
      {!part && shifts}
    </>
  )
}
