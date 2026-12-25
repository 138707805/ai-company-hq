import { useId, useState } from 'react'
import { aiName } from '../agents'
import type { ViewProps } from '../App'
import { assignee, type Command } from '../commands'
import { focusSoon } from '../focus'
import type { TabId } from '../history'
import { kstMinute } from '../logic'
import { QA_GATES, gateCount } from '../qa'
import { CAUSES, CHECKPOINT, MAX_REASON, RELAY, advanced, canAdvance, forced, reasonOf, relayOf, reportedBy, type Cause, type Relay } from '../relay'

/** 막는 것을 푸는 화면. GPT 검수는 개요의 AI 업무 게시판에서 다시 받는다. */
const PLACE: Record<Cause, [TabId, string]> = { gpt: ['overview', '개요'], qa: ['qa', '검수팀'], legal: ['legal', '법무팀'] }

/** 릴레이 자동 전이 스위치. 이 브라우저에만 저장한다. 실제로 넘기는 일은 App이 한다. */
export function AutoRelaySwitch({ state, update, announce }: Pick<ViewProps, 'state' | 'update' | 'announce'>) {
  const on = state.autoRelay ?? false
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      className={on ? 'primary' : undefined}
      onClick={() => update('autoRelay', !on) && announce(on ? '릴레이 자동 전이를 껐습니다.' : '릴레이 자동 전이를 켰습니다. GPT가 ‘통과 가능’이라 하고 게이트와 법무 체크를 모두 마친 지시는 스스로 CEO 결재로 넘어갑니다.')}
    >
      릴레이 자동 전이 {on ? 'ON' : 'OFF'}
    </button>
  )
}

/** 지시 한 건의 다섯 단계와 ‘다음 단계로’. 단계는 이 브라우저의 상태만 바꾸고 히스토리는 쌓지 않는다. */
export default function RelayBar({ command, state, update, link, route }: { command: Command } & Pick<ViewProps, 'state' | 'update' | 'link' | 'route'>) {
  const id = useId()
  const [reason, setReason] = useState('')
  const view = relayOf(command, state)
  const { stage, item, reasons, blocked, ready, warned, opinion, legal, override } = view
  const reporters = reportedBy(command, state.reports).map(aiName)
  const reviewed = state.reports?.some((r) => r.command === command.id && r.ai === 'gpt')
  const finished = stage === RELAY.length
  const why = reasons.map((_, i) => `${id}-why${i}`).join(' ') // 이름이 있는 목록을 통째로 가리키면 목록 이름만 읽힌다.
  const passed = override?.overridden.map((c) => CAUSES[c]).join('·')
  const evidence = [
    `배정: ${assignee(command)}`,
    reporters.length ? `AI 보고 받음: ${reporters.join('·')}` : 'AI 보고 아직 없음',
    reviewed ? `GPT 검수: ${opinion ?? '첫 줄에 판정이 없음'}` : stage >= CHECKPOINT && 'GPT 검수 아직 없음',
    stage >= CHECKPOINT && `게이트 ${item ? gateCount(item) : 0}/${QA_GATES.length} · 법무 ${legal.all ? `${legal.done}/${legal.all}` : '관련 항목 없음'}`,
    finished && (passed ? `예외로 넘긴 것: ${passed}` : '예외 통과 없음'),
  ].filter(Boolean)
  const save = (relay: Relay) => {
    update('relay', relay)
    if (!canAdvance(relayOf(command, { ...state, relay }))) focusSoon(`${id}-steps`) // 버튼이 사라지거나 누를 수 없게 되면 초점을 단계로 옮긴다.
  }
  return (
    <div className="relay" role="group" aria-label={`‘${command.text}’ 자동 릴레이`}>
      <ol tabIndex={-1} id={`${id}-steps`}>
        {RELAY.map((name, i) => {
          const at = i + 1
          const gate = at === CHECKPOINT && !finished && (blocked || warned)
          return (
            <li key={name} className={[at < stage && 'past', at === stage && 'now', gate && 'held', at === stage && ready && 'ready'].filter(Boolean).join(' ') || undefined} aria-current={at === stage ? 'step' : undefined}>
              {name}
              {gate && <span className="sr">{blocked ? ' 막힘' : ' 주의'}</span>}
            </li>
          )
        })}
      </ol>
      <small>{evidence.join(' · ')}</small>
      {warned && <p className="badge warn">GPT 검수 {opinion}</p>}
      {ready && <p className="badge on">CEO 결재로 넘길 준비됨</p>}
      {blocked && (
        <ul className="relay-why" aria-label="결재로 넘기지 못하는 까닭">
          {reasons.map((r, i) => {
            const [tab, name] = PLACE[r.from]
            return (
              <li key={r.text}>
                <span id={`${id}-why${i}`}>{r.text}</span> {tab !== route.tab && <a className="live" {...link({ tab })}>{name} 열기</a>}
              </li>
            )
          })}
        </ul>
      )}
      {finished ? (
        <>
          <p className="badge on">CEO 결재까지 끝났습니다</p>
          {override && (
            <p className="badge wait override">
              예외 통과: {override.reason} · <time dateTime={override.at}>{kstMinute(Date.parse(override.at))} KST</time>
            </p>
          )}
        </>
      ) : (
        <button type="button" className={ready ? 'primary ready' : undefined} disabled={!canAdvance(view)} aria-label={`‘${command.text}’ 다음 단계로`} aria-describedby={blocked ? why : undefined} onClick={() => save(advanced(command, state, Date.now()))}>
          다음 단계로
        </button>
      )}
      {blocked && (
        <div className="relay-force">
          <label>
            예외 통과 사유 <span className="sr">‘{command.text}’</span>
            <input value={reason} maxLength={MAX_REASON} aria-describedby={`${id}-hint`} onChange={(e) => setReason(e.target.value)} />
          </label>
          <button type="button" disabled={!reasonOf(reason)} aria-label={`‘${command.text}’ 사유 입력 후 강제 예외 통과`} onClick={() => save(forced(command, state, reason, Date.now()))}>
            사유 입력 후 강제 예외 통과
          </button>
          <small id={`${id}-hint`}>공백을 빼고 2글자 이상, 200자까지. 사유와 넘긴 검문이 기록으로 남습니다.</small>
        </div>
      )}
    </div>
  )
}
