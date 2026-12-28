import { useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react'
import type { ViewProps } from '../App'
import Artifacts from '../Artifacts'
import CommandDetail, { type DetailCommand } from '../CommandDetail'
import { APPROVAL_NOTICE, chatBubbles, chatMessages, isInstruction, riskyInstruction, riskyIntent, type Bubble, type ChatMessage } from '../chat'
import { assigneeName, classify, toolOf } from '../commands'
import { remoteCommands, type RemoteCommand } from '../commandStatus'
import Icon from '../Icon'
import { UNAUTHORIZED, api, linkAfter, signedIn } from '../kv'
import { isRecord, kstMinute, mergeProjects } from '../logic'
import { LoginForm } from '../Login'
import { nextPickup, pickupLabel } from '../pickup'
import { ProviderChain } from '../ProviderStatus'
import { providerName } from '../providers'
import { useProviders } from '../useProviders'
import { usePush } from '../push'
import { urgentOf } from '../urgent'
import { DutySwitch } from './Acting'

/** 켜 둔 화면에서도 서버가 바꾼 상태(부서 보고·완료)를 따라가도록 45초마다, 화면에 돌아올 때 한 번 더 읽는다. */
const EVERY = 45_000

const TONE: Record<string, string> = { 대기: 'badge', '진행 중': 'badge review', 완료: 'badge on', '보류 · 승인 필요': 'badge wait' }
const toneOf = (status?: string) => TONE[status ?? ''] ?? 'badge'

/** 검색어와 겹치는 글자에 <mark>를 씌운다. hit는 전체 검색 결과에서 몇 번째인지(0부터)다. */
function marked(text: string, needle: string, hits: { start: number; hit: number }[], active: number): ReactNode {
  if (!needle || !hits.length) return text
  const out: ReactNode[] = []
  let at = 0
  for (const { start, hit } of hits) {
    if (start < at) continue
    if (start > at) out.push(text.slice(at, start))
    out.push(
      <mark key={`h-${hit}`} data-hit={hit} className={hit === active ? 'hit active' : 'hit'}>
        {text.slice(start, start + needle.length)}
      </mark>,
    )
    at = start + needle.length
  }
  if (at < text.length) out.push(text.slice(at))
  return out
}

/** 말풍선 하나. 대표는 오른쪽, 비서실은 왼쪽이고 결과물 버튼도 말풍선 안에 바로 둔다. 지시·보고 말풍선은 누르면 상세 창을 연다. */
function BubbleItem({ bubble, onOpen, needle, hits, active }: { bubble: Bubble; onOpen: (detail: DetailCommand) => void; needle: string; hits: { start: number; hit: number }[]; active: number }) {
  const open = bubble.detail ? () => onOpen(bubble.detail!) : undefined
  const hasDetail = Boolean(bubble.detail)
  const textRef = useRef<HTMLParagraphElement>(null)
  const [clamped, setClamped] = useState(false)
  // v2.26.2 다섯 줄을 넘어 실제로 잘린 글에만 ‘전체 전문 보기’ 버튼을 보여 준다(짧은 글에는 버튼 없이 말풍선만).
  useLayoutEffect(() => {
    const el = textRef.current
    if (!el || !hasDetail) {
      setClamped(false)
      return
    }
    const check = () => setClamped(el.scrollHeight > el.clientHeight + 1)
    check()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(check)
    observer.observe(el)
    return () => observer.disconnect()
  }, [bubble.text, hasDetail])
  const onKeyDown = (e: KeyboardEvent) => {
    if (!open || (e.target as HTMLElement).closest('button, a')) return
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      open()
    }
  }
  return (
    <li className={`chat-row ${bubble.side}`} data-kind={bubble.kind} data-side={bubble.side}>
      <article className={open ? 'bubble openable' : 'bubble'} aria-label={bubble.side === 'right' ? '대표 말풍선' : '비서실 말풍선'} tabIndex={open ? 0 : undefined} onClick={open} onKeyDown={onKeyDown}>
        <p className="bubble-meta">
          <b>{bubble.side === 'right' ? '대표' : (bubble.sender ?? '총괄 비서실')}</b>
          {bubble.urgent && <span className="badge urgent">긴급</span>}
          {bubble.status && <span className={toneOf(bubble.status)}>{bubble.status}</span>}
          <time dateTime={bubble.at}>{kstMinute(Date.parse(bubble.at))}</time>
        </p>
        <p ref={textRef} className={hasDetail ? 'bubble-text clamp' : 'bubble-text'}>{marked(bubble.text, needle, hits, active)}</p>
        {bubble.artifacts && bubble.artifacts.length > 0 && <Artifacts artifacts={bubble.artifacts} />}
        {bubble.via && <small className="bubble-via">{bubble.via === 'ai' ? `${providerName(bubble.provider)}${bubble.model ? ` ${bubble.model}` : ''}` : bubble.via === 'instant' ? '실행 완료 · 즉시 처리 · 0원 서버' : '규칙 기반 요약 · Workers AI 미사용'}</small>}
        {open && clamped && (
          <button
            type="button"
            className="bubble-open"
            onClick={(e) => {
              e.stopPropagation()
              open()
            }}
            aria-label={`‘${bubble.text.slice(0, 40)}’ 상세 보기`}
          >
            전체 전문 보기
          </button>
        )}
      </article>
    </li>
  )
}

