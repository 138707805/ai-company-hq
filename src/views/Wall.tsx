import { Fragment, useEffect, useEffectEvent, useRef, useState } from 'react'
import type { ViewProps } from '../App'
import { RANKS } from '../agents'
import { TIER_INFO, type AutonomyTier } from '../autonomy'
import { DIRECTS, DIVISIONS, isUnitId, type UnitId } from '../data'
import { api, signedIn } from '../kv'
import { exchange, type LiveActing } from '../live'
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
 * v2.26.1 `#/wall` 실시간 블랙 조직도 배경화면 모드.
 * 크롬(헤더·탭바·푸터·버튼)을 모두 숨긴 순수 AMOLED 매트 블랙(#060608) 전체화면.
 * 로그인 세션이 있으면 /api/live·/api/commands?pending=1을 60초마다 읽어, 실제 running 작업이 있는 실·부 카드에만
 * 은은한 초록 테두리·초록 점(pulse)을 켠다. 비로그인은 ‘로그인 필요’ 안내와 정적 조직도만 보여 준다(토큰·개인정보 0).
 */
export default function Wall({ state, kv, live, link }: Pick<ViewProps, 'state' | 'kv' | 'live' | 'link'>) {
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

  // 잠금화면·홈 화면처럼 시계가 보이는 곳에 두는 그림이라 시계 자리는 비워 두고(위 27%) 독 자리(아래 22%)도 비운다.
  const badge = actingBadgeOf(state.acting, duty ?? live.duty)
  const active = duty ?? live.duty
  const card = (id: UnitId, name: string) => (
    <li key={id} className={running.includes(id) ? 'wall-card running' : 'wall-card'} data-unit={id}>
      <span className="wall-dot" aria-hidden="true" />
      <b>{name}</b>
    </li>
  )

  return (
    <div className="wall" data-testid="wall">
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
            <p className={`wall-acting tone-${badge.tone}`} role="status">
              <span className="wall-dot" aria-hidden="true" />
              {badge.label}
              <small>{badge.detail}</small>
            </p>
          </section>
        </div>
        {!signed && <p className="wall-login">로그인 필요 · 실시간 표시는 로그인 후 켜집니다 (지금은 정적 조직도)</p>}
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
