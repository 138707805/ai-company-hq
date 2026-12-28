import { Fragment, useEffect, useEffectEvent, useRef, useState } from 'react'
import type { ViewProps } from '../App'
import { aiName, isLead, RANKS } from '../agents'
import { TIER_INFO, type AutonomyTier } from '../autonomy'
import { DIRECTS, DIVISIONS, isUnitId, type UnitId } from '../data'
import { api, signedIn } from '../kv'
import { exchange, pinActing, readActing, type LiveActing } from '../live'
import { isRecord } from '../logic'
import { actingBadgeOf } from './Acting'

/** 로그인한 동안 60초마다 /api/live(총괄·권한대행)와 /api/commands?pending=1(진행 중 작업)을 읽는다. */
const EVERY = 60_000

/** 하단 3색 자율 판단 범례: 자동 실행 · 1탭 대기 · 무조건 보류 */
const LEGEND: { id: AutonomyTier; label: string }[] = [
  { id: 'green', label: TIER_INFO.green.label },
  { id: 'yellow', label: TIER_INFO.yellow.short },
  { id: 'red', label: TIER_INFO.red.label },
]

/** 총괄 비서실 4각 서열: 피클 → 듀엣 → 뮤즈 → GPT 닷츠 */
const RANK_NAMES = RANKS.map((a) => (a.id === 'dots' ? a.name : a.short))

/**
 * v2.26.2 `#/wall` 실시간 블랙 조직도 배경화면 모드(Lively WebView 초경량).
 * 크롬(헤더·탭바·푸터·버튼)을 모두 숨긴 순수 AMOLED 매트 블랙(#060608) 전체화면.
 * box-shadow glow · backdrop-filter · 무한 @keyframes 애니메이션을 쓰지 않고(border·정적 점만),
 * 로그인 세션이 있으면 화면이 보일 때만 60초마다 /api/live·/api/commands?pending=1을 읽어 실제 running 작업이 있는 실·부 카드에만
 * 선명한 초록 테두리·초록 점을 켠다. 비로그인은 ‘로그인 필요’ 안내와 정적 조직도만 보여 준다(토큰·개인정보 0).
 */