/** 말풍선마다 검색어에 맞는 위치. 순서는 화면에 그려지는 말풍선 순서다. */
function findHits(bubbles: Bubble[], needle: string) {
  const hits: { key: string; start: number }[] = []
  const byKey = new Map<string, { start: number; hit: number }[]>()
  if (!needle) return { hits, byKey }
  for (const b of bubbles) {
    const lower = b.text.toLowerCase()
    let from = 0
    while (from <= lower.length) {
      const at = lower.indexOf(needle, from)
      if (at < 0) break
      const list = byKey.get(b.key) ?? []
      list.push({ start: at, hit: hits.length })
      byKey.set(b.key, list)
      hits.push({ key: b.key, start: at })
      from = at + needle.length
    }
  }
  return { hits, byKey }
}

export default function Chat({ kv, setKv, connect, announce, state, now, link, live }: ViewProps) {
  const signed = signedIn(kv)
  const providers = useProviders(kv)
  const push = usePush({ kv, setKv })
  // 폰 푸시 구독이 0대이고 서버가 알림을 보낼 수 있을 때만, 채팅 홈 맨 위에 1줄로 ‘켜기’를 권유한다.
  const nudge = signed && push.configured === true && push.count === 0 && !push.on
  const [messages, setMessages] = useState<ChatMessage[]>()
  const [commands, setCommands] = useState<RemoteCommand[]>([])
  const [error, setError] = useState<string>()
  const [text, setText] = useState('')
  const [force, setForce] = useState(false)
  // v2.26.1 긴급 명령 토글(기본 OFF). 켜면 priority: 'urgent'로 보내고 보낸 뒤에는 다시 끈다.
  const [urgentOn, setUrgentOn] = useState(false)
  const [sending, setSending] = useState(false)
  const [loading, setLoading] = useState(false)
  const [detail, setDetail] = useState<DetailCommand | null>(null)
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const [nearBottom, setNearBottom] = useState(true)
  // v2.25.2 카톡형 채팅방: 검색 바와 AI 배지·기술 안내는 기본 접힘, 아이콘을 누르면 펼친다.
  const [searchOpen, setSearchOpen] = useState(false)
  const [infoOpen, setInfoOpen] = useState(false)
  const turn = useRef(0)
  const list = useRef<HTMLOListElement>(null)
  const card = useRef<HTMLElement>(null)

  async function load() {
    const mine = ++turn.current
    setLoading(true)
    const [chat, log] = await Promise.all([api('chat', kv.token), api('commands?action=instruct&limit=60', kv.token)])
    if (mine !== turn.current) return
    setLoading(false)
    for (const reply of [chat, log]) if (reply.error === UNAUTHORIZED) setKv(linkAfter(reply.error))
    if (chat.error) setError(chat.error)
    else setError(undefined)
    if (chat.data) setMessages(chatMessages(chat.data.messages))
    if (log.data) setCommands([...remoteCommands(log.data.commands).values()])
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

  const bubbles = useMemo(() => chatBubbles(commands, messages ?? [], now), [commands, messages, now])
  const needle = query.trim().toLowerCase()
  const { hits, byKey } = useMemo(() => findHits(bubbles, needle), [bubbles, needle])
  const activeIndex = hits.length ? Math.min(active, hits.length - 1) : 0

  /** 말풍선 영역(안에서 스크롤)을 맨 아래로. smooth면 부드럽게 내려간다. */
  function toBottom(smooth: boolean) {
    const box = card.current
    if (!box) return
    if (smooth && typeof box.scrollTo === 'function') box.scrollTo({ top: box.scrollHeight, behavior: 'smooth' })
    else box.scrollTop = box.scrollHeight
  }
  // 열릴 때와 새 말풍선이 도착할 때마다 마지막 대화가 보이게 맨 아래로 내린다.
  const bubbleCount = bubbles.length
  useEffect(() => {
    if (bubbleCount > 0) {
      setNearBottom(true)
      toBottom(false)
    }
  }, [bubbleCount])

  // 헤더 높이를 CSS 변수로 넘겨 미니 바가 헤더 바로 아래에 붙어 있게 한다.
  useEffect(() => {
    const header = document.querySelector<HTMLElement>('header.top')
    if (!header) return
    const set = () => document.documentElement.style.setProperty('--top-h', `${header.getBoundingClientRect().height}px`)
    set()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(set)
    observer.observe(header)
    return () => observer.disconnect()
  }, [])

  // 말풍선 영역을 위로 올려 읽는 중이면 ‘맨 아래로’ 버튼을 보여 준다.
  function onChatScroll() {
    const box = card.current
    if (!box) return
    setNearBottom(box.scrollHeight - box.scrollTop - box.clientHeight < 80)
  }

  /** 검색 아이콘: 검색 바를 접거나 펼친다. 접을 때는 검색어도 지운다. */
  function toggleSearch() {
    if (searchOpen) search('')
    setSearchOpen(!searchOpen)
  }

  // 검색 결과의 현재 위치로 이동한다.
  useEffect(() => {
    if (!needle || !hits.length) return
    list.current?.querySelector<HTMLElement>(`mark[data-hit="${activeIndex}"]`)?.scrollIntoView?.({ block: 'center', behavior: 'smooth' })
  }, [activeIndex, needle, hits.length])

  function search(next: string) {
    setQuery(next)
    setActive(0)
  }
  function jump(step: number) {
    if (!hits.length) return
    setActive((activeIndex + step + hits.length) % hits.length)
  }

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const value = text.trim()
    if (!value || sending) return
    setSending(true)
    setError(undefined)
    const urgent = urgentOn
    const { data, error: failed } = await api('chat', kv.token, { text: value, ...(force && { instruct: true }), ...(urgent && { priority: 'urgent' }) })
    setSending(false)
    if (failed) {
      if (failed === UNAUTHORIZED) setKv(linkAfter(failed))
      setError(failed)
      return
    }
    setText('')
    if (urgent) setUrgentOn(false)
    const instruction = data?.instruction === true
    const triage = data?.triage && isRecord(data.triage) ? `${String(data.triage.label ?? '')} · ${String(data.triage.reason ?? '')}` : ''
    announce(
      data?.status === 'blocked'
        ? '보류로 접수했습니다. 대표 승인 전에는 실행하지 않습니다.'
        : urgent
          ? `긴급 접수 · 1차 분류 ${triage || '완료'} · 즉시 푸시 시도`
          : instruction
            ? '지시를 접수했습니다. 부서가 처리하면 채팅에 보고가 붙습니다.'
            : '비서실이 답했습니다.',
    )
    await load()
  }

  const urgent = urgentOf(state, now)
  // v2.26.2 다음 수거 예상: 실제 감시기 경계(:14 · :29 · :44 · :59) 중 지금 이후 다음 경계
  const pickup = pickupLabel(nextPickup(now))
  const activeCount = mergeProjects(state.projects).filter((p) => p.status === 'active').length
  const trimmed = text.trim()
  const hint = !trimmed
    ? ''
    : riskyIntent(trimmed)
      ? force || riskyInstruction(trimmed)
        ? '승인이 필요한 일이라 보류로 접수돼요. 승인 전에는 실행하지 않아요.'
        : APPROVAL_NOTICE
      : force || isInstruction(trimmed)
        ? `실행 지시로 접수돼요 · 담당: ${assigneeName(classify(trimmed), trimmed)}${toolOf(classify(trimmed)) ? ` · 도구: ${toolOf(classify(trimmed))}` : ''}`
        : '질문으로 바로 답해요. 지시로 보내려면 ‘지시로 보내기’를 체크하세요.'

  return (
    <>
      <div className="chat-room">
        <div className="chat-top">
          <h2 className="sr">비서실 채팅</h2>
          <a className="chat-mini" {...link({ tab: 'overview' })} aria-label={`결재 ${urgent.approval} · D-7 ${urgent.due} · 가동 ${activeCount} — 상황판 열기`}>
            <span>
              결재 <b>{urgent.approval}</b>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              D-7 <b>{urgent.due}</b>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              가동 <b>{activeCount}</b>
            </span>
          </a>
          {signed && (
            <>
              <button type="button" className="chat-icon" aria-label="대화 검색" aria-expanded={searchOpen} aria-controls="chat-search" onClick={toggleSearch}>
                <Icon name="search" />
              </button>
              <button type="button" className="chat-icon" aria-label="채팅 안내" aria-expanded={infoOpen} aria-controls="chat-info" onClick={() => setInfoOpen(!infoOpen)}>
                <Icon name="info" />
              </button>
            </>
          )}
        </div>

        <DutySwitch live={live} kv={kv} />
        {signed && (
          <p className="chat-eta" title="피클 명령큐 감시기는 매시 :14 · :29 · :44 · :59(15분 주기)에 대기 지시를 수거합니다. 지금 이후 다음 경계로 계산한 예상 시각입니다.">
            {pickup}
          </p>
        )}

      {nudge && (
        <div className="push-nudge" role="region" aria-label="잠금화면 완료 알림 안내">
          <span>잠금화면 완료 알림 받기 ·</span>
          <button type="button" className="push-nudge-on" aria-busy={push.busy} onClick={push.enable}>
            켜기
          </button>
          {push.message?.text && (
            <span role="status" className={push.message.error ? 'push-nudge-msg error' : 'push-nudge-msg'}>
              {push.message.text}
            </span>
          )}
        </div>
      )}

      {!signed ? (
        <div className="card stack">
          <p>로그인하면 서버에 저장된 지시·보고와 대화를 불러오고, 채팅으로 바로 지시할 수 있어요.</p>
          <LoginForm id="chat-token" label="비서실 채팅 로그인" submit="로그인" connect={connect} onLogin={() => undefined} />
        </div>
      ) : (
        <>
          {error && (
            <p className="error" role="alert">
              {error} <button type="button" onClick={() => void load()}>다시 시도</button>
            </p>
          )}
          {searchOpen && (
            <div className="chat-search-wrap" id="chat-search">
              <div className="chat-search" role="search">
                <input
                  type="search"
                  aria-label="대화 검색"
                  placeholder="대화 내용에서 찾기"
                  value={query}
                  onChange={(e) => search(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      jump(e.shiftKey ? -1 : 1)
                    } else if (e.key === 'Escape') {
                      search('')
                    }
                  }}
                  maxLength={100}
                  autoComplete="off"
                  enterKeyHint="search"
                  autoFocus
                />
                {needle && (
                  <span className="chat-search-count" role="status" aria-live="polite">
                    {hits.length ? `${activeIndex + 1}/${hits.length}` : '0건'}
                  </span>
                )}
                <button type="button" aria-label="이전 검색 결과" disabled={!hits.length} onClick={() => jump(-1)}>
                  이전
                </button>
                <button type="button" aria-label="다음 검색 결과" disabled={!hits.length} onClick={() => jump(1)}>
                  다음
                </button>
              </div>
            </div>
          )}
          {infoOpen && (
            <div className="chat-info" id="chat-info" role="region" aria-label="채팅 안내">
              <ProviderChain providers={providers} />
              <p className="note">대화는 서버 KV(hq:chat)에 최근 60건까지 저장합니다. 즉석 응답은 0원 폴백(Workers AI → Groq → OpenRouter :free → Gemini)으로 답하고, 모두 실패하면 규칙 기반 요약으로 답합니다. 결제·전화·외부 발송·삭제·최종 제출은 채팅에서 실행하지 않고, 지시면 보류로 남깁니다.</p>
            </div>
          )}
          <section className="card chat-card" aria-label="비서실 채팅 말풍선" ref={card} aria-busy={loading} onScroll={onChatScroll}>
            {bubbles.length ? (
              <ol className="chat-log" aria-label="비서실 채팅 대화" ref={list}>
                {bubbles.map((b) => (
                  <BubbleItem key={b.key} bubble={b} onOpen={setDetail} needle={needle} hits={byKey.get(b.key) ?? []} active={activeIndex} />
                ))}
              </ol>
            ) : (
              <p className="empty">{messages === undefined ? '대화를 불러오는 중이에요.' : '아직 대화가 없습니다. 아래에 메시지를 보내 보세요.'}</p>
            )}
          </section>
          {!nearBottom && (
            <button type="button" className="chat-down" aria-label="맨 아래로" onClick={() => toBottom(true)}>
              ↓ 맨 아래로
            </button>
          )}
          <form className="card chat-form" aria-label="비서실 채팅 보내기" onSubmit={send}>
            <div className="chat-send-row">
              <input id="chat-input" aria-label="메시지" value={text} onChange={(e) => setText(e.target.value)} maxLength={2000} autoComplete="off" enterKeyHint="send" placeholder="메시지 입력..." />
              <button type="submit" className="primary chat-send" disabled={!trimmed || sending}>
                {sending ? '보내는 중' : '보내기'}
              </button>
              <label className="chat-force" title="지시로 보내기">
                <input type="checkbox" aria-label="지시로 보내기" checked={force} onChange={() => setForce(!force)} />
                <span aria-hidden="true">지시</span>
              </label>
              <button type="button" className={urgentOn ? 'chat-urgent on' : 'chat-urgent'} aria-pressed={urgentOn} title="긴급 명령 · 즉시 1차 접수·분류" onClick={() => setUrgentOn(!urgentOn)}>
                긴급
              </button>
            </div>
            {urgentOn && (
              <p className="urgent-note" role="note">
                피클 본체 수거는 15분 주기 · 긴급은 즉시 1차 접수·상단 우선 정렬됩니다.
              </p>
            )}
            {hint && <p className="assign" aria-live="polite">{hint}</p>}
          </form>
        </>
      )}
      </div>
      {detail && <CommandDetail key={`${detail.id}-${detail.status}`} item={detail} onClose={() => setDetail(null)} />}
    </>
  )
}
