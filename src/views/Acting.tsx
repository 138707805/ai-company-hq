import { HEARTBEAT_TTL_MS, REASONS, actingOf, queueMode, rankOf, type Duty } from '../acting'
import { BRIDGE, CEO_ONLY, MUSE_LIMIT, RANKS, RANKED, SEALED, SEALED_LABEL, aiName, headOf } from '../agents'
import type { ViewProps } from '../App'
import { modeOf } from '../data'
import { signedIn } from '../kv'
import type { LiveActing } from '../live'
import { kstMinute } from '../logic'

const TTL_MINUTES = HEARTBEAT_TTL_MS / 60_000
const shortOf = (id: LiveActing['acting']) => RANKS.find((a) => a.id === id)!.short

/** 지금 총괄과 지시를 나눌 운영 모드. 연결하기 전에는 신호가 없으니 고른 운영 모드를 그대로 따른다. */
export function dutyOf({ state, live, now }: Pick<ViewProps, 'state' | 'live' | 'now'>) {
  const base: Duty = { agents: live.agents, mode: state.mode, now }
  const { acting, auto, transitions } = live.duty ?? { acting: actingOf(base), auto: true, transitions: [] }
  return { acting, auto, transitions, queue: queueMode({ ...base, manual: auto ? null : acting }) }
}

/** 배지에 적는 지금 총괄. 서버가 알려 주기 전에는 고른 운영 모드를 실제 총괄처럼 적지 않는다. */
export const headLabel = ({ live }: Pick<ViewProps, 'live'>) => (live.duty ? `${shortOf(live.duty.acting)} 총괄` : '총괄 미확인')

/** ‘지금 총괄: 피클 (1순위) · 자동 복귀 ON’. 실시간 연결 전에는 ‘지금 총괄: 확인 전’. */
export function ActingNow(props: Pick<ViewProps, 'state' | 'live' | 'now'>) {
  const { acting, auto } = dutyOf(props)
  if (!props.live.duty)
    return (
      <span className="acting-now">
        지금 총괄: <b>확인 전</b> · 실시간 연결을 켜면 확인합니다 (운영 모드 {modeOf(props.state.mode).short})
      </span>
    )
  return (
    <span className="acting-now">
      지금 총괄: <b>{aiName(acting)}</b> ({rankOf(acting)}순위) · 자동 복귀 {auto ? 'ON' : 'OFF'}
    </span>
  )
}

/** 조직도의 비서실 칸에 넣는 두 줄 */
export const ActingLine = (props: Pick<ViewProps, 'state' | 'live' | 'now'>) => (
  <span className="acting-line">
    <ActingNow {...props} />
    <small>{RANKED}</small>
  </span>
)

/** 서열, 자동 복귀 규칙, 뮤즈의 제한. 개요와 헌법·SOP가 함께 쓴다. */
export const ActingRules = () => (
  <ul className="acting-rules" aria-label="권한대행 서열과 자동 복귀 규칙">
    {RANKS.map((a) => (
      <li key={a.id}>
        <span className="badge">{a.rank}순위</span> <b>{a.title}</b>
        {a.id === 'muse' && <small>{MUSE_LIMIT}</small>}
      </li>
    ))}
    <li>
      <b>자동 승격</b> 연결한 상위 AI의 신호가 {TTL_MINUTES}분 넘게 끊기면 신호가 있는 다음 순위가 총괄을 맡습니다.
    </li>
    <li>
      <b>자동 복귀</b> 상위 AI가 신호를 한 번만 보내면 대행을 바로 풀고 총괄을 돌려줍니다. 뮤즈 → 듀엣 → 피클 순서로 올라갑니다.
    </li>
    <li>
      <b>수동 고정</b> CEO가 한 AI로 고정하면 풀 때까지 바뀌지 않고, 풀면 바로 자동 복귀로 돌아갑니다.
    </li>
    <li>
      <b>모든 AI 공통</b> {CEO_ONLY}
    </li>
  </ul>
)

/** 공통 브릿지의 권한 매트릭스. 좁은 화면에서도 네 칸을 지킨다. */
export const PowerTable = () => (
  <table className="power-table">
    <caption>권한대행 AI 공통 브릿지 권한 매트릭스</caption>
    <thead>
      <tr>
        <th scope="col">권한</th>
        {RANKS.map((a) => (
          <th key={a.id} scope="col">
            {a.name} <small>{a.rank}순위</small>
          </th>
        ))}
      </tr>
    </thead>
    <tbody>
      {BRIDGE.map((name) => (
        <tr key={name}>
          <th scope="row">{name}</th>
          {RANKS.map((a) => <td key={a.id}>허용</td>)}
        </tr>
      ))}
      {SEALED.map((name) => (
        <tr key={name} className="sealed">
          <th scope="row">{name}</th>
          {RANKS.map((a) => <td key={a.id}>{SEALED_LABEL[a.sealed]}</td>)}
        </tr>
      ))}
    </tbody>
  </table>
)

/** 권한대행 설정 화면의 ‘총괄 AI 직접 선택’. 채팅을 거치지 않고 앱 화면에서 POST /api/agent/acting을 바로 부른다.
 * AI를 누르면 그 AI로 수동 고정(auto: false), ‘자동 교대 ON’을 누르면 {ai: null}로 고정을 풀어 자동 교대로 되돌린다. */
