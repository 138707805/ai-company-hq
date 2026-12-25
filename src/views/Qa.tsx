import { useState, type FormEvent } from 'react'
import type { ViewProps } from '../App'
import { divisionName } from '../commands'
import { QA_DIRECT, STATUS_LABEL, type PartOf } from '../data'
import { focusSoon } from '../focus'
import { divisionRoute } from '../history'
import { cleanText, kstMinute, mergeProjects } from '../logic'
import { useBackClose } from '../navigation'
import { MAX_REASON, QA_GATES, checkGate, isCleared, isOpen, qaItems, qaWaiting, type QaEntry } from '../qa'
import { Bar } from './Projects'
import { Left, UnitHead, When, usePart } from './Unit'

/** 반려 사유. 비우거나 공백만 넣으면 브라우저가 막는다. */
function RejectForm({ name, onSave, onCancel }: { name: string; onSave: (reason: string) => void; onCancel: () => void }) {
  useBackClose(onCancel)
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const reason = cleanText(new FormData(event.currentTarget).get('reason'), MAX_REASON)
    if (reason) onSave(reason)
  }
  return (
    <form className="reject-form" onSubmit={submit} aria-label={`${name} 반려`}>
      <label>
        반려 사유(필수, {MAX_REASON}자까지)
        <input name="reason" required maxLength={MAX_REASON} pattern=".*\S.*" title="공백이 아닌 글자를 넣어 주세요" autoFocus />
      </label>
      <div className="form-actions">
        <button type="submit" className="primary">반려 확정</button>
        <button type="button" onClick={onCancel}>취소</button>
      </div>
    </form>
  )
}

export default function Qa({ state, update, now, link, judgeQa, requestQa }: ViewProps) {
  const [part, setPart] = usePart<PartOf<'qa'>>()
  const [rejecting, setRejecting] = useState<string | null>(null)
  const items = qaItems(state.qa)
  const open = items.filter(isOpen)
  const waiting = qaWaiting(state.qa, state.projects)
  const projects = mergeProjects(state.projects)

  const gateBox = (item: QaEntry, gate: (typeof QA_GATES)[number], label: string) => (
    <label key={gate.id + item.id} className="check">
      <input
        type="checkbox"
        checked={item.gates.includes(gate.id)}
        disabled={!isOpen(item)}
        aria-label={`${item.name} ${gate.name}`}
        onChange={() => update('qa', checkGate(state.qa, item, gate.id))}
      />
      <span>{label}</span>
    </label>
  )

  /** 판정이 바뀌면 누른 버튼이 사라지므로 초점을 카드로 옮긴다. */
  const settle = (item: QaEntry, action: () => void) => {
    action()
    setRejecting(null)
    focusSoon(`qa-${item.id}`)
  }

  const card = (item: QaEntry) => {
    const project = projects.find((p) => p.id === item.linkedProject)
    const pending = isOpen(item)
    const checked = QA_GATES.filter((g) => item.gates.includes(g.id)).length
    return (
      <article key={item.id} id={`qa-${item.id}`} tabIndex={-1} className="card" aria-label={item.name}>
        <div className="qa-title">
          <h3>{item.name}</h3>
          {pending && <span className="badge">검수 중</span>}
          {item.verdict === 'pass' && <span className="badge on">통과</span>}
          {item.verdict === 'reject' && <span className="badge reject">반려</span>}
          {pending && !item.gates.includes('ceo') && <span className="badge wait">CEO 선승인 대기</span>}
          {waiting.some((i) => i.id === item.id) && <span className="badge wait">CEO 결재(승인 대기)</span>}
        </div>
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
        </fieldset>
        {item.verdict && (
          <p className="verdict">
            <b>{item.verdict === 'pass' ? '통과' : `반려: ${item.reason}`}</b>
            <small>
              {kstMinute(Date.parse(item.judgedAt!))} KST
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
      <UnitHead id="qa" state={state} now={now} part={part} onPart={setPart} panel={
        gate && (
          <div className="card gate-list">
            <p>
              <b>{gate.name}</b> · 검수 중인 {open.length}건 가운데 {seen}건 확인. 판정은 ‘전체 보기’의 검수 큐에서 합니다.
            </p>
            {open.map((item) => gateBox(item, gate, item.name))}
          </div>
        )
      }>
        <span className="badge">총괄 비서실 직속</span>
      </UnitHead>

      {!part && (
        <section aria-labelledby="queue-title">
          <div className="head">
            <h2 id="queue-title">검수 큐</h2>
            <p>네 게이트를 모두 확인해야 통과시킬 수 있습니다. 판정은 맡은 본부의 화면과 조직도, 연결된 프로젝트에 바로 이어집니다.</p>
          </div>
          <div className="queue">{items.map(card)}</div>
        </section>
      )}
    </>
  )
}
