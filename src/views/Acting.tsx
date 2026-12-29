import { useEffect, useState, type FormEvent } from 'react'
import { HEARTBEAT_TTL_MS, REASONS, actingOf, queueMode, rankOf, type Duty } from '../acting'
import { BRIDGE, CEO_ONLY, MUSE_LIMIT, RANKS, RANKED, SEALED, SEALED_LABEL, aiName, headOf, isTaskAi, type TaskAi } from '../agents'
import type { ViewProps } from '../App'
import { AUTONOMY_TIERS, isAutonomyLogEntry, tierShort, type AutonomyLogEntry } from '../autonomy'
import { modeOf } from '../data'
import { api, signedIn } from '../kv'
import { isPinned, type LiveActing } from '../live'
import { kstMinute } from '../logic'

const TTL_MINUTES = HEARTBEAT_TTL_MS / 60_000
const shortOf = (id: LiveActing['acting']) => RANKS.find((a) => a.id === id)!.short

/** 지금 총괄과 지시를 나눌 운영 모드. 연결하기 전에는 신호가 없으니 고른 운영 모드를 그대로 따른다. */
export function dutyOf({ state, live, now }: Pick<ViewProps, 'state' | 'live' | 'now'>) {
  const base: Duty = { agents: live.agents, mode: state.mode, now }
  const { acting, auto, transitions } = live.duty ?? { acting: actingOf(base), auto: true, transitions: [] }
  return { acting, auto, transitions, queue: queueMode({ ...base, manual: auto ? null : acting }, acting) }
}

/** 배지에 적는 지금 총괄. 서버가 알려 주기 전에는 고른 운영 모드를 실제 총괄처럼 적지 않는다. */
export const headLabel = ({ live }: Pick<ViewProps, 'live'>) => (live.duty ? `${shortOf(live.duty.acting)} 총괄` : '총괄 미확인')

export type ActingTone = 'on' | 'manual' | 'off' | 'unknown'

/** v2.26.1 헤더·배경화면의 권한대행 상태 배지. 예) ‘대행 ON · 피클’(초록) vs ‘수동 · 듀엣’(주황) vs ‘대행 OFF · 피클’(회색) */
export function actingBadgeOf(
  acting: boolean | undefined,
  duty: Pick<LiveActing, 'acting' | 'auto'> | null | undefined,
): { tone: ActingTone; label: string; detail: string } {
  if (!duty) return { tone: 'unknown', label: '총괄 미확인', detail: '지금 총괄 미확인' }
  const short = shortOf(duty.acting)
  const full = aiName(duty.acting)
  if (acting === false) return { tone: 'off', label: `대행 OFF · ${short}`, detail: `권한대행 OFF · 지금 총괄 ${full}` }
  if (!duty.auto) return { tone: 'manual', label: `수동 · ${short}`, detail: `권한대행 수동 고정 · 지금 총괄 ${full}` }
  return { tone: 'on', label: `대행 ON · ${short}`, detail: `권한대행 ON · 지금 총괄 ${full}` }
}

/** 헤더 배지를 누르면 상황판의 ‘권한대행 현황’ 카드로 내려간다. 좁은 화면에서 접혀 있으면 펼친다. */
export function openActingPanel() {
  setTimeout(() => {
    const details = document.querySelector<HTMLDetailsElement>('details.board-more')
    if (details && !details.open) details.querySelector<HTMLElement>(':scope > summary')?.click()
    setTimeout(() => document.querySelector<HTMLElement>('[aria-label="권한대행 현황"]')?.scrollIntoView?.({ block: 'start' }), 60)
  }, 0)
}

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
      <b>자동 승격</b> 연결한 상위 AI의 신호가 {TTL_MINUTES}분 넘게 끊기면 신호가 있는 다음 순위가 총괄을 맡습니다. 아무도 신호가 없으면 지금 맡은 AI의 다음 순위(피클 → 듀엣 → 뮤즈 → 닷츠)로 내려가고, 마지막 순위는 그대로 머뭅니다.
    </li>
    <li>
      <b>자동 복귀</b> 상위 AI가 신호를 한 번만 보내면 대행을 바로 풀고 총괄을 돌려줍니다. 뮤즈 → 듀엣 → 피클 순서로 올라갑니다. 잦은 핑퐁은 5분 쿨다운으로 막습니다.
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
        누르면 채팅 없이 바로 <code>POST /api/agent/acting</code>으로 총괄을 고정합니다. ‘자동 교대 ON’은 고정을 풀어 신호가 살아 있는 가장 높은 순위가 총괄을 맡게 합니다(아무도 신호가 없으면 지금 총괄의 다음 순위). 바뀐 총괄은 헤더 배지·조직도·인수인계 패킷(<code>/api/handover</code>)에 바로 반영됩니다.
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