export default function Wall({ state, kv, live, link, update }: Pick<ViewProps, 'state' | 'kv' | 'live' | 'link' | 'update'>) {
  const signed = signedIn(kv)
  const [duty, setDuty] = useState<LiveActing | null>(null)
  const [running, setRunning] = useState<UnitId[]>([])
  // v2.26.2 더블탭(2번 연속 탭) 권한대행 ON/OFF: 첫 탭은 안내만, 2.5초 안 두 번째 탭에 전환한다.
  const [armed, setArmed] = useState<'on' | 'off' | null>(null)
  const [switching, setSwitching] = useState(false)
  const [switchMsg, setSwitchMsg] = useState<{ text: string; error?: boolean } | null>(null)
  const armTimer = useRef<number | undefined>(undefined)
  const turn = useRef(0)

  async function load() {
    const mine = ++turn.current
    const [liveReply, commands] = await Promise.all([exchange(kv.token, 999_999_999, []), api('commands?pending=1', kv.token)])
    if (mine !== turn.current) return
    if (liveReply.data?.duty) setDuty(liveReply.data.duty)
    if (commands.data && Array.isArray(commands.data.commands)) {
      const list = commands.data.commands.filter(isRecord)
      setRunning([...new Set(list.filter((c) => c.status === 'running').map((c) => c.division).filter(isUnitId))])
    }
  }
  const loadNow = useEffectEvent(load)
  useEffect(() => {
    if (!signed) return
    const run = () => {
      if (!document.hidden) void loadNow()
    }
    run()
    const timer = setInterval(run, EVERY)
    document.addEventListener('visibilitychange', run)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', run)
    }
  }, [signed])

  // 잠금화면·홈 화면처럼 시계가 보이는 곳에 두는 그림이라 시계·날씨 위젯 자리(위 28%)와 앱 아이콘·독 자리(아래 36%)를 비운다.
  const badge = actingBadgeOf(state.acting, duty ?? live.duty)
  const active = duty ?? live.duty
  const actingOn = state.acting !== false && active?.auto === true

  function clearTimer() {
    if (armTimer.current !== undefined) {
      window.clearTimeout(armTimer.current)
      armTimer.current = undefined
    }
  }
  useEffect(() => clearTimer, [])

  async function switchActing(next: 'on' | 'off') {
    const current = (duty ?? live.duty)?.acting
    if (next === 'off' && !current) {
      setSwitchMsg({ text: '전환하지 못했습니다 · 지금 총괄을 확인할 수 없습니다', error: true })
      return
    }
    setSwitching(true)
    setSwitchMsg({ text: next === 'on' ? '권한대행 ON 전환 중…' : '권한대행 OFF 전환 중…' })
    // 기존 POST /api/agent/acting: ON은 고정을 풀어 자동 교대(null), OFF는 지금 총괄 AI를 수동 고정(총괄 유지)
    const reply = await pinActing(kv.token, next === 'on' ? null : current!)
    if (!reply.data) {
      setSwitching(false)
      setSwitchMsg({ text: `전환하지 못했습니다 · ${reply.error ?? '서버에 연결하지 못했습니다'}`, error: true })
      return
    }
    const changed = readActing(reply.data)
    if (changed) setDuty(changed)
    // 로컬 ‘권한대행 모드’ 값과 서버 auto를 함께 맞춰 배지를 즉시 초록(대행 ON)·회색(대행 OFF)으로 바꾼다.
    update('acting', next === 'on')
    // 전환 직후 /api/handover를 다시 읽어 서버 기준 상태로 표시를 맞춘다.
    const handover = await api('handover', kv.token)
    const packet = handover.data && isRecord(handover.data.packet) ? handover.data.packet : null
    const acting = packet && isRecord(packet.acting) ? packet.acting : null
    const ai = acting?.ai
    if (acting && isLead(ai) && typeof acting.auto === 'boolean') {
      setDuty((prev) => ({ acting: ai, auto: acting.auto as boolean, transitions: prev?.transitions ?? changed?.transitions ?? [] }))
      if (acting.auto !== (next === 'on')) update('acting', acting.auto)
      setSwitchMsg({ text: acting.auto ? `대행 ON · 총괄 ${aiName(ai)}` : `대행 OFF · 총괄 ${aiName(ai)}` })
    } else {
      setSwitchMsg({ text: next === 'on' ? '대행 ON으로 전환했습니다' : '대행 OFF로 전환했습니다' })
    }
    setSwitching(false)
    clearTimer()
    armTimer.current = window.setTimeout(() => setSwitchMsg(null), 4000)
  }

  function tapActing() {
    if (!signed || switching) return
    clearTimer()
    if (armed) {
      const next = armed
      setArmed(null)
      void switchActing(next)
      return
    }
    const next: 'on' | 'off' = actingOn ? 'off' : 'on'
    setArmed(next)
    setSwitchMsg({ text: `한 번 더 누르면 대행 ${next === 'on' ? 'ON' : 'OFF'} 전환 (2.5초)` })
    armTimer.current = window.setTimeout(() => {
      setArmed(null)
      setSwitchMsg((m) => (m && m.text.startsWith('한 번 더') ? null : m))
    }, 2500)
  }
  const card = (id: UnitId, name: string) => (
    <li key={id} className={running.includes(id) ? 'wall-card running' : 'wall-card'} data-unit={id}>
      <span className="wall-dot" aria-hidden="true" />
      <b>{name}</b>
    </li>
  )

  return (
    <div className="wall" data-testid="wall" onContextMenu={(e) => e.preventDefault()}>
      <div className="wall-frame">
        <div className="wall-head">
          <p className="wall-ceo">CEO (범용)</p>
          <section className="wall-secretariat" aria-label="총괄 비서실">
            <h1>총괄 비서실</h1>
            <p className="wall-ranks" aria-label="권한대행 서열">
              {RANK_NAMES.map((name, i) => (
                <Fragment key={name}>
                  {i > 0 && <i aria-hidden="true"> → </i>}
                  <span className={active && active.acting === RANKS[i].id ? 'now' : undefined}>{name}</span>
                </Fragment>
              ))}
            </p>
            <button
              type="button"
              className={`wall-acting wall-switch tone-${badge.tone}`}
              aria-disabled={!signed || switching}
              aria-label={`${badge.label} — ${signed ? `두 번 탭하면 권한대행 ${actingOn ? 'OFF' : 'ON'} 전환` : '로그인하면 권한대행을 전환할 수 있습니다'}`}
              onClick={tapActing}
            >
              <span className="wall-dot" aria-hidden="true" />
              {badge.label}
              <small>{badge.detail}</small>
            </button>
            {switchMsg && (
              <p className={switchMsg.error ? 'wall-switch-msg error' : 'wall-switch-msg'} role="status">
                {switchMsg.text}
              </p>
            )}
          </section>
        </div>
        {!signed && (
          <p className="wall-login">
            <span>로그인 필요 · 실시간 표시는 로그인 후 켜집니다</span>
            <span>(지금은 정적 조직도)</span>
          </p>
        )}
        <section className="wall-group" aria-label="직속 3실">
          <p className="wall-caption">직속 3실</p>
          <ul className="wall-row">{DIRECTS.map((d) => card(d.id, d.name))}</ul>
        </section>
        <section className="wall-group" aria-label="실무 8부">
          <p className="wall-caption">실무 8부</p>
          <ul className="wall-grid">{DIVISIONS.map((d) => card(d.id, d.name))}</ul>
        </section>
        <ul className="wall-legend" aria-label="3색 자율 판단 범례">
          {LEGEND.map((t) => (
            <li key={t.id}>
              <span className={`tier-dot ${t.id}`} aria-hidden="true" />
              {t.label}
            </li>
          ))}
        </ul>
      </div>
      <a className="wall-exit" {...link({ tab: 'org' })} aria-label="조직도로 돌아가기">
        조직도
      </a>
    </div>
  )
}
