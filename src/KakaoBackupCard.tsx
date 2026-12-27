import { useEffect, useState } from 'react'
import type { ViewProps } from './App'
import { UNAUTHORIZED, api, linkAfter, signedIn } from './kv'
import { isRecord } from './logic'

const READY = '연동 준비됨 (미연결)'

interface KakaoState {
  kakaoConfigured: boolean
  status: string
  linked: boolean
  message?: string
}

/** 카카오톡 ‘나에게 보내기’ 백업 연동 틀 상태 카드. 키가 없으면 정직하게 ‘연동 준비됨 (미연결)’만 보여 준다. */
export default function KakaoBackupCard({ kv, setKv }: Pick<ViewProps, 'kv' | 'setKv'>) {
  const signed = signedIn(kv)
  const [state, setState] = useState<KakaoState>()
  const [error, setError] = useState(false)

  useEffect(() => {
    if (!signed) return
    let alive = true
    void api('kakao/callback', kv.token).then(({ data, error: failed }) => {
      if (!alive) return
      if (failed === UNAUTHORIZED) setKv(linkAfter(failed))
      if (failed || !data || !isRecord(data)) {
        setError(true)
        return
      }
      setState({
        kakaoConfigured: data.kakaoConfigured === true,
        status: typeof data.status === 'string' ? data.status : READY,
        linked: data.linked === true,
        ...(typeof data.message === 'string' && { message: data.message }),
      })
    })
    return () => {
      alive = false
    }
  }, [signed, kv.token])

  const ready = state ? state.kakaoConfigured : false
  const label = !signed ? '로그인하면 연동 상태를 확인합니다' : error ? '상태 확인 불가' : state ? (ready ? state.status : READY) : '상태 확인 중'
  return (
    <section className="card stack" aria-labelledby="kakao-title">
      <h3 id="kakao-title">카카오톡 ‘나에게 보내기’ 백업</h3>
      <p>
        <span className={ready ? 'badge on' : 'badge wait'} role="status">
          {label}
        </span>{' '}
        <small>앱 이름 범용 비서실 · 카카오 앱 ID 1712942</small>
      </p>
      <p className="note">
        {ready
          ? 'KAKAO_REST_API_KEY가 등록돼 있어 카카오 로그인으로 ‘나에게 보내기’ 연결을 확인할 수 있습니다. 토큰은 저장하지 않고, 상시 백업은 키·동의 항목 설정 뒤에 붙입니다.'
          : 'KAKAO_REST_API_KEY가 아직 없어서 연결하지 않았습니다. 키를 넣으면 /api/kakao/callback 주소가 카카오 로그인 콜백으로 동작하고, 비밀값은 앱에 적지 않습니다.'}
      </p>
      {signed && ready && !state?.linked && (
        <a className="live" href="/api/kakao/login">
          카카오 로그인으로 연결 확인
        </a>
      )}
    </section>
  )
}
