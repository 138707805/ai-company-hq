// 이 기기의 BY 알림(Web Push) 구독. 공개키는 켤 때마다 서버에서 받아 쓰고 어디에도 저장하지 않는다.
import { useEffect, useEffectEvent, useState } from 'react'
import type { ViewProps } from './App'
import { UNAUTHORIZED, api, linkAfter, signedIn } from './kv'
import { fromBase64Url, toBase64Url } from './webpush'

const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
/** ready는 서비스 워커를 등록하지 못한 브라우저에서 끝나지 않으므로 5초까지만 기다린다. */
const ready = () => Promise.race([navigator.serviceWorker.ready, new Promise<never>((_, reject) => setTimeout(reject, 5000, new Error('no worker')))])
const subscription = async () => (supported() ? ((await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription()) ?? null) : null)

/** 이 공개키로 만든 구독. 다른 키로 만든 예전 구독은 알림을 받지 못하므로 새로 만든다. */
async function subscribed(publicKey: string) {
  const { pushManager } = await ready()
  const old = await pushManager.getSubscription()
  const key = old?.options?.applicationServerKey
  if (old && (!key || toBase64Url(new Uint8Array(key)) === publicKey)) return old
  await old?.unsubscribe()
  return pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: fromBase64Url(publicKey)! })
}

const LOGIN_FIRST = '로그인한 뒤에 켜고 끌 수 있어요.'
const UNSUPPORTED = '이 브라우저는 알림을 지원하지 않아요. 아래 안내를 따라 주세요.'
const NO_KEY = '서버에 VAPID 키를 아직 넣지 않아 알림을 보낼 수 없어요. README의 ‘BY 스마트폰 푸시 알림’ 순서를 따라 주세요.'
interface Message {
  text: string
  error?: boolean
}

