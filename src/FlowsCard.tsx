import { useId, useState, type FormEvent } from 'react'
import type { ViewProps } from './App'
import ConfirmDialog from './ConfirmDialog'
import { UNITS, type UnitId } from './data'
import { CONTEST_FLOW, FLOW_MAX, STEP_MAX, STEP_TEXT_MAX, WORKERS, isActive, needsApproval, workerName, type Flow, type FlowStep, type Worker } from './flows'
import { api, linkAfter, signedIn } from './kv'
import { kstMinute } from './logic'

const STATE = { running: '진행 중', waiting: '승인 대기', stopped: '멈춤', done: '완료' }
const unitName = (id: UnitId | null) => UNITS.find((u) => u.id === id)?.name ?? '총괄 비서실'

interface FlowsView {
  /** 되풀이할 일과 함께 쓰는 전체 스위치 */
  on: boolean
  flows: Flow[]
}
type Draft = Pick<Flow, 'name' | 'hour' | 'steps'> & { id?: string }
const EMPTY: Draft = { name: '', hour: null, steps: [{ who: 'claude', division: null, text: '' }] }

type Act = (flow: Flow, name: 'run' | 'approve' | 'retry' | 'stop' | 'remove', done: string) => Promise<boolean>

/** 흐름 하나: 지금 상태, 마지막 결과, 단계마다의 진행과 결과, 누를 수 있는 것 */
function FlowItem({ flow, busy, act, onEdit, onRemove }: { flow: Flow; busy: boolean; act: Act; onEdit: () => void; onRemove: () => void }) {
  const { run } = flow
  const active = isActive(run)
  const stepState = (i: number) => (!run || i > run.step ? '대기' : i < run.step ? '완료' : run.state === 'running' && run.sent ? '듀엣에게 맡김' : STATE[run.state])
  return (
    <section className="flow" aria-label={flow.name}>
      <h4>{flow.name}</h4>
      <p>
        <span className={run?.state === 'running' ? 'badge on' : run?.state === 'waiting' ? 'badge wait' : 'badge'}>{run ? STATE[run.state] : '시작 전'}</span>{' '}
        <small>
          {flow.hour === null ? '내가 누를 때만' : `매일 ${flow.hour}시`}
          {run && ` · ${kstMinute(Date.parse(run.at))} 시작`}
        </small>
      </p>
      {run?.state === 'stopped' && <p className="note">{run.note}</p>}
      {run?.state === 'done' && <p className="detail-note">{run.results.at(-1)?.text}</p>}
      <ol className="flow-steps">
        {flow.steps.map((step, i) => {
          const result = run?.results[i]
          return (
            <li key={i}>
              <p>
                <b>{i + 1}. {unitName(step.division)}</b> <small>{result?.by ?? workerName(step.who)} · {stepState(i)}{!result && needsApproval(step) && ' · 대표 승인 뒤 시작'}</small>
              </p>
              <details>
                <summary>{result ? '결과 보기' : '할 일 보기'}</summary>
                <p className="detail-note">{result?.text ?? step.text}</p>
              </details>
            </li>
          )
        })}
      </ol>
      <div className="app-links">
        {run?.state === 'waiting' && <button type="button" className="primary" disabled={busy} onClick={() => void act(flow, 'approve', '승인했습니다. 5분 안에 이어 갑니다')}>{run.step + 1}단계 승인</button>}
        {run?.state === 'stopped' && <button type="button" className="primary" disabled={busy} onClick={() => void act(flow, 'retry', '멈춘 단계부터 5분 안에 다시 합니다')}>멈춘 곳부터 다시</button>}
        {active ? (
          <button type="button" disabled={busy} onClick={() => void act(flow, 'stop', '흐름을 멈췄습니다')}>멈추기</button>
        ) : (
          <>
            <button type="button" disabled={busy} onClick={() => void act(flow, 'run', '5분 안에 처음부터 시작합니다')}>지금 시작</button>
            <button type="button" disabled={busy} onClick={onEdit}>고치기</button>
          </>
        )}
        <button type="button" disabled={busy} aria-label={`${flow.name} 빼기`} onClick={onRemove}>빼기</button>
      </div>
    </section>
  )
}

