import { useEffect, useState } from 'react'
import type { ViewProps } from './App'
import { buildHandoverPacket, packetModeName, type HandoverPacket } from './handoverPacket'
import { UNAUTHORIZED, api, linkAfter, signedIn } from './kv'
import { isRecord } from './logic'

const isPacket = (v: unknown): v is HandoverPacket => isRecord(v) && v.kind === 'handover-packet' && Array.isArray(v.rank) && Array.isArray(v.inProgress) && Array.isArray(v.forbidden)

/** 권한대행 설정 아래의 ‘인수인계 패킷’ 미리보기 카드. 로그인했으면 서버(GET /api/handover)의 공유 장부를, 아니면 같은 규칙으로 만든 미리보기를 보여 준다. */
export default function HandoverPacketCard({ state, now, kv, setKv }: Pick<ViewProps, 'state' | 'now' | 'kv' | 'setKv'>) {
  const signed = signedIn(kv)
  const [remote, setRemote] = useState<HandoverPacket>()
  const [error, setError] = useState(false)

  useEffect(() => {
    if (!signed) {
      setRemote(undefined)
      return
    }
    let alive = true
    void api('handover', kv.token).then(({ data, error: failed }) => {
      if (!alive) return
      if (failed === UNAUTHORIZED) setKv(linkAfter(failed))
      if (failed || !data || !isPacket(data.packet)) {
        setError(Boolean(failed))
        return
      }
      setRemote(data.packet)
      setError(false)
    })
    return () => {
      alive = false
    }
  }, [signed, kv.token, state.mode])

  const packet = remote ?? buildHandoverPacket({ commands: state.commands ?? [], mode: state.mode, acting: null, handoff: state.handoff ?? null, now })
  const line = (c: HandoverPacket['inProgress'][number]) => (
    <li key={c.id}>
      <div>
        <b>{c.status === 'running' ? '진행 중' : '대기'}</b> <small>{c.text}</small>
      </div>
    </li>
  )

  return (
    <section className="card stack handover-packet" aria-labelledby="packet-title">
      <h3 id="packet-title">
        인수인계 패킷 <small>{signed ? (remote ? '공유 장부 · GET /api/handover' : error ? '서버 확인 불가 · 화면 미리보기' : '불러오는 중') : '화면 미리보기 · 로그인하면 공유 장부'}</small>
      </h3>
      <p className="orders" aria-label="4각 교대근무 서열">
        {packet.rank.map((r, i) => (
          <span key={r.id}>
            {i > 0 && ' → '}
            <b>
              {r.rank}순위 {r.name}
            </b>
            {r.channel === 'mcp' && <small> (MCP)</small>}
          </span>
        ))}
      </p>
      <p className="note">
        {packetModeName(packet.mode)}
        {packet.acting && ` · 지금 총괄 ${packet.acting.name}${packet.acting.auto ? ' (자동)' : ' (고정)'}`} · {packet.kst} KST · 어사이드는 실제 연결 전까지 서열 밖(연동 준비됨 · 미연결)
      </p>
      <p>{packet.firstStep}</p>
      <ul className="orders" aria-label="진행 중 명령">
        {packet.inProgress.length ? packet.inProgress.slice(0, 3).map(line) : <li><div><small>진행 중 명령 없음</small></div></li>}
      </ul>
      {!!packet.attention?.length && (
        <ul className="orders" aria-label="놓치기 쉬운 일">
          {packet.attention.map((a) => (
            <li key={a}>
              <div>
                <small>{a}</small>
              </div>
            </li>
          ))}
        </ul>
      )}
      <p className="note">
        최근 완료 {packet.recentDone.length}건 · 최근 보류 {packet.recentBlocked.length}건
        {packet.handoff && ` · 인수인계 메모: ${packet.handoff.text}`}
        {packet.note && ` · 공유 메모: ${packet.note}`}
      </p>
      <ul className="gate-badges" aria-label="절대 금지선">
        {packet.forbidden.map((f) => (
          <li key={f} className="gate-badge wait">
            {f}
          </li>
        ))}
      </ul>
      <p className="note">개인 현황·비밀값은 패킷에 담지 않습니다. MCP 도구 hq_get_handover가 같은 패킷을 읽기 전용으로 돌려줍니다.</p>
    </section>
  )
}