/** 알림 상태와 세 버튼이 하는 일. 홈에서는 보고 카드와 알림 카드가 함께 쓴다. */
export function usePush({ kv, setKv }: Pick<ViewProps, 'kv' | 'setKv'>) {
  const [server, setServer] = useState<{ configured?: boolean; count?: number }>({}) // 서버가 답하기 전에는 비어 있다.
  const [here, setHere] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<Message>()
  const signed = signedIn(kv)
  const receive = ({ configured, count }: Record<string, unknown>) => setServer((s) => ({ ...s, configured: configured === true, ...(typeof count === 'number' && { count }) }))

  const load = useEffectEvent(async () => {
    const [{ data, error }, own] = await Promise.all([api('push/status', kv.token), subscription().catch(() => null)])
    if (error === UNAUTHORIZED) setKv(linkAfter(error))
    if (data) receive(data)
    setHere(own !== null)
  })
  useEffect(() => {
    if (signed) void load()
    // 로그아웃해도 이 기기의 구독이 남아 있는지 확인한다. 남아 있으면 알림은 계속 올 수 있다.
    else void subscription().then((own) => setHere(own !== null)).catch(() => {})
  }, [signed])

  const call = async (...args: Parameters<typeof api>) => {
    const reply = await api(...args)
    setKv(linkAfter(reply.error))
    return reply
  }
  const act = (job: () => Promise<Message>) => async () => {
    if (busy) return
    if (!signed) return setMessage({ text: LOGIN_FIRST })
    setBusy(true)
    setMessage({ text: '확인하는 중이에요' })
    setMessage(await job().catch(() => ({ text: '브라우저가 알림 요청을 받지 않았어요. 새로고침한 뒤 다시 눌러 주세요.', error: true })))
    setBusy(false)
  }
  const enable = act(async () => {
    if (!supported()) return { text: UNSUPPORTED }
    // 권한 창은 버튼을 누른 바로 그 자리에서 물어야 뜨므로 서버보다 먼저 묻는다.
    if ((await Notification.requestPermission()) !== 'granted') return { text: '브라우저 알림 권한을 허용해야 도착해요. 브라우저의 사이트 설정에서 알림을 허용한 뒤 다시 눌러 주세요.', error: true }
    const { data, error } = await call('push/public-key', kv.token)
    if (!data) return { text: error!, error: true }
    if (data.configured !== true || typeof data.publicKey !== 'string') {
      receive(data)
      return { text: NO_KEY, error: true }
    }
    const saved = await call('push/subscribe', kv.token, { subscription: (await subscribed(data.publicKey)).toJSON() })
    if (!saved.data) return { text: saved.error, error: true }
    receive(saved.data)
    setHere(true)
    return { text: '이 기기에서 알림을 켰어요.' }
  })
  const disable = async () => {
    if (busy) return
    // 로그아웃 상태에서도 이 기기의 구독은 스스로 끌 수 있다. 서버 목록은 다음 발송 때 404·410으로 정리된다.
    if (!signed) {
      setBusy(true)
      const own = await subscription().catch(() => null)
      if (!own) {
        setHere(false)
        setMessage({ text: '이 기기에는 켜 둔 알림이 없어요.' })
      } else {
        await own.unsubscribe().catch(() => {})
        setHere(false)
        setMessage({ text: '이 기기의 알림을 껐어요. 서버에 남은 구독은 다음에 보낼 때 정리돼요.' })
      }
      setBusy(false)
      return
    }
    await act(async () => {
      const own = await subscription()
      if (!own) return { text: '이 기기에는 켜 둔 알림이 없어요.' }
      const { data, error } = await call('push/subscribe', kv.token, { endpoint: own.endpoint }, 'DELETE')
      await own.unsubscribe() // 서버에 지우지 못했어도 이 기기에는 더 오지 않는다. 남은 구독은 다음에 보낼 때 서버가 뺀다.
      setHere(false)
      if (data) receive(data)
      return data ? { text: '이 기기의 알림을 껐어요.' } : { text: `이 기기의 알림은 껐지만 서버의 구독은 지우지 못했어요. ${error}`, error: true }
    })()
  }
  const test = act(async () => {
    const { data, error } = await call('push/send', kv.token, { title: '범용 비서실', body: '테스트 알림이에요. 이 기기에서 BY 알림이 잘 도착했어요.', url: '/' })
    if (!data) return { text: error!, error: true }
    if (data.configured !== true) {
      receive(data)
      return { text: NO_KEY, error: true }
    }
    const [sent, total, removed] = [Number(data.sent), Number(data.total), Number(data.removed)]
    receive({ configured: true, count: total - removed })
    if (!total) return { text: '구독한 기기가 없어요. 먼저 알림을 켜 주세요.' }
    return sent ? { text: `${sent}대에 보냈어요${sent < total ? `. ${total - sent}대에는 보내지 못했어요` : ''}` } : { text: `${total}대 모두 보내지 못했어요. 그 기기에서 알림을 다시 켜 주세요.`, error: true }
  })

  const on = signed && here && server.configured === true
  const missing = signed && supported() && server.configured === false
  /** 이 카드의 상태 배지. 로그아웃 상태라도 이 기기에 구독이 남아 있으면 그렇다고 적는다. */
  const label = missing ? 'VAPID 키 설정 필요' : !signed && here ? '로그인 필요 (기존 구독 유지)' : on ? '이 기기 알림 켜짐' : '알림 꺼짐'
  /** 홈 보고 카드의 한 줄 표시. */
  const dayLabel = on ? '켜짐' : !signed && here ? '로그인 필요 (기존 구독 유지)' : '꺼짐'

  return {
    supported: supported(),
    configured: server.configured,
    count: signed ? server.count : undefined,
    /** 이 기기에 구독이 있고 서버도 보낼 수 있다. */
    on,
    label,
    dayLabel,
    busy,
    message,
    enable,
    disable,
    test,
  }
}
export type Push = ReturnType<typeof usePush>
