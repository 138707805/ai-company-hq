import { useEffect, useEffectEvent, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import type { ViewProps } from '../App'
import Artifacts from '../Artifacts'
import CommandDetail, { type DetailCommand } from '../CommandDetail'
import { APPROVAL_NOTICE, chatBubbles, chatMessages, isInstruction, riskyInstruction, riskyIntent, type Bubble, type ChatMessage } from '../chat'
import { assigneeName, classify, toolOf } from '../commands'
import { remoteCommands, type RemoteCommand } from '../commandStatus'
import { UNAUTHORIZED, api, linkAfter, signedIn } from '../kv'
import { kstMinute } from '../logic'
import { LoginForm } from '../Login'

/** 켜 둔 화면에서도 서버가 바꾼 상태(부서 보고·완료)를 따라가도록 45초마다, 화면에 돌아올 때 한 번 더 읽는다. */
const EVERY = 45_000

const TONE: Record<string, string> = { 대기: 'badge', '진행 중': 'badge review', 완료: 'badge on', '보류 · 승인 필요': 'badge wait' }
const toneOf = (status?: string) => TONE[status ?? ''] ?? 'badge'

/** 말풍선 하나. 대표는 오른쪽, 비서실은 왼쪽이고 결과물 버튼도 말풍선 안에 바로 둔다. 지시·보고 말풍선은 누르면 상세 창을 연다. */
function BubbleItem({ bubble, onOpen }: { bubble: Bubble; onOpen: (detail: DetailCommand) => void }) {
  const open = bubble.detail ? () => onOpen(bubble.detail!) : undefined
  const onKeyDown = (e: KeyboardEvent) => {
    if (!open || (e.target as HTMLElement).closest('button, a')) return
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      open()
    }
  }
  return (
    <li className={`chat-row ${bubble.side}`} data-kind={bubble.kind}>
      <article className={open ? 'bubble openable' : 'bubble'} aria-label={bubble.side === 'right' ? '대표 말풍선' : '비서실 말풍선'} tabIndex={open ? 0 : undefined} onClick={open} onKeyDown={onKeyDown}>
        <p className="bubble-meta">
          <b>{bubble.side === 'right' ? '대표' : (bubble.sender ?? '총괄 비서실')}</b>
          {bubble.status && <span className={toneOf(bubble.status)}>{bubble.status}</span>}
          <time dateTime={bubble.at}>{kstMinute(Date.parse(bubble.at))}</time>
        </p>
        <p className="bubble-text">{bubble.text}</p>
        {bubble.artifacts && bubble.artifacts.length > 0 && <Artifacts artifacts={bubble.artifacts} />}
        {bubble.via && <small className="bubble-via">{bubble.via === 'ai' ? `Workers AI ${bubble.model ?? ''}`.trim() : bubble.via === 'instant' ? '실행 완료 · 즉시 처리 · 0원 서버' : '규칙 기반 요약 · Workers AI 미사용'}</small>}
        {open && (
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

export default function Chat({ kv, setKv, connect, announce }: ViewProps) {
  const signed = signedIn(kv)
  const [messages, setMessages] = useState<ChatMessage[]>()
  const [commands, setCommands] = useState<RemoteCommand[]>([])
  const [error, setError] = useState<string>()
  const [text, setText] = useState('')
  const [force, setForce] = useState(false)
  const [sending, setSending] = useState(false)
  const [loading, setLoading] = useState(false)
  const [detail, setDetail] = useState<DetailCommand | null>(null)
  const turn = useRef(0)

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

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const value = text.trim()
    if (!value || sending) return
    setSending(true)
    setError(undefined)
    const { data, error: failed } = await api('chat', kv.token, { text: value, ...(force && { instruct: true }) })
    setSending(false)
    if (failed) {
      if (failed === UNAUTHORIZED) setKv(linkAfter(failed))
      setError(failed)
      return
    }
    setText('')
    const instruction = data?.instruction === true
    announce(data?.status === 'blocked' ? '보류로 접수했습니다. 대표 승인 전에는 실행하지 않습니다.' : instruction ? '지시를 접수했습니다. 부서가 처리하면 채팅에 보고가 붙습니다.' : '비서실이 답했습니다.')
    await load()
  }

  const bubbles = chatBubbles(commands, messages ?? [])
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
      <div className="head">
        <h2>비서실 채팅</h2>
        {signed && (
          <button type="button" onClick={() => void load()} aria-busy={loading}>
            새로고침
          </button>
        )}
        <p>대표와 비서실이 말풍선으로 바로 주고받습니다. 실행 지시는 지시 큐에 접수돼 부서가 처리하고, 진행·완료 보고와 결과물이 여기 말풍선으로 이어집니다.</p>
      </div>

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
          <section className="card chat-card" aria-label="비서실 채팅 말풍선">
            {bubbles.length ? (
              <ol className="chat-log" aria-label="비서실 채팅 대화">
                {bubbles.map((b) => (
                  <BubbleItem key={b.key} bubble={b} onOpen={setDetail} />
                ))}
              </ol>
            ) : (
              <p className="empty">{messages === undefined ? '대화를 불러오는 중이에요.' : '아직 대화가 없습니다. 아래에 메시지를 보내 보세요.'}</p>
            )}
          </section>
          <form className="card chat-form" aria-label="비서실 채팅 보내기" onSubmit={send}>
            <label htmlFor="chat-input">메시지</label>
            <div className="chat-send-row">
              <input id="chat-input" value={text} onChange={(e) => setText(e.target.value)} maxLength={2000} autoComplete="off" enterKeyHint="send" placeholder="예: 오늘 대기 중인 지시 정리해 줘 · 권한대행 모드가 뭐야?" />
              <button type="submit" className="primary" disabled={!trimmed || sending}>
                {sending ? '보내는 중' : '보내기'}
              </button>
            </div>
            <label className="check">
              <input type="checkbox" checked={force} onChange={() => setForce(!force)} />
              <span>지시로 보내기</span>
            </label>
            <p className="assign" aria-live="polite">{hint}</p>
            <p className="note">대화는 서버 KV(hq:chat)에 최근 60건까지 저장합니다. 결제·전화·외부 발송·삭제·최종 제출은 채팅에서 실행하지 않고, 지시면 보류로 남깁니다.</p>
          </form>
        </>
      )}
      {detail && <CommandDetail key={`${detail.id}-${detail.status}`} item={detail} onClose={() => setDetail(null)} />}
    </>
  )
}
