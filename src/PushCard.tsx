import { signedIn, type Kv } from './kv'
import type { Push } from './push'

/** 이 기기의 푸시 알림을 켜고 끄는 카드. 홈과 보안실에 하나씩 있다. */
export default function PushCard({ push, kv }: { push: Push; kv: Kv }) {
  const { supported, configured, count, on, busy, message, enable, disable, test } = push
  const signed = signedIn(kv)
  const missing = signed && supported && configured === false
  return (
    <section className="card plate stack push" aria-labelledby="push-title">
      <h3 id="push-title">BY 알림 (Web Push)</h3>
      <p>
        <span className={on ? 'badge on' : missing ? 'badge warn' : 'badge'}>{missing ? 'VAPID 키 설정 필요' : on ? '이 기기 알림 켜짐' : '알림 꺼짐'}</span>
        {count !== undefined && <> <span className="badge">구독 기기 {count}대</span></>}
      </p>
      {!signed && <p>로그인하면 이 기기의 알림을 켜고 상태를 볼 수 있어요.</p>}
      {!supported && <p>이 브라우저는 알림을 지원하지 않아요.</p>}
      <div className="form-actions">
        <button type="button" className="primary" aria-busy={busy} onClick={enable}>알림 켜기</button>
        <button type="button" aria-busy={busy} onClick={disable}>알림 끄기</button>
        <button type="button" aria-busy={busy} onClick={test}>테스트 알림 보내기</button>
      </div>
      <p role="status" className={message?.error ? 'error' : undefined}>{message?.text}</p>
      <p className="note">Android Chrome은 바로 켤 수 있어요. iPhone·iPad는 Safari 공유 → 홈 화면에 추가로 설치한 뒤 홈 화면의 범용 비서실에서 켜야 알림이 와요. 브라우저 알림 권한을 허용해야 도착해요.</p>
    </section>
  )
}