/** 여러 AI가 앞 결과를 이어받아 차례로 하는 일. 화면을 열 때는 부르지 않고 버튼을 눌렀을 때만 읽는다. */
export default function FlowsCard({ kv, setKv, announce }: Pick<ViewProps, 'kv' | 'setKv' | 'announce'>) {
  const id = useId()
  const [view, setView] = useState<FlowsView>()
  const [busy, setBusy] = useState(false)
  const [draft, setDraft] = useState<Draft>()
  const [removing, setRemoving] = useState<Flow>()

  async function call(body: object | undefined, done: string) {
    if (busy) return false
    setBusy(true)
    const { data, error } = await api('flows', kv.token, body)
    setBusy(false)
    setKv(linkAfter(error))
    const refused = typeof data?.refused === 'string' ? data.refused : error
    if (Array.isArray(data?.flows)) setView(data as unknown as FlowsView) // 거절되어도 최신 상태는 보여 준다.
    announce(refused || done, !!refused)
    return !refused
  }
  const act: Act = (flow, name, done) => call({ id: flow.id, act: name }, done)
  const setStep = (index: number, change: Partial<FlowStep>) => setDraft((d) => d && { ...d, steps: d.steps.map((s, i) => (i === index ? { ...s, ...change } : s)) })

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (draft && (await call({ save: draft }, '업무 흐름을 저장했습니다'))) setDraft(undefined)
  }

  return (
    <div className="stack flows" role="group" aria-labelledby={`${id}-title`}>
      <h3 id={`${id}-title`}>업무 흐름</h3>
      <p className="note">AI들이 앞 사람의 결과를 이어받아 차례로 일합니다. 밖으로 보내거나 무언가를 바꾸는 단계는 대표가 승인해야 시작하고, 돈과 삭제는 맡길 수 없습니다.</p>
      {!view ? (
        <button type="button" disabled={!signedIn(kv) || busy} onClick={() => void call(undefined, '업무 흐름을 불러왔습니다')}>
          {signedIn(kv) ? '업무 흐름 보기' : '로그인하면 볼 수 있습니다'}
        </button>
      ) : (
        <>
          {!view.on && <p className="note">‘부서가 스스로 시작하는 일’이 모두 꺼져 있어 흐름도 멈춰 있습니다. 아래에서 다시 켜 주세요.</p>}
          {view.flows.map((flow) => (
            <FlowItem key={flow.id} flow={flow} busy={busy} act={act} onEdit={() => setDraft(flow)} onRemove={() => setRemoving(flow)} />
          ))}
          <div className="app-links">
            <button type="button" disabled={busy} onClick={() => void call(undefined, '진행 상태를 새로 읽었습니다')}>새로 고침</button>
            {!draft && view.flows.length < FLOW_MAX && (
              <>
                {!view.flows.some((f) => f.name === CONTEST_FLOW.name) && (
                  <button type="button" className="primary" disabled={busy} onClick={() => void call({ save: CONTEST_FLOW }, `공모전 흐름을 넣었습니다. 매일 ${CONTEST_FLOW.hour}시에 시작합니다`)}>
                    공모전 흐름 넣기
                  </button>
                )}
                <button type="button" disabled={busy} onClick={() => setDraft(EMPTY)}>새로 만들기</button>
              </>
            )}
          </div>
          {draft && (
            <form className="stack" aria-label={draft.id ? '흐름 고치기' : '흐름 만들기'} onSubmit={(e) => void save(e)}>
              <label htmlFor={`${id}-name`}>흐름 이름</label>
              <input id={`${id}-name`} maxLength={40} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
              <label htmlFor={`${id}-hour`}>언제 시작할까요</label>
              <select id={`${id}-hour`} value={draft.hour ?? ''} onChange={(e) => setDraft({ ...draft, hour: e.target.value === '' ? null : Number(e.target.value) })}>
                <option value="">내가 누를 때만</option>
                {Array.from({ length: 24 }, (_, h) => (
                  <option key={h} value={h}>매일 {h}시</option>
                ))}
              </select>
              {draft.steps.map((step, i) => (
                <fieldset key={i} className="stack">
                  <legend>{i + 1}단계</legend>
                  <label htmlFor={`${id}-text-${i}`}>할 일</label>
                  <textarea id={`${id}-text-${i}`} rows={4} maxLength={STEP_TEXT_MAX} value={step.text} onChange={(e) => setStep(i, { text: e.target.value })} />
                  <label htmlFor={`${id}-who-${i}`}>맡을 AI</label>
                  <select id={`${id}-who-${i}`} value={step.who} onChange={(e) => setStep(i, { who: e.target.value as Worker })}>
                    {WORKERS.map((w) => (
                      <option key={w.id} value={w.id}>{w.name}</option>
                    ))}
                  </select>
                  <small className="note">{WORKERS.find((w) => w.id === step.who)?.hint}</small>
                  <label htmlFor={`${id}-division-${i}`}>맡을 부서</label>
                  <select id={`${id}-division-${i}`} value={step.division ?? ''} onChange={(e) => setStep(i, { division: (e.target.value || null) as UnitId | null })}>
                    <option value="">총괄 비서실</option>
                    {UNITS.map((u) => (
                      <option key={u.id} value={u.id}>{u.name}</option>
                    ))}
                  </select>
                  {draft.steps.length > 1 && (
                    <button type="button" onClick={() => setDraft({ ...draft, steps: draft.steps.filter((_, n) => n !== i) })}>{i + 1}단계 빼기</button>
                  )}
                </fieldset>
              ))}
              {draft.steps.length < STEP_MAX && (
                <button type="button" onClick={() => setDraft({ ...draft, steps: [...draft.steps, { who: 'app', division: null, text: '' }] })}>단계 더하기</button>
              )}
              <div className="app-links">
                <button type="submit" className="primary" disabled={busy || !draft.name.trim() || draft.steps.some((s) => !s.text.trim())}>저장</button>
                <button type="button" onClick={() => setDraft(undefined)}>닫기</button>
              </div>
            </form>
          )}
        </>
      )}
      {removing && (
        <ConfirmDialog
          text={`‘${removing.name}’ 흐름을 뺄까요? 이 카드에서 지난 결과도 사라집니다.`}
          onConfirm={() => void act(removing, 'remove', '흐름을 뺐습니다')}
          onClose={() => setRemoving(undefined)}
        />
      )}
    </div>
  )
}
