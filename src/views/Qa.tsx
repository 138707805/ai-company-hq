import { useRef, useState, type FormEvent, type ReactNode } from 'react'
import type { ViewProps } from '../App'
import { ESTIMATE, awardsOf, rangeText, type Award } from '../award'
import { divisionName } from '../commands'
import { QA_DIRECT, STATUS_LABEL, type PartOf } from '../data'
import { focusSoon } from '../focus'
import { divisionRoute } from '../history'
import { cleanText, kstMinute, mergeContests, mergeProjects, toggle } from '../logic'
import { gateFor } from '../gates'
import GateBadges from '../GateBadges'
import { useBackClose } from '../navigation'
import { CARRIED } from '../ops'
import { CHECKER, LISTEN_BADGE, MAX_REASON, QA_GATES, REJECT_PRESETS, UNMEASURED, checkGate, gateCount, isCleared, isOpen, qaItems, qaLog, qaWaiting, type QaEntry, type Verdict } from '../qa'
import { RELAY, linkedQa, qaItemOf, relayOf } from '../relay'
import { RangeBar, Tier } from './Award'
import { Bar, Chips } from './Projects'
import RelayBar, { AutoRelaySwitch } from './Relay'
import { Facts, Left, QaRequest, UnitHead, When, usePart } from './Unit'

/** 검수 큐의 필터. null은 전체다. */
const FILTERS: [id: 'open' | Verdict | null, name: string][] = [['open', '대기'], ['pass', '통과'], ['reject', '반려'], [null, '전체']]
/** 체크하지 않은 게이트의 근거 앞에 붙이는 말 */
const LEFT = { ok: '확인 해제', part: '부분 확인', wait: '대기' }

const verdictOf = ({ verdict, reason }: QaEntry) => (verdict === 'pass' ? '통과' : `반려: ${reason}`)
const judgedKst = ({ judgedAt }: QaEntry) => `${kstMinute(Date.parse(judgedAt!))} KST`

/** 반려 사유. 앞의 세 칩은 누르면 바로 반려한다. 직접 쓸 때 비우거나 공백만 넣으면 브라우저가 막는다. */
function RejectForm({ name, onSave, onCancel }: { name: string; onSave: (reason: string) => void; onCancel: () => void }) {
  useBackClose(onCancel)
  const input = useRef<HTMLInputElement>(null)
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const reason = cleanText(new FormData(event.currentTarget).get('reason'), MAX_REASON)
    if (reason) onSave(reason)
  }
  return (
    <form className="reject-form" onSubmit={submit} aria-label={`${name} 반려`}>
      <div className="presets" role="group" aria-label="자주 쓰는 사유">
        {REJECT_PRESETS.map((reason) => (
          <button key={reason} type="button" onClick={() => onSave(reason)}>{reason}</button>
        ))}
        <button type="button" onClick={() => input.current?.focus()}>직접 입력</button>
      </div>
      <label>
        반려 사유(필수, {MAX_REASON}자까지)
        <input ref={input} name="reason" required maxLength={MAX_REASON} pattern=".*\S.*" title="공백이 아닌 글자를 넣어 주세요" autoFocus />
      </label>
      <div className="form-actions">
        <button type="submit" className="primary">반려 확정</button>
        <button type="button" onClick={onCancel}>취소</button>
      </div>
    </form>
  )
}

/** 출품작이 둘이면 이름(A, B)을 앞에 붙인다. */
const tagged = ({ tag }: Award, text: string) => (tag ? `${tag} ${text}` : text)

/** 카드 제목 아래의 수상 가능성 한 줄. 추정이 없는 항목([검수 요청]으로 더한 앱 등)에는 없다. */
function AwardLine({ item }: { item: QaEntry }) {
  const awards = awardsOf(item.id)
  if (!awards.length) return null
  const [{ tier, odds, both, finals }, ...rest] = awards
  return (
    <p className="award-line">
      <Tier tier={tier} />
      <b>{tagged(awards[0], `입상 추정 ${rangeText(odds)}`)}</b>
      {rest.map((a) => (
        <b key={a.id}>{tagged(a, rangeText(a.odds))}</b>
      ))}
      {both && <b>A+B 동시 {rangeText(both)}</b>}
      {finals && <b>본선 추정 {rangeText(finals)}</b>}
      <span className="badge">검수자: {CHECKER}{item.proof ? ' 실측' : ' · 실측 전'}</span>
      <small>{ESTIMATE}</small>
    </p>
  )
}