const SWITCH: { id: LiveActing['acting'] | null; label: string }[] = [...RANKS.slice(0, 2).map(({ id, short }) => ({ id, label: short })), { id: null, label: '자동' }]

/** 첫 화면(채팅)과 상황판 맨 위의 한 번 터치 교대. 서버가 확인해 준 총괄만 눌린 것으로 보인다. */
export function DutySwitch({ live, kv }: Pick<ViewProps, 'live' | 'kv'>) {
  const [busy, setBusy] = useState<string>()
  const [failed, setFailed] = useState<{ id: LiveActing['acting'] | null; label: string }>()
  const { duty } = live
  if (!signedIn(kv)) return null
  const pick = async (to: (typeof SWITCH)[number]) => {
    setBusy(to.label)
    setFailed(undefined)
    if (!(await live.pin(to.id))) setFailed(to)
    setBusy(undefined)
  }
  const now = duty ? `${live.at ? '지금' : '마지막 확인'} ${shortOf(duty.acting)} 총괄 · ${duty.auto ? '자동 교대' : '고정'}` : '지금 총괄 확인 전'
  const missed = failed && !(duty && isPinned(duty, failed.id)) // 다시 읽어 보니 바뀌어 있으면 실패 안내를 거둔다.
  return (
    <div className="duty-switch" role="group" aria-label="총괄 한 번에 교대">
      <div className="duty-picks">
        {SWITCH.map((to) => (
          <button key={to.label} type="button" aria-pressed={Boolean(duty && isPinned(duty, to.id))} aria-label={to.id ? `총괄을 ${to.label}${to.id === 'claude' ? '으로' : '로'} 바꾸기` : '자동 교대로 되돌리기'} disabled={Boolean(busy)} onClick={() => void pick(to)}>
            {to.label}
          </button>
        ))}
      </div>
      <p className={missed ? 'error' : undefined} role="status">
        {busy ? `${busy} 전환 중…` : missed ? `${failed.label} 전환 실패 · ${now}` : now}
      </p>
    </div>
  )
}

const actorLabel = (actor: string) => (actor === 'ceo' ? '대표' : actor === 'auto' ? '자동 감지' : isTaskAi(actor) ? aiName(actor as TaskAi) : actor)

