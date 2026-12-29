import { Fragment, useEffect, useEffectEvent, useRef, useState } from 'react'
import type { ViewProps } from '../App'
import { RANKS } from '../agents'
import { TIER_INFO, type AutonomyTier } from '../autonomy'
import { DIRECTS, DIVISIONS, isUnitId, type UnitId } from '../data'
import { api, signedIn } from '../kv'
import { exchange, type LiveActing } from '../live'
import { isRecord } from '../logic'
import Control3 from './Control3'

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
 * `#/wall` ‘자동 성과·혜택 공장’ 관제 화면(v2.27.0). 크롬(헤더·탭바·푸터)을 모두 숨긴 순수 AMOLED 매트 블랙(#060608) 전체화면.
 * 3칸 관제판이 주인공이고, v2.26.1부터 있던 조직도(서열·3실·8부·범례)는 아래에 접어 둔다.
 * box-shadow glow · backdrop-filter · 무한 @keyframes 애니메이션을 쓰지 않는다(border·정적 점만).
 * 로그인 세션이 있으면 화면이 보일 때만 60초마다 /api/live·/api/commands?pending=1을 읽어 지금 총괄과, 실제 running 작업이 있는 실·부 카드를 켠다.
 */
export default function Wall(props: ViewProps) {
  const { kv, live, link } = props
  const signed = signedIn(kv)
  const [duty, setDuty] = useState<LiveActing | null>(null)
  const [running, setRunning] = useState<UnitId[]>([])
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

  const active = duty ?? live.duty
  const card = (id: UnitId, name: string) => (
    <li key={id} className={running.includes(id) ? 'wall-card running' : 'wall-card'} data-unit={id}>
      <span className="wall-dot" aria-hidden="true" />
      <b>{name}</b>
    </li>
  )

  return (
    <div className="wall" data-testid="wall" onContextMenu={(e) => (e.target as Element).closest('.relay-panel') || e.preventDefault()}>
      <div className="wall-frame">
        <div className="wall-head">
          <h1>총괄 비서실</h1>
          <h2>자동 성과·혜택 공장</h2>
        </div>
        <Control3
          {...props}
          duty={active}
          onDuty={(next) => {
            turn.current++ // 바꾸기 전에 물어본 늦은 답이 바뀐 총괄을 되돌리지 않게 한다.
            setDuty(next)
          }}
        />
        <details className="wall-org">
          <summary>3실 8부 조직도</summary>
          {!signed && (
            <p className="wall-login">
              <span>로그인 필요 · 실시간 표시는 로그인 후 켜집니다</span>
              <span>(지금은 정적 조직도)</span>
            </p>
          )}
          <p className="wall-ceo">CEO (범용)</p>
          <p className="wall-ranks" aria-label="권한대행 서열">
            {RANK_NAMES.map((name, i) => (
              <Fragment key={name}>
                {i > 0 && <i aria-hidden="true"> → </i>}
                <span className={active && active.acting === RANKS[i].id ? 'now' : undefined}>{name}</span>
              </Fragment>
            ))}
          </p>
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
        </details>
        <p className="wall-links">
          <a className="wall-exit" {...link({ tab: 'org' })} aria-label="조직도로 돌아가기">
            조직도
          </a>
          <a {...link({ tab: 'overview' })}>
            상황판
          </a>
        </p>
      </div>
    </div>
  )
}