/** 보고서 안의 수상 가능성 검토 */
function AwardReview({ item }: { item: QaEntry }) {
  const awards = awardsOf(item.id)
  if (!awards.length) return null
  const { tier, both, finals } = awards[0]
  const inline = (text: (award: Award) => string) => awards.map((a) => tagged(a, text(a))).join(' · ')
  /** 둘의 글이 같으면 한 번만 적는다. */
  const each = (key: 'weak' | 'action') =>
    awards.every((a) => a[key] === awards[0][key]) ? (
      awards[0][key]
    ) : (
      <ul>
        {awards.map((a) => (
          <li key={a.id}>
            {a.tag}: {a[key]}
          </li>
        ))}
      </ul>
    )
  const rows: [term: string, detail: ReactNode][] = [['Tier', <Tier tier={tier} />], ['입상 추정', inline((a) => rangeText(a.odds))]]
  if (both) rows.push(['A+B 동시', rangeText(both)])
  if (finals) rows.push(['본선 추정', rangeText(finals)])
  if (awards[0].score) rows.push(['모의·실측 점수', inline((a) => a.score!)])
  rows.push(['수상 약점 / 감점 요인', each('weak')], ['승산 올릴 다음 액션', each('action')], ['근거 등급', ESTIMATE])
  return (
    <section className="award-review" aria-label={`${item.name} 수상 가능성 검토`}>
      <h4>수상 가능성 검토</h4>
      {awards.map((a) => (
        <div key={a.id}>
          <p>{tagged(a, `자체 추정 입상 확률 ${rangeText(a.odds)}`)}</p>
          <RangeBar label={`${tagged(a, item.name)} 입상 추정 확률`} range={a.odds} />
        </div>
      ))}
      {finals && (
        <div>
          <p>본선 추정 {rangeText(finals)}</p>
          <RangeBar label={`${item.name} 본선 추정 확률`} range={finals} max={30} />
        </div>
      )}
      <Facts rows={rows} />
    </section>
  )
}

/** 실측 근거와 지금의 체크로 만드는 보고서. 체크를 마치면 그만큼 약점과 남은 확인에서 빠진다. */
function QaReport({ item }: { item: QaEntry }) {
  const { proof } = item
  const lines = (texts: string[]) => (
    <ul>
      {(texts.length ? texts : ['없음']).map((text) => (
        <li key={text}>{text}</li>
      ))}
    </ul>
  )
  const left = QA_GATES.filter((g) => !item.gates.includes(g.id))
  const todo = left.flatMap(({ id, name }) => {
    const [kind, text] = proof?.[id] ?? []
    return kind === 'wait' ? text!.split(' · ') : kind === 'part' ? `${name}(${LEFT.part})` : name
  })
  const rows: [term: string, detail: ReactNode][] = proof
    ? [
        ['강점', lines(QA_GATES.flatMap(({ id }) => (proof[id][0] === 'ok' ? proof[id][1] : [])))],
        ['약점/리스크', lines(left.map((g) => (g.id === 'ceo' ? `CEO 선승인 미완 — ${proof.ceo[1]}` : `게이트 ${QA_GATES.indexOf(g) + 1} ${LEFT[proof[g.id][0]]}(${proof[g.id][1]})`)))],
        ['테스트·실측 수치', proof.facts[1]],
      ]
    : [['실측 검수', UNMEASURED]]
  rows.push(['남은 필수 확인', lines(!proof && left.length === QA_GATES.length ? ['5대 게이트 전체'] : todo)])
  if (proof) rows.push(['검수 시각', `${CARRIED} 실측`], ['검수자', CHECKER])
  if (item.listen) rows.push(['청취 확인', `${LISTEN_BADGE} — 귀에 들리는 어색함·발음은 AI가 다 확인하지 못해 대표 청취가 필요합니다`])
  if (item.verdict) rows.push(['판정', `${verdictOf(item)} · ${judgedKst(item)}`])
  return (
    <section className="qa-report" aria-label={`${item.name} 검수 보고서`}>
      <Facts rows={rows} />
      <AwardReview item={item} />
    </section>
  )
}