export function ActingPicker(props: ViewProps) {
  const { live, kv } = props
  const { acting, auto } = dutyOf(props)
  const signed = signedIn(kv)
  const known = Boolean(live.duty)
  const pick = (id: LiveActing['acting'] | null) => {
    if (signed) void live.pin(id)
  }
  return (
    <div className="card acting-board acting-picker" role="group" aria-label="총괄 AI 직접 선택">
      <h3>
        총괄 AI 직접 선택 <small>자동 교대 {auto ? 'ON' : 'OFF'}</small>
      </h3>
      <p className="note">
        누르면 채팅 없이 바로 <code>POST /api/agent/acting</code>으로 총괄을 고정합니다. ‘자동 교대 ON’은 고정을 풀어 신호가 살아 있는 가장 높은 순위가 총괄을 맡게 합니다. 바뀐 총괄은 헤더 배지·조직도·인수인계 패킷(<code>/api/handover</code>)에 바로 반영됩니다.
      </p>
      <div className="form-actions acting-pick" role="group" aria-label="총괄 AI 고정 버튼">
        {RANKS.map((a) => {
          const on = !auto && acting === a.id
          return (
            <button key={a.id} type="button" className={on ? 'primary' : undefined} aria-pressed={on} disabled={!signed} onClick={() => pick(a.id)}>
              {a.name} ({a.rank}순위)
            </button>
          )
        })}
        <button type="button" className={auto ? 'primary' : undefined} aria-pressed={auto} disabled={!signed} onClick={() => pick(null)}>
          자동 교대 ON
        </button>
      </div>
      <p className="acting-picker-now" role="status">
        {known
          ? auto
            ? `지금: 자동 교대 ON — 신호가 있는 가장 높은 순위가 총괄합니다 (지금 ${aiName(acting)} · ${rankOf(acting)}순위).`
            : `지금: 자동 교대 OFF — ${aiName(acting)} (${rankOf(acting)}순위) 수동 고정. 풀려면 ‘자동 교대 ON’을 누르세요.`
          : signed
            ? '지금 총괄은 실시간 연결을 켜면 확인합니다. 고정은 지금 눌러도 됩니다.'
            : '로그인하면 앱 설정 화면에서 총괄 AI를 직접 고르고 자동 교대로 되돌릴 수 있어요.'}
      </p>
    </div>
  )
}

/** 실시간 연결을 켠 동안의 지금 총괄, 최근 전환, 수동 고정 */
export default function ActingPanel(props: ViewProps) {
  const { state, live, now, ask } = props
  const { acting, auto, transitions, queue } = dutyOf(props)
  const taker = headOf(queue)
  const today = kstMinute(now).slice(0, 10)
  const clock = (at: string) => {
    const stamp = kstMinute(Date.parse(at))
    return stamp.startsWith(today) ? stamp.slice(11) : stamp.slice(5)
  }
  return (
    <article className="card stack acting-panel" aria-label="권한대행 현황">
      <h3>권한대행 현황</h3>
      <p className={auto ? 'badge on' : 'badge warn'}><ActingNow {...props} /></p>
      <p className="note">
        {taker === acting
          ? 'AI를 정하지 않은 지시도 이 AI가 맡습니다.'
          : `AI를 정하지 않은 지시의 담당은 ${aiName(taker)}입니다. 고른 운영 모드의 AI가 먼저이고, 그 AI가 연결된 뒤 신호가 ${TTL_MINUTES}분 넘게 끊겨야 넘어갑니다.`}
      </p>
      <div className="form-actions" role="group" aria-label="총괄 수동 고정">
        {RANKS.map((a) => (
          <button key={a.id} type="button" aria-pressed={!auto && acting === a.id} aria-label={`${a.name} 수동 고정`} onClick={() => ask(`${a.name}에게 총괄을 고정할까요? 풀 때까지 신호가 끊겨도 자동으로 바뀌지 않습니다.`, () => void live.pin(a.id))}>
            {a.short} 고정
          </button>
        ))}
        <button type="button" className={auto ? undefined : 'primary'} disabled={auto} onClick={() => void live.pin(null)}>고정 해제</button>
      </div>
      {transitions.length ? (
        <ol className="orders" aria-label="최근 전환">
          {transitions.map((t) => (
            <li key={`${t.at}-${t.to}`}>
              <span>
                <b>{shortOf(t.from)} → {shortOf(t.to)}</b> · {REASONS[t.reason]} · <time dateTime={t.at}>{clock(t.at)} KST</time>
              </span>
            </li>
          ))}
        </ol>
      ) : (
        <p className="empty">아직 총괄이 바뀐 적이 없습니다.</p>
      )}
      {state.handoff && (
        <div className="handoff" role="group" aria-label="인수인계 메모">
          <b>{aiName(state.handoff.ai)}의 인수인계 메모</b> <small><time dateTime={state.handoff.at}>{kstMinute(Date.parse(state.handoff.at))} KST</time></small>
          <p>{state.handoff.text}</p>
        </div>
      )}
    </article>
  )
}
