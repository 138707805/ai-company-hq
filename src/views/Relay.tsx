import { useId } from 'react'
import { aiName } from '../agents'
import type { ViewProps } from '../App'
import { assignee, type Command } from '../commands'
import { focusSoon } from '../focus'
import { QA_GATES, gateCount } from '../qa'
import { CHECKPOINT, RELAY, advanced, canAdvance, relayOf, reportedBy } from '../relay'

/** 지시 한 건의 다섯 단계와 ‘다음 단계로’. 단계는 이 브라우저의 상태만 바꾸고 히스토리는 쌓지 않는다. */
export default function RelayBar({ command, state, update, link, route }: { command: Command } & Pick<ViewProps, 'state' | 'update' | 'link' | 'route'>) {
  const id = useId()
  const view = relayOf(command, state)
  const { stage, item, reasons, blocked, warned, opinion, legal } = view
  const reporters = reportedBy(command, state.reports).map(aiName)
  const evidence = [
    `배정: ${assignee(command)}`,
    reporters.length ? `AI 보고 받음: ${reporters.join('·')}` : 'AI 보고 아직 없음',
    state.reports?.some((r) => r.command === command.id && r.ai === 'gpt') && `GPT 검수: ${opinion ?? '첫 줄에 판정이 없음'}`,
    stage >= CHECKPOINT && `게이트 ${item ? gateCount(item) : 0}/${QA_GATES.length} · 법무 ${legal.all ? `${legal.done}/${legal.all}` : '관련 항목 없음'}`,
  ].filter(Boolean)
  const finished = stage === RELAY.length
  return (
    <div className="relay" role="group" aria-label={`‘${command.text}’ 자동 릴레이`}>
      <ol tabIndex={-1} id={`${id}-steps`}>
        {RELAY.map((name, i) => {
          const at = i + 1
          const gate = at === CHECKPOINT && !finished && (blocked || warned)
          return (
            <li key={name} className={[at < stage && 'past', at === stage && 'now', gate && 'held'].filter(Boolean).join(' ') || undefined} aria-current={at === stage ? 'step' : undefined}>
              {name}
              {gate && <span className="sr">{blocked ? ' 막힘' : ' 주의'}</span>}
            </li>
          )
        })}
      </ol>
      <small>{evidence.join(' · ')}</small>
      {warned && <p className="badge warn">GPT 검수 {opinion}</p>}
      {blocked && (
        <ul id={`${id}-why`} className="relay-why" aria-label="결재로 넘기지 못하는 까닭">
          {reasons.map((r) => (
            <li key={r.text}>
              {r.text} {r.from !== route.tab && <a className="live" {...link({ tab: r.from })}>{r.from === 'qa' ? '검수팀' : '법무팀'} 열기</a>}
            </li>
          ))}
        </ul>
      )}
      {finished ? (
        <p className="badge on">CEO 결재까지 끝났습니다</p>
      ) : (
        <button
          type="button"
          disabled={!canAdvance(view)}
          aria-label={`‘${command.text}’ 다음 단계로`}
          aria-describedby={blocked ? `${id}-why` : undefined}
          onClick={() => {
            const relay = advanced(command, state, Date.now())
            update('relay', relay)
            if (!canAdvance(relayOf(command, { ...state, relay }))) focusSoon(`${id}-steps`) // 버튼이 사라지거나 누를 수 없게 되면 초점을 단계로 옮긴다.
          }}
        >
          다음 단계로
        </button>
      )}
    </div>
  )
}