export default function Qa(props: ViewProps) {
  const { state, update, now, link, judgeQa, requestQa } = props
  const [part, setPart] = usePart<PartOf<'qa'>>()
  const [rejecting, setRejecting] = useState<string | null>(null)
  const [filter, setFilter] = useState<(typeof FILTERS)[number][0]>('open')
  const [reports, setReports] = useState<string[]>([])
  const items = qaItems(state.qa)
  const open = items.filter(isOpen)
  const waiting = qaWaiting(state.qa, state.projects)
  const projects = mergeProjects(state.projects)
  const contests = mergeContests(state.contests)
  const commands = (state.commands ?? []).toReversed()
  const listed = (id: typeof filter) => items.filter((i) => !id || (i.verdict ?? 'open') === id)

  const gateBox = (item: QaEntry, gate: (typeof QA_GATES)[number], label: string) => {
    const id = `proof-${item.id}-${gate.id}`
    const checked = item.gates.includes(gate.id)
    const [kind, text] = item.proof?.[gate.id] ?? []
    return (
      <div key={id}>
        <label className="check">
          <input
            type="checkbox"
            checked={checked}
            disabled={!isOpen(item)}
            aria-label={`${item.name} ${gate.name}`}
            aria-describedby={text && id}
            onChange={() => update('qa', checkGate(state.qa, item, gate.id))}
          />
          <span>{label}</span>
        </label>
        {text && (
          <small id={id} className="proof">
            {!checked && kind !== 'ok' && `${LEFT[kind!]}: `}
            {text}
          </small>
        )}
      </div>
    )
  }

  /** 누른 버튼은 사라지므로 초점을 옮긴다. 카드가 목록에 남으면 카드로, 판정하고 빠지면 이력으로, 재검수하고 빠지면 큐로 간다. */
  const settle = (item: QaEntry, action: () => void) => {
    action()
    setRejecting(null)
    focusSoon(!filter ? `qa-${item.id}` : isOpen(item) ? `log-${item.id}` : 'queue')
  }

  const card = (item: QaEntry) => {
    const project = projects.find((p) => p.id === item.linkedProject)
    const pending = isOpen(item)
    const checked = gateCount(item)
    const reading = reports.includes(item.id)
    const order = commands.find((c) => linkedQa(c, state.qa)?.id === item.id)
    return (
      <article key={item.id} id={`qa-${item.id}`} tabIndex={-1} className="card" aria-label={item.name}>
        <div className="qa-title">
          <h3>{item.name}</h3>
          {pending && <span className="badge">검수 중</span>}
          {item.listen && <span className="badge wait">{LISTEN_BADGE}</span>}
          {item.verdict === 'pass' && <span className="badge on">통과</span>}
          {item.verdict === 'reject' && <span className="badge reject">반려</span>}
          {pending && !item.gates.includes('ceo') && <span className="badge wait">CEO 선승인 대기</span>}
          {waiting.some((i) => i.id === item.id) && <span className="badge wait">CEO 결재(승인 대기)</span>}
          {order && <span className="badge">릴레이 {RELAY[relayOf(order, state).stage - 1]}</span>}
          <GateBadges gate={gateFor(item.id, contests)} label={`${item.name} 승인 게이트`} />
        </div>
        <AwardLine item={item} />
        <p>{item.note}</p>
        <div className="meta">
          <a className="live" {...link(divisionRoute(item.division))}>{divisionName(item.division)}</a>
          {item.at ? <span><When at={item.at} /> <Left at={item.at} now={now} /></span> : <span>마감 없음</span>}
        </div>
        <fieldset className="gates">
          <legend>
            검수 게이트 <b>{checked}/{QA_GATES.length}</b>
          </legend>
          <Bar label={`${item.name} 검수 게이트`} value={(checked / QA_GATES.length) * 100} />
          {QA_GATES.map((gate) => gateBox(item, gate, gate.name))}
          {!item.proof && <small className="proof">{UNMEASURED}</small>}
        </fieldset>
        <button type="button" className="report-toggle" aria-expanded={reading} aria-label={`${item.name} 보고서 ${reading ? '접기' : '보기'}`} onClick={() => setReports(toggle(reports, item.id))}>
          보고서 {reading ? '접기' : '보기'}
        </button>
        {reading && <QaReport item={item} />}
        {item.verdict && (
          <p className="verdict">
            <b>{verdictOf(item)}</b>
            <small>
              {judgedKst(item)}
              {project && ` · 연결 프로젝트 ${project.name} ${STATUS_LABEL[project.status]}`}
            </small>
          </p>
        )}
        {rejecting === item.id ? (
          <RejectForm
            name={item.name}
            onSave={(reason) => settle(item, () => judgeQa(item, 'reject', reason))}
            onCancel={() => {
              setRejecting(null)
              focusSoon(`reject-${item.id}`)
            }}
          />
        ) : pending ? (
          <div className="form-actions">
            <button type="button" className="primary" disabled={!isCleared(item)} aria-label={`${item.name} 검수 통과`} onClick={() => settle(item, () => judgeQa(item, 'pass'))}>검수 통과</button>
            <button type="button" id={`reject-${item.id}`} aria-label={`${item.name} 반려`} onClick={() => setRejecting(item.id)}>반려</button>
          </div>
        ) : (
          <div className="form-actions">
            <button type="button" aria-label={`${item.name} 재검수`} onClick={() => settle(item, () => requestQa(item))}>재검수</button>
          </div>
        )}
      </article>
    )
  }

  const gate = part && QA_GATES[QA_DIRECT.parts.indexOf(part)]
  const seen = gate ? open.filter((i) => i.gates.includes(gate.id)).length : 0
  return (
    <>
      <UnitHead id="qa" state={state} now={now} live={props.live} kv={props.kv} part={part} onPart={setPart} panel={
        gate && (
          <div className="card gate-list">
            <p>
              <b>{gate.name}</b> · 검수 중인 {open.length}건 가운데 {seen}건 확인. 판정은 ‘전체 보기’의 검수 큐에서 합니다.
            </p>
            {open.map((item) => gateBox(item, gate, item.name))}
          </div>
        )
      }>
        <span className="badge">총괄 비서실 직속</span> <span className="badge">산하 탈AI·자연스러움 검수팀</span>
      </UnitHead>

      {!part && (
        <>
          <section id="queue" tabIndex={-1} aria-labelledby="queue-title">
            <div className="head">
              <h2 id="queue-title">검수 큐</h2>
              <p>실측을 마친 게이트는 체크해 두었습니다. 다섯 게이트를 모두 확인하면 통과시킬 수 있고, 판정은 부 화면과 조직도, 연결된 프로젝트에 바로 이어집니다. ④ 탈AI·자연스러움 게이트는 검수실 산하 탈AI·자연스러움 검수팀이 제작 부와 따로 판정합니다.</p>
            </div>
            <Chips
              label="검수 필터"
              options={FILTERS.map(([id, name]) => [id, `${name} ${listed(id).length}`])}
              value={filter}
              onChange={(id) => {
                setFilter(id)
                setRejecting(null)
              }}
            />
            {listed(filter).length ? <div className="queue">{listed(filter).map(card)}</div> : <p className="empty">여기에 해당하는 검수 항목이 없습니다.</p>}
          </section>
          <section aria-labelledby="relay-title">
            <div className="head">
              <h2 id="relay-title">자동 릴레이</h2>
              <p>지시마다 다섯 단계를 한 번에 하나씩 넘깁니다. 검수 게이트 다섯과 관련 법무 체크를 모두 확인하고, 반려와 GPT의 보완·확인 필요가 없어야 CEO 결재로 넘어갑니다. 급하면 사유를 적고 예외로 넘길 수 있습니다.</p>
              <AutoRelaySwitch {...props} />
            </div>
            {commands.length ? (
              <ul className="relays" aria-label="지시 릴레이">
                {commands.map((c) => (
                  <li key={c.id}>
                    <b>{c.text}</b>
                    <RelayBar command={c} {...props} />
                    {!linkedQa(c, state.qa) && relayOf(c, state).stage < RELAY.length && <QaRequest item={qaItemOf(c, '자동 릴레이')} state={state} link={link} requestQa={requestQa} />}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="empty">맡긴 지시가 없습니다. 명령창에서 업무 지시를 쓰면 여기서 단계를 넘깁니다.</p>
            )}
          </section>
          <section aria-labelledby="log-title">
            <div className="head">
              <h2 id="log-title">검수 완료·반려 이력</h2>
              <p>방금 판정한 것이 맨 위에 옵니다. 재검수하면 그 판정은 이력에서 빠집니다.</p>
            </div>
            <ol className="orders qa-log" aria-label="검수 완료·반려 이력">
              {qaLog(state.qa).map((log) => (
                <li key={log.id} id={`log-${log.id}`} tabIndex={-1}>
                  <div className="qa-title">
                    <span className={log.verdict === 'pass' ? 'badge on' : 'badge reject'}>{log.verdict === 'pass' ? '통과' : '반려'}</span>
                    <b>{log.name}</b>
                    {waiting.some((i) => i.id === log.id) && <span className="badge wait">CEO 결재(승인 대기)</span>}
                  </div>
                  <p>{log.note}</p>
                  <small>{log.tests}</small>
                  <small>
                    {divisionName(log.division)} · <time dateTime={`${log.at.replace(' ', 'T')}+09:00`}>{log.at}</time> KST · <span>{log.by}</span>
                  </small>
                </li>
              ))}
            </ol>
          </section>
        </>
      )}
    </>
  )
}
