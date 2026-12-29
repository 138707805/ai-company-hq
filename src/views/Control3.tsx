import { useEffect, useEffectEvent, useRef, useState } from 'react'
import type { ViewProps } from '../App'
import TapTwiceButton, { TAP_HINT } from '../TapTwiceButton'
import RelayPanel from '../RelayPanel'
import { aiName, isLead, isTaskAi, rankShort, type LeadId } from '../agents'
import { remoteCommands, statusOf, type RemoteCommand } from '../commandStatus'
import { focusSoon } from '../focus'
import type { Route } from '../history'
import { UNAUTHORIZED, api, linkAfter, signedIn } from '../kv'
import { pinActing, readActing, type LiveActing } from '../live'
import { isRecord, kstDate, kstMinute } from '../logic'
import { agenda, expiring, leftOf, upcoming } from '../ops'
import { isRelayMessage, type RelayMessage } from '../relayBridge'
import { approvalsOf } from '../urgent'
import { actingBadgeOf } from './Acting'
import WallMail, { MAIL_BUTTON } from './WallMail'

const EVERY = 60_000
const MAX_JOBS = 5
const MAX_ROWS = 5
const SOON = 7

interface Row {
  key: string
  kind: '초안' | '검수' | '지시' | 'PR' | '마감' | '혜택'
  name: string
  /** 앱 안의 화면. PR은 GitHub(url)으로 나간다. */
  to?: Route
  url?: string
  approve?: () => void
}

/** 내가 눌러야 하는 것: 승인 대기 → 열린 PR → 7일 안 마감 → 7일 안에 만료되는 혜택. 모두 이미 받아 둔 값에서만 고른다. */
function waitingRows({ state, now, live, decide }: ViewProps, plans: ReturnType<typeof upcoming>): Row[] {
  const { reviews, alone, relays } = approvalsOf(state)
  const prs = live.events.filter((e) => e.kind === 'pr' || e.kind === 'merge') // 최신순이라 같은 PR은 첫 소식이 지금 상태다.
  return [
    ...reviews.map((p): Row => ({ key: `p-${p.id}`, kind: '초안', name: p.name, to: { tab: 'projects', status: 'review' }, approve: () => decide(p, 'approve') })),
    ...alone.map((i): Row => ({ key: `q-${i.id}`, kind: '검수', name: i.name, to: { tab: 'qa' } })),
    ...relays.map((c): Row => ({ key: `c-${c.id}`, kind: '지시', name: c.text, to: { tab: 'qa' } })),
    ...prs.filter((e, i) => e.state === 'open' && prs.findIndex((x) => x.url === e.url) === i).map((e): Row => ({ key: `g-${e.id}`, kind: 'PR', name: e.title, url: e.url })),
    ...plans.filter((i) => i.left.days <= SOON).map((i): Row => ({ key: `d-${i.id}`, kind: '마감', name: `${i.left.label} ${i.short ?? i.name}`, to: { tab: i.contestId ? 'contests' : 'schedule' } })),
    ...expiring(now, state.personal?.perks).flatMap((p): Row[] => {
      const { left } = leftOf({ at: p.at!, end: p.end }, now)
      return left.days <= SOON ? [{ key: `b-${p.name}`, kind: '혜택', name: `${left.label} ${p.short ?? p.name}`, to: { tab: 'benefits' } }] : []
    }),
  ]
}

/** 담당 AI. 맡긴 AI가 있으면 그 이름, 없으면 도구나 부로 클로드 코드인지 보고, 그것도 아니면 지금 총괄이다. */
export function workerOf({ ai = [], tool = '', division = '' }: Pick<RemoteCommand, 'ai' | 'tool' | 'division'>, head?: LeadId) {
  const named = ai.filter(isTaskAi).map((id) => (isLead(id) ? rankShort(id) : aiName(id)))
  if (named.length) return named.join('·')
  if (/claude code|클로드 코드/i.test(tool) || ['dev', 'contest', 'media'].includes(division)) return '클로드 코드'
  return head ? rankShort(head) : '총괄 미확인'
}
const changedAt = (c: RemoteCommand) => c.updatedAt ?? c.at

/**
 * v2.27.0 초단순 3칸 관제판: 내 결재 대기 · 진행 중 · 오늘 실적과 AI 쪽지함. `#/wall`과 상황판 맨 위가 함께 쓴다.
 * 결재 대기는 이 기기에 있는 값으로 그리고, 나머지 두 칸은 로그인한 동안 화면이 보일 때만 60초마다 읽는다.
 * 폰에서 버벅이지 않게 그림자·흐림·애니메이션 없이 테두리와 정적 점만 쓴다.
 * v2.27.3 wallMode(`/wall`)면 승인과 권한대행은 1.2초 안 두 번 탭(더블탭)해야 실행되고, 쪽지함은 벽 아래쪽에 열린다.
 * onJobs는 60초마다 읽은 끝나지 않은 지시를 넘긴다. 읽지 못했으면 undefined다.
 */
