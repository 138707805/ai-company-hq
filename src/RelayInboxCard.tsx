import { useEffect, useState } from 'react'
import type { ViewProps } from './App'
import { isLead } from './agents'
import { UNAUTHORIZED, api, linkAfter, signedIn } from './kv'
import { isRecord, kstMinute } from './logic'
import { isRelayStatus, relayAiName, type RelayMessage } from './relayBridge'

const isRelayMessage = (v: unknown): v is RelayMessage =>
  isRecord(v) &&
  typeof v.id === 'string' &&
  isLead(v.from) &&
  isLead(v.to) &&
  typeof v.topic === 'string' &&
  typeof v.body === 'string' &&
  typeof v.createdAt === 'string' &&
  isRelayStatus(v.status)

/**
 * 권한대행 설정 아래의 접기 가능한 ‘AI 간 쪽지’ 목록(v2.26.7).
 * 사람이 복사·붙여넣지 않아도 피클·듀엣·뮤즈·닷츠가 서로 보낸 쪽지의 미읽음 수만 얇게 보여 주고, 처리 완료를 누르면 PATCH /api/relay/:id로 done이 된다.
 */
export default function RelayInboxCard({ kv, setKv }: Pick<ViewProps, 'kv' | 'setKv'>) {
  const signed = signedIn(kv)
  const [messages, setMessages] = useState<RelayMessage[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState<string>()

  useEffect(() => {
    if (!signed) {
      setMessages(null)
      return
    }
    let alive = true
    void api('relay?status=unread&limit=50', kv.token).then(({ data, error }) => {
      if (!alive) return
      if (error === UNAUTHORIZED) setKv(linkAfter(error))
      if (error || !data || !Array.isArray(data.messages)) {
        setFailed(Boolean(error))
        return
      }
      setMessages(data.messages.filter(isRelayMessage))
      setFailed(false)
    })
    return () => {
      alive = false
    }
    // setKv는 App에서 새 함수가 올 수 있어 의존성에 넣지 않는다. signed·kv.token이 바뀔 때만 다시 부른다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signed, kv.token])

  const ack = async (id: string) => {
    setBusy(id)
    const { error } = await api(`relay/${encodeURIComponent(id)}`, kv.token, { status: 'done' }, 'PATCH')
    setBusy(undefined)
    if (error) {
      setFailed(true)
      return
    }
    setMessages((list) => (list ?? []).filter((m) => m.id !== id))
  }

  const summary = !signed ? '로그인 필요' : messages === null ? '확인 중' : `미읽음 ${messages.length}건`
  return (
    <details className="card relay-inbox" aria-label="AI 간 쪽지">
      <summary>AI 간 쪽지 ({summary})</summary>
      {!signed ? (
        <p className="note">
          로그인하면 다른 AI가 보낸 쪽지의 미읽음 수와 목록을 봅니다. AI들은 MCP 도구 hq_relay_send·hq_relay_inbox·hq_relay_ack로 사람의 복사 없이 서로 쪽지를 주고받습니다.
        </p>
      ) : failed ? (
        <p className="error" role="status">
          쪽지함을 불러오지 못했습니다. 잠시 뒤 다시 열어 주세요.
        </p>
      ) : messages === null ? (
        <p className="note">불러오는 중입니다.</p>
      ) : messages.length === 0 ? (
        <p className="empty">미읽음 쪽지가 없습니다.</p>
      ) : (
        <ul className="orders relay-list" aria-label="미읽음 AI 간 쪽지">
          {messages.map((m) => (
            <li key={m.id}>
              <div>
                <b>{m.topic}</b>{' '}
                <small>
                  {relayAiName(m.from)} → {relayAiName(m.to)} · <time dateTime={m.createdAt}>{kstMinute(Date.parse(m.createdAt))} KST</time>
                </small>{' '}
                {m.needsReply && <span className="badge warn">답장 필요</span>}
                <p>{m.body}</p>
                <button type="button" className="tiny" disabled={busy === m.id} aria-label={`‘${m.topic}’ 쪽지 처리 완료`} onClick={() => void ack(m.id)}>
                  {busy === m.id ? '처리 중' : '처리 완료'}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </details>
  )
}
