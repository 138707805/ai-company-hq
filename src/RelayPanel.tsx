import { useState, type FormEvent } from 'react'
import type { ViewProps } from './App'
import { RANKS, rankShort, type LeadId } from './agents'
import { UNAUTHORIZED, api, linkAfter, signedIn } from './kv'
import { kstMinute } from './logic'
import { RELAY_AI_IDS, RELAY_BODY_MAX, RELAY_TOPIC_MAX, isRelayMessage, relayAiName, type RelayId, type RelayMessage } from './relayBridge'

/** 칸의 순서: 모두가 보는 전체 공지 먼저, 그다음 서열 순. 무인 폴백 쪽지는 전체 공지 칸에 보인다. */
const TABS: (LeadId | 'all')[] = ['all', ...RELAY_AI_IDS]
const STATUS = { unread: '안 읽음', read: '읽음', done: '완료' } as const
/** 한 칸에 모으는 쪽지. all은 전체 공지, 나와 같은 AI의 칸은 내가 받은 쪽지 전부, 나머지는 그 AI와 나 사이에 오간 쪽지다. */
const inThread = (tab: RelayId, me: LeadId) => (m: RelayMessage) =>
  tab === 'all' || tab === me ? m.to === tab : (m.from === tab && m.to === me) || (m.from === me && m.to === tab)

/**
 * v2.27.0 AI 쪽지함: 전체 공지(협업 방)와 AI별 스레드. 3칸 관제판의 쪽지함 버튼 아래에 펼쳐진다.
 * 쪽지는 관제판이 60초마다 읽어 넘겨주고, 여기서 보내거나 표시한 것은 onChange로 바로 목록에 넣는다.
 */
export default function RelayPanel({
  kv,
  setKv,
  link,
  messages,
  error,
  onChange,
}: Pick<ViewProps, 'kv' | 'setKv' | 'link'> & { messages?: RelayMessage[]; error?: string; onChange: (message: RelayMessage) => void }) {
  const [tab, setTab] = useState<RelayId>('all')
  const [me, setMe] = useState<LeadId>('pickle')
  const [topic, setTopic] = useState('')
  const [body, setBody] = useState('')
  const [busy, setBusy] = useState<string>()
  const [said, setSaid] = useState<{ text: string; error?: boolean }>()

  async function save(key: string, ok: string, failed: string, ask: ReturnType<typeof api>) {
    setBusy(key)
    setSaid(undefined)
    const { data, error } = await ask
    setBusy(undefined)
    if (error === UNAUTHORIZED) setKv(linkAfter(error))
    if (!data || !isRelayMessage(data.message)) {
      setSaid({ text: `${failed} · ${error ?? '서버의 답을 읽지 못했습니다'}`, error: true })
      return false
    }
    onChange(data.message)
    setSaid({ text: ok })
    return true
  }
  async function send(e: FormEvent) {
    e.preventDefault()
    const text = body.trim()
    if (!text || busy) return
    const title = topic.trim() || text.split('\n')[0].slice(0, 40)
    if (!(await save('send', `${relayAiName(tab)}${tab === 'all' ? '로' : '에게'} 보냈습니다`, '보내지 못했습니다', api('relay', kv.token, { from: me, to: tab, topic: title, body: text })))) return
    setTopic('')
    setBody('')
  }
  const mark = (m: RelayMessage, status: 'read' | 'done') => void save(m.id, `‘${m.topic}’ ${STATUS[status]} 표시`, '표시하지 못했습니다', api(`relay/${encodeURIComponent(m.id)}`, kv.token, { status }, 'PATCH'))

  if (!signedIn(kv)) {
    return (
      <section id="relay-panel" className="relay-panel" aria-label="AI 쪽지함">
        <p className="c3-none">
          <a {...link({ tab: 'security' })}>로그인하면 AI 쪽지함을 읽고 보낼 수 있습니다</a>
        </p>
      </section>
    )
  }
  const unread = (messages ?? []).filter((m) => m.status === 'unread')
  const elsewhere = unread.filter((m) => !TABS.some((id) => inThread(id, me)(m))).length
  const shown = (messages ?? []).filter(inThread(tab, me))
  return (
    <section id="relay-panel" className="relay-panel" aria-label="AI 쪽지함">
      <div className="relay-tabs" role="group" aria-label="쪽지 상대">
        {TABS.map((id) => {
          const count = unread.filter(inThread(id, me)).length
          return (
            <button key={id} type="button" aria-pressed={tab === id} onClick={() => setTab(id)}>
              {id === 'all' ? relayAiName(id) : rankShort(id)}
              {count > 0 && <b aria-label={`안 읽음 ${count}건`}>{count}</b>}
            </button>
          )
        })}
      </div>
      <label className="relay-me">
        보내는 AI
        <select value={me} onChange={(e) => setMe(e.target.value as LeadId)}>
          {RANKS.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
      </label>
      {elsewhere > 0 && <p className="c3-note">다른 AI끼리 주고받은 안 읽은 쪽지 {elsewhere}건은 보내는 AI를 바꾸면 보입니다</p>}
      {error && (
        <p className="error" role="status">
          쪽지함을 새로 읽지 못했습니다 · {error}
        </p>
      )}
      {!messages ? (
        !error && <p className="c3-none">불러오는 중입니다</p>
      ) : shown.length ? (
        <ul className="relay-thread" aria-label={`${relayAiName(tab)} 쪽지`}>
          {shown.map((m) => (
            <li key={m.id} className={m.status}>
              <p className="relay-meta">
                <b>{m.topic}</b>
                <span className="badge">{STATUS[m.status]}</span>
                {m.needsReply && <span className="badge warn">답장 필요</span>}
              </p>
              <small>
                {relayAiName(m.from)} → {relayAiName(m.to)} · <time dateTime={m.createdAt}>{kstMinute(Date.parse(m.createdAt))} KST</time>
              </small>
              <p className="relay-body">{m.body}</p>
              {m.status !== 'done' && (
                <p className="relay-marks">
                  {m.status === 'unread' && (
                    <button type="button" disabled={Boolean(busy)} aria-label={`‘${m.topic}’ 쪽지 읽음`} onClick={() => mark(m, 'read')}>
                      읽음
                    </button>
                  )}
                  <button type="button" disabled={Boolean(busy)} aria-label={`‘${m.topic}’ 쪽지 완료`} onClick={() => mark(m, 'done')}>
                    완료
                  </button>
                </p>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="c3-none">쪽지 없음</p>
      )}
      {said && (
        <p className={said.error ? 'error' : 'c3-note'} role="status">
          {said.text}
        </p>
      )}
      {tab === me ? (
        <p className="c3-note">{relayAiName(me)}가 받은 쪽지입니다. 보내려면 다른 상대를 고르세요</p>
      ) : (
        <form className="relay-form" onSubmit={(e) => void send(e)}>
          <input aria-label="쪽지 제목" placeholder="제목(비우면 본문 첫 줄)" maxLength={RELAY_TOPIC_MAX} value={topic} readOnly={busy === 'send'} onChange={(e) => setTopic(e.target.value)} />
          <textarea aria-label="쪽지 본문" placeholder={`${relayAiName(tab)}${tab === 'all' ? '로' : '에게'} 보낼 말`} rows={3} maxLength={RELAY_BODY_MAX} value={body} readOnly={busy === 'send'} onChange={(e) => setBody(e.target.value)} />
          <button type="submit" disabled={Boolean(busy) || !body.trim()}>
            {busy === 'send' ? '보내는 중' : '보내기'}
          </button>
        </form>
      )}
    </section>
  )
}