export default function Control3(props: ViewProps & { duty: LiveActing | null; onDuty: (duty: LiveActing) => void; wallMode?: boolean; onJobs?: (jobs?: RemoteCommand[]) => void }) {
  const { state, update, now, link, kv, setKv, live, duty, onDuty, wallMode, onJobs, announce } = props
  const signed = signedIn(kv)
  const [all, setAll] = useState(false)
  const [open, setOpen] = useState(false)
  const [jobs, setJobs] = useState<RemoteCommand[]>()
  const [done, setDone] = useState<number>()
  const [mail, setMail] = useState<RelayMessage[]>()
  const [errors, setErrors] = useState<{ jobs?: string; mail?: string }>({})
  const turn = useRef(0)
  /** 여기서 쪽지를 보내거나 표시할 때마다 는다. 그 전에 물어본 늦은 답이 방금 바꾼 목록을 되돌리지 않게 한다. */
  const edits = useRef(0)

  async function load() {
    const [mine, before] = [++turn.current, edits.current]
    const [going, finished, relay] = await Promise.all([
      api('commands?pending=1&limit=20&action=instruct', kv.token), // 승인·일정 기록이 20건을 채워 지시를 밀어내지 않게 지시만 받는다.
      api('commands?status=done&limit=100', kv.token),
      api('relay?limit=50&status=all', kv.token),
    ])
    if (mine !== turn.current) return
    if ([going, finished, relay].some((r) => r.error === UNAUTHORIZED)) setKv(linkAfter(UNAUTHORIZED))
    const list = going.data && [...remoteCommands(going.data.commands).values()]
    onJobs?.(list)
    if (list) {
      setJobs(list.sort((a, b) => Date.parse(changedAt(b)) - Date.parse(changedAt(a))).slice(0, MAX_JOBS))
    }
    const today = kstDate(Date.now())
    setDone(finished.data && [...remoteCommands(finished.data.commands).values()].filter((c) => c.updatedAt && kstDate(Date.parse(c.updatedAt)) === today).length)
    if (relay.data && Array.isArray(relay.data.messages) && before === edits.current) setMail(relay.data.messages.filter(isRelayMessage))
    setErrors({ jobs: going.error, mail: relay.error })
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
  function changeMail(message: RelayMessage) {
    edits.current++
    setMail((list = []) => (list.some((m) => m.id === message.id) ? list.map((m) => (m.id === message.id ? message : m)) : [message, ...list]))
  }

  // v2.26.2 두 번 연속 탭 권한대행 ON/OFF: 첫 탭은 안내만, 2.5초 안 두 번째 탭에 전환한다.
  const [armed, setArmed] = useState<'on' | 'off' | null>(null)
  const [switching, setSwitching] = useState(false)
  const [switchMsg, setSwitchMsg] = useState<{ text: string; error?: boolean } | null>(null)
  const armTimer = useRef<number | undefined>(undefined)
  const badge = actingBadgeOf(state.acting, duty)
  const actingOn = state.acting !== false && duty?.auto === true

  useEffect(() => () => window.clearTimeout(armTimer.current), [])

  async function switchActing(next: 'on' | 'off') {
    const current = duty?.acting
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
    if (changed) onDuty(changed)
    // 로컬 ‘권한대행 모드’ 값과 서버 auto를 함께 맞춰 배지를 즉시 초록(대행 ON)·회색(대행 OFF)으로 바꾼다.
    update('acting', next === 'on')
    // 전환 직후 /api/handover를 다시 읽어 서버 기준 상태로 표시를 맞춘다.
    const handover = await api('handover', kv.token)
    const packet = handover.data && isRecord(handover.data.packet) ? handover.data.packet : null
    const acting = packet && isRecord(packet.acting) ? packet.acting : null
    const ai = acting?.ai
    if (acting && isLead(ai) && typeof acting.auto === 'boolean') {
      onDuty({ acting: ai, auto: acting.auto, transitions: changed?.transitions ?? [] })
      if (acting.auto !== (next === 'on')) update('acting', acting.auto)
      setSwitchMsg({ text: acting.auto ? `대행 ON · 총괄 ${aiName(ai)}` : `대행 OFF · 총괄 ${aiName(ai)}` })
    } else {
      setSwitchMsg({ text: next === 'on' ? '대행 ON으로 전환했습니다' : '대행 OFF로 전환했습니다' })
    }
    setSwitching(false)
    void live.refresh() // 헤더 배지와 총괄 버튼도 바뀐 총괄을 바로 따르게 한다.
    window.clearTimeout(armTimer.current)
    armTimer.current = window.setTimeout(() => setSwitchMsg(null), 4000)
  }

  function tapActing() {
    if (!signed || switching) return
    window.clearTimeout(armTimer.current)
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

  function approved(approve: () => void) {
    approve()
    focusSoon('c3-wait') // 누른 버튼은 목록에서 사라진다.
  }

  const plans = upcoming(agenda(state, now))
  const next = plans.at(0)
  const rows = waitingRows(props, plans)
  const unread = signed ? mail?.filter((m) => m.status === 'unread').length : undefined
  const onFirstTap = () => announce(TAP_HINT)
  const toggle = {
    className: `wall-acting wall-switch tone-${badge.tone}`,
    children: (
      <>
        <span className="wall-dot" aria-hidden="true" />
        {badge.label}
      </>
    ),
  }
  const toggleLabel = (how: string) => `${badge.label} — ${signed ? `${how} 권한대행 ${actingOn ? 'OFF' : 'ON'} 전환` : '로그인하면 권한대행을 전환할 수 있습니다'}`
  const relay = <RelayPanel kv={kv} setKv={setKv} link={link} messages={mail} error={errors.mail} onChange={changeMail} />

  return (
    <section className="control3" aria-label="3칸 관제판">
      <div className="c3-grid">
        <section className="c3-box" aria-labelledby="c3-wait">
          <h3 id="c3-wait" tabIndex={-1}>
            내 결재 대기 <b>{rows.length}건</b>
          </h3>
          {next && (
            <a className="c3-due" {...link({ tab: next.contestId ? 'contests' : 'schedule' })}>
              <b>마감 {next.left.days ? `${next.left.days}일 전` : 'D-day'}</b> <span>{next.short ?? next.name}</span>
            </a>
          )}
          {rows.length ? (
            <ul aria-label="내 결재 대기 목록">
              {(all ? rows : rows.slice(0, MAX_ROWS)).map(({ key, kind, name, to, url, approve }) => (
                <li key={key}>
                  <a className="c3-row" {...(to ? link(to) : { href: url, target: '_blank', rel: 'noopener noreferrer' })}>
                    <span className="badge">{kind}</span> <span className="c3-name">{name}</span> {!approve && <span className="c3-go">확인</span>}
                  </a>
                  {approve &&
                    (wallMode ? (
                      <TapTwiceButton className="c3-go" label={`${name} 승인`} onTap={() => approved(approve)} onFirstTap={onFirstTap}>
                        승인
                      </TapTwiceButton>
                    ) : (
                      <button type="button" className="c3-go" aria-label={`${name} 승인`} onClick={() => approved(approve)}>
                        승인
                      </button>
                    ))}
                </li>
              ))}
            </ul>
          ) : (
            <p className="c3-none">대기 없음</p>
          )}
          {rows.length > MAX_ROWS && (
            <button type="button" className="c3-more" aria-expanded={all} onClick={() => setAll(!all)}>
              {all ? '접기' : `외 ${rows.length - MAX_ROWS}건`}
            </button>
          )}
          {!signed && <p className="c3-note">로그인 필요 · 지금은 이 기기에 저장된 값입니다</p>}
        </section>

        <section className="c3-box" aria-labelledby="c3-going">
          <h3 id="c3-going">진행 중</h3>
          {signed && jobs && jobs.length > 0 && (
            <ul aria-label="진행 중 작업">
              {jobs.map((c) => {
                const { label, tone } = statusOf(c.status)
                return (
                  <li key={c.id} className="c3-row">
                    <span className={`badge ${tone}`}>{label}</span> <span className="c3-name">{c.text}</span>{' '}
                    <small>
                      {workerOf(c, duty?.acting)} <time dateTime={changedAt(c)}>{kstMinute(Date.parse(changedAt(c))).slice(11)}</time>
                    </small>
                  </li>
                )
              })}
            </ul>
          )}
          {!signed ? (
            <p className="c3-none">로그인 필요</p>
          ) : errors.jobs ? (
            <p className="error" role="status">
              새로 읽지 못했습니다 · {errors.jobs}
            </p>
          ) : (
            !jobs?.length && <p className="c3-none">{jobs ? '진행 중인 작업 없음' : '불러오는 중'}</p>
          )}
        </section>

        <section className="c3-box" aria-labelledby="c3-today">
          <h3 id="c3-today">오늘 실적</h3>
          <p className="c3-done">
            <b>{signed && done !== undefined ? `${done}건` : '—'}</b> 완료·제출
          </p>
          <button id={MAIL_BUTTON} type="button" className="c3-mail" aria-haspopup={wallMode && 'dialog'} aria-expanded={open} aria-controls="relay-panel" onClick={() => setOpen(!open)}>
            AI 쪽지함 <b className={unread ? 'some' : undefined}>안 읽음 {unread ?? '—'}</b>
          </button>
          {wallMode ? (
            <TapTwiceButton {...toggle} label={toggleLabel('두 번 탭하면')} disabled={!signed || switching} onTap={() => void switchActing(actingOn ? 'off' : 'on')} onFirstTap={onFirstTap} />
          ) : (
            <button type="button" {...toggle} aria-disabled={!signed || switching} aria-label={toggleLabel('두 번 탭하면')} onClick={tapActing} />
          )}
          {switchMsg && (
            <p className={switchMsg.error ? 'wall-switch-msg error' : 'wall-switch-msg'} role="status">
              {switchMsg.text}
            </p>
          )}
        </section>
      </div>
      {open && (wallMode ? <WallMail onClose={() => setOpen(false)}>{relay}</WallMail> : relay)}
    </section>
  )
}
