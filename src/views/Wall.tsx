import { Fragment, useEffect, useEffectEvent, useRef, useState } from 'react'
import type { ViewProps } from '../App'
import { RANKS } from '../agents'
import { TIER_INFO, type AutonomyTier } from '../autonomy'
import type { RemoteCommand } from '../commandStatus'
import { DIRECTS, DIVISIONS, isUnitId, type UnitId } from '../data'
import { outsideHash } from '../history'
import { api, signedIn } from '../kv'
import { exchange, type LiveActing } from '../live'
import { isRecord } from '../logic'
import { actingBadgeOf } from './Acting'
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

/** 벽 창이 흰 화면으로 바뀌지 않게, `#/wall` 안에서 앱의 다른 화면으로 가는 링크는 모두 새 창으로 연다. v2.27.2: `/wall` 경로에서 연 새 창도 뿌리(`/`)의 주소로 열어 벽에 끌려가지 않게 한다. */
const outside: ViewProps['link'] = (to) => ({ href: new URL(outsideHash(to), `${location.origin}/`).href, target: '_blank', rel: 'noopener noreferrer', onClick: () => {} })

/**
 * v2.27.1 4AI 실시간 점등 바: 지금 총괄과 진행 중(running)인 지시를 맡은 AI만 초록이다.
 * 맡길 AI를 적지 않은 지시(클로드 코드 작업 등)는 어느 칩에도 켜지 않는다. 로그인 전이거나 서버가 답하지 않았으면 확인 중으로 적는다.
 */
function AiBar({ duty, jobs }: { duty: LiveActing | null; jobs?: RemoteCommand[] }) {
  const working = new Set(jobs?.filter((c) => c.status === 'running').flatMap((c) => c.ai ?? []))
  return (
    <section className="wall-ais" aria-label="4AI 실시간 상태">
      <p className={`wall-now ${duty ? (duty.auto ? 'on' : 'manual') : 'unknown'}`}>
        <span className="wall-lamp" aria-hidden="true" />
        {duty ? actingBadgeOf(undefined, duty).label : '총괄 확인 중'}
      </p>
      <ul>
        {RANKS.map(({ id, short }) => {
          const lit = duty?.acting === id ? '총괄' : working.has(id) ? '작업 중' : undefined
          return (
            <li key={id} className={lit && 'on'} data-ai={id}>
              <span className="wall-lamp" aria-hidden="true" />
              <b>{short}</b> <span>{lit ?? (duty && jobs ? '대기' : '확인 중')}</span>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

/**
 * `#/wall` ‘자동 성과·혜택 공장’ 관제 화면(v2.27.0). 크롬(헤더·탭바·푸터)을 모두 숨긴 순수 AMOLED 매트 블랙(#060608) 전체화면.
 * v2.27.1부터 위쪽 22dvh는 시계·날씨 위젯 자리로 비우고, 그 아래에 4AI 점등 바와 3칸 관제판을 둔다. v2.26.1부터 있던 조직도(서열·3실·8부·범례)는 아래에 접어 둔다.
 * box-shadow glow · backdrop-filter · 무한 @keyframes 애니메이션을 쓰지 않는다(border·정적 점만).
 * 로그인 세션이 있으면 화면이 보일 때만 60초마다 /api/live·/api/commands?pending=1을 읽어 지금 총괄과, 실제 running 작업이 있는 실·부 카드를 켠다.
 */
export default function Wall(props: ViewProps) {
  const { kv, live, connect } = props
  const signed = signedIn(kv)
  const [duty, setDuty] = useState<LiveActing | null>(null)
  const [running, setRunning] = useState<UnitId[]>([])
  const [jobs, setJobs] = useState<RemoteCommand[]>()
  /** 마지막으로 물었을 때 총괄을 답받지 못했다. 옛 총괄을 초록으로 켜 두지 않는다. */
  const [lost, setLost] = useState(false)
  const turn = useRef(0)

  async function load() {
    const mine = ++turn.current
    const [liveReply, commands] = await Promise.all([exchange(kv.token, 999_999_999, []), api('commands?pending=1', kv.token)])
    if (mine !== turn.current) return
    if (liveReply.data?.duty) setDuty(liveReply.data.duty)
    setLost(!liveReply.data?.duty)
    if (commands.data && Array.isArray(commands.data.commands)) {
      const list = commands.data.commands.filter(isRecord)
      setRunning([...new Set(list.filter((c) => c.status === 'running').map((c) => c.division).filter(isUnitId))])
    }
  }
  const loadNow = useEffectEvent(load)
  const recheck = useEffectEvent(() => void connect(''))
  useEffect(() => {
    if (!signed) {
      // 로그인은 새 창(보안실)에서 하므로, 벽으로 돌아오면 로그인됐는지 다시 본다.
      const back = () => {
        if (!document.hidden) recheck()
      }
      document.addEventListener('visibilitychange', back)
      return () => document.removeEventListener('visibilitychange', back)
    }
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
        <AiBar duty={signed && !lost ? active : null} jobs={signed ? jobs : undefined} />
        <div className="wall-head">
          <h1>총괄 비서실</h1>
          <h2>자동 성과·혜택 공장</h2>
        </div>
        <Control3
          {...props}
          link={outside}
          wallMode
          duty={active}
          onDuty={(next) => {
            turn.current++ // 바꾸기 전에 물어본 늦은 답이 바뀐 총괄을 되돌리지 않게 한다.
            setDuty(next)
            setLost(false)
          }}
          onJobs={setJobs}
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
          <a className="wall-exit" {...outside({ tab: 'org' })} aria-label="조직도로 돌아가기">
            조직도
          </a>
          <a {...outside({ tab: 'overview' })}>
            상황판
          </a>
        </p>
      </div>
    </div>
  )
}