/** 실시간 연결을 켠 동안의 지금 총괄, 최근 전환, 수동 고정, 3색 자율 판단 기준·최근 기록 */
export default function ActingPanel(props: ViewProps) {
  const { state, live, now, ask, kv } = props
  const { acting, auto, transitions, queue } = dutyOf(props)
  const taker = headOf(queue)
  const today = kstMinute(now).slice(0, 10)
  const clock = (at: string) => {
    const stamp = kstMinute(Date.parse(at))
    return stamp.startsWith(today) ? stamp.slice(11) : stamp.slice(5)
  }
  const signed = signedIn(kv)
  const [showTest, setShowTest] = useState(false)
  const [testLogs, setTestLogs] = useState<AutonomyLogEntry[] | null>(null)
  const [loadingLogs, setLoadingLogs] = useState(false)
  const [probe, setProbe] = useState('')
  const [probeOpen, setProbeOpen] = useState(false)
  const [probeBusy, setProbeBusy] = useState(false)
  const [probeOut, setProbeOut] = useState<{ tier: string; text: string } | null>(null)

  const testTransitionCount = transitions.filter((t) => t.source === 'test').length
  const testDecisionCount = live.autonomy?.summary.testCount ?? 0
  const hasTest = testTransitionCount > 0 || testDecisionCount > 0
  const shownTransitions = showTest ? transitions : transitions.filter((t) => t.source !== 'test')
  const recent = live.autonomy?.recentDecisions ?? []
  const shownDecisions = showTest && testLogs ? testLogs.slice(0, 10) : recent

  async function loadTestLogs() {
    if (!signed) return
    setLoadingLogs(true)
    const { data } = await api('autonomy/logs?includeTest=1', kv.token)
    setLoadingLogs(false)
    if (data && Array.isArray(data.decisions)) setTestLogs((data.decisions as unknown[]).filter(isAutonomyLogEntry))
  }
  function toggleTest() {
    const next = !showTest
    setShowTest(next)
    if (next && testLogs === null) void loadTestLogs()
  }
  async function classifyProbe(e: FormEvent) {
    e.preventDefault()
    const text = probe.trim()
    if (!text || probeBusy || !signed) return
    setProbeBusy(true)
    setProbeOut(null)
    const { data, error } = await api('autonomy/triage', kv.token, { text, source: 'test' })
    setProbeBusy(false)
    if (!data) {
      setProbeOut({ tier: 'error', text: error ?? '분류하지 못했습니다.' })
      return
    }
    const inferred = typeof data.inferredIntent === 'string' ? ` · ${data.inferredIntent}` : ''
    setProbeOut({ tier: String(data.tier), text: `${String(data.label)} · 왜 ${String(data.reason)}${inferred}` })
    if (showTest) void loadTestLogs()
  }

  // 테스트 기록 수가 늘면(다른 화면·기기에서 생김) 펼친 상태에서 한 번 다시 읽는다.
  useEffect(() => {
    if (showTest && testLogs !== null && live.autonomy && live.autonomy.summary.testCount > testLogs.filter((l) => l.source === 'test').length) void loadTestLogs()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live.autonomy?.summary.testCount])

  return (
    <article className="card stack acting-panel" aria-label="권한대행 현황">
      <h3>권한대행 현황</h3>
      <p className={auto ? 'badge on' : 'badge warn'}><ActingNow {...props} /></p>
      <p className="note">
        {taker === acting
          ? 'AI를 정하지 않은 지시도 이 AI가 맡습니다.'
          : `AI를 정하지 않은 지시의 담당은 ${aiName(taker)}입니다. 고른 운영 모드의 AI가 먼저이고, 그 AI가 연결된 뒤 신호가 ${TTL_MINUTES}분 넘게 끊겨야 넘어갑니다.`}{' '}
        자동 판단은 권한대행 ON일 때만 합니다.
      </p>
      <div className="form-actions" role="group" aria-label="총괄 수동 고정">
        {RANKS.map((a) => (
          <button key={a.id} type="button" aria-pressed={!auto && acting === a.id} aria-label={`${a.name} 수동 고정`} onClick={() => ask(`${a.name}에게 총괄을 고정할까요? 풀 때까지 신호가 끊겨도 자동으로 바뀌지 않습니다.`, () => void live.pin(a.id))}>
            {a.short} 고정
          </button>
        ))}
        <button type="button" className={auto ? undefined : 'primary'} disabled={auto} onClick={() => void live.pin(null)}>고정 해제</button>
      </div>
      {shownTransitions.length ? (
        <ol className="orders" aria-label="최근 전환">
          {shownTransitions.map((t, i) => (
            <li key={`${t.at}-${t.to}-${i}`}>
              <span>
                <b>{shortOf(t.from)} → {shortOf(t.to)}</b> · {REASONS[t.reason]} · <time dateTime={t.at}>{clock(t.at)} KST</time>
                {t.source === 'test' && <> · <span className="badge">테스트</span></>}
                {t.detail && <small className="transition-detail">{t.detail}</small>}
              </span>
            </li>
          ))}
        </ol>
      ) : (
        <p className="empty">아직 총괄이 바뀐 적이 없습니다.</p>
      )}

      <section className="autonomy" aria-label="3색 자율 판단">
        <h4>3색 자율 판단 기준</h4>
        <ul className="autonomy-tiers" aria-label="3색 자율 판단 기준표">
          {AUTONOMY_TIERS.map((t) => (
            <li key={t.id}>
              <span className={`tier-dot ${t.id}`} aria-hidden="true" />
              <b>{t.label}</b> <small>{t.summary}</small>
            </li>
          ))}
        </ul>
        <p className="note">
          규칙이 먼저입니다. 권한대행 ON일 때만 서버가 분류·초안을 만들고, 결과는 모두 최근 보고와 아래 로그에 남깁니다. 빨강은 AI가 낮추지 못합니다.
        </p>

        <div className="autonomy-log-head">
          <h4>최근 자율 판단 로그</h4>
          {hasTest && (
            <button type="button" className="tiny" aria-pressed={showTest} onClick={toggleTest}>
              테스트 이력 보기
            </button>
          )}
        </div>
        {shownDecisions.length ? (
          <ol className="orders autonomy-log" aria-label="최근 자율 판단 로그">
            {shownDecisions.map((l) => (
              <li key={l.id}>
                <div>
                  <span className="autonomy-entry-head">
                    <b>{actorLabel(l.actor)}</b>
                    <span className={`badge tier-${l.tier}`}>{tierShort(l.tier)}</span>
                    {l.source === 'test' && <span className="badge">테스트</span>}
                    <span className="autonomy-preview">{l.commandPreview}</span>
                  </span>
                  <small>왜 {l.why} · 결정 {l.decision} · 실행 {l.actionTaken} · 남은 위험 {l.remainingRisk}</small>
                  {l.inferredIntent && <small>{l.inferredIntent}</small>}
                </div>
              </li>
            ))}
          </ol>
        ) : (
          <p className="empty">{showTest && loadingLogs ? '테스트 이력을 불러오는 중입니다.' : '아직 자율 판단 기록이 없습니다.'}</p>
        )}

        <div className="autonomy-test">
          <button type="button" className="tiny" aria-expanded={probeOpen} onClick={() => setProbeOpen((v) => !v)}>
            지금 분류 테스트
          </button>
          {probeOpen && (
            <>
              <form onSubmit={(e) => void classifyProbe(e)}>
                <input aria-label="분류 테스트 문장" placeholder="예: 카드 결제해 줘" value={probe} onChange={(e) => setProbe(e.target.value)} />
                <button type="submit" disabled={!signed || probeBusy || !probe.trim()}>{probeBusy ? '분류 중' : '분류 테스트'}</button>
              </form>
              {probeOut && (
                <p className={probeOut.tier === 'error' ? 'error' : 'autonomy-probe'} role="status">
                  {probeOut.text}
                </p>
              )}
              <p className="note">테스트 기록으로만 남고 실제 지시·보고·알림은 바뀌지 않습니다. 등록된 테스트 이력은 ‘테스트 이력 보기’에만 보입니다.</p>
            </>
          )}
        </div>
      </section>

      {state.handoff && (
        <div className="handoff" role="group" aria-label="인수인계 메모">
          <b>{aiName(state.handoff.ai)}의 인수인계 메모</b> <small><time dateTime={state.handoff.at}>{kstMinute(Date.parse(state.handoff.at))} KST</time></small>
          <p>{state.handoff.text}</p>
        </div>
      )}
    </article>
  )
}
