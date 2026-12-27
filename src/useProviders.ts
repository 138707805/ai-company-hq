// 화면이 열릴 때 GET /api/providers로 0원 AI 5종의 서버 등록 여부만 읽는다(키 값 없음). 로그인한 세션일 때만 부른다.
import { useEffect, useState } from 'react'
import { api, signedIn, type Kv } from './kv'
import { readProviders, type ProviderStatus } from './providers'

/** 로그인 전·실패·응답 전에는 null(확인 전). 응답이 오면 다섯 곳의 불리언만 담는다. */
export function useProviders(kv: Pick<Kv, 'connected' | 'session' | 'token'> | undefined): ProviderStatus | null {
  const signed = kv ? signedIn(kv as Kv) : false
  const token = kv?.token ?? ''
  const [status, setStatus] = useState<ProviderStatus | null>(null)
  useEffect(() => {
    if (!signed) {
      setStatus(null)
      return
    }
    let alive = true
    void api('providers', token).then(({ data }) => {
      if (!alive) return
      const next = readProviders(data)
      if (next) setStatus(next)
    })
    return () => {
      alive = false
    }
  }, [signed, token])
  return status
}
