// BY 알림(Web Push) 발송. /api/push/send와, 상태가 완료·보류로 바뀔 때 서버가 스스로 보내는 알림이 함께 쓴다.
// 구독 주소와 키는 응답에도 로그에도 적지 않는다.
import { isRecord } from '../../src/logic'
import { readSubscription, sendPush, vapidOf, type PushSubscriptionInfo } from '../../src/webpush'
import type { Env } from './hq'

export const SUBS = 'hq:push:subs'
export const MAX_DEVICES = 10
export const APP = '범용 비서실'
const DAY = 86_400

/** 알림 제목. 이미 `[발신자]`로 시작하면 그대로 두고, 발신자 이름과 제목이 같으면(테스트 알림 등) 겹쳐서 붙이지 않는다. */
export function noticeTitle(title: string, label: string) {
  if (title.startsWith('[') || title === label) return title
  return `[${label}] ${title}`
}

export type Device = PushSubscriptionInfo & { addedAt: string; updatedAt: string }
type Store = NonNullable<Env['HQ_KV']>
export const vapid = (env: Env) => vapidOf(env.VAPID_PUBLIC_KEY, env.VAPID_PRIVATE_KEY, env.VAPID_SUBJECT)

/** 저장된 구독. 깨진 것은 버린다. */
export async function devices(kv: Store): Promise<Device[]> {
  let saved: unknown = null
  try {
    saved = JSON.parse((await kv.get(SUBS)) ?? 'null')
  } catch {
    saved = null
  }
  return (Array.isArray(saved) ? saved : []).filter((d): d is Device => isRecord(d) && readSubscription(d) !== null)
}

/** 구독을 빼고 저장한 뒤 남은 수와 뺀 수를 준다. 바뀐 것이 없으면 쓰지 않는다. */
export async function drop(kv: Store, endpoints: string[]) {
  const list = await devices(kv)
  const left = list.filter((d) => !endpoints.includes(d.endpoint))
  if (left.length < list.length) await kv.put(SUBS, JSON.stringify(left))
  return { count: left.length, removed: list.length - left.length }
}

export interface Notice {
  title: string
  body: string
  url?: string
  tag?: string
  /** 알림을 얼마나 오래 둘지(초). 기본 하루, 최대 7일. */
  ttl?: number
}

export interface Sent {
  configured: boolean
  sent: number
  failed: number
  removed: number
  total: number
}

/** 구독한 모든 기기에 보낸다. 꺼진 기기(404·410)는 목록에서 뺀다. 던지지 않는다. */
export async function pushAll(env: Env, kv: Store, { title, body, url = '/', tag = '', ttl }: Notice, now = Date.now()): Promise<Sent> {
  const keys = vapid(env)
  if (!keys) return { configured: false, sent: 0, failed: 0, removed: 0, total: 0 }
  const list = await devices(kv)
  const payload = { title, body, url, tag }
  const seconds = typeof ttl === 'number' && Number.isFinite(ttl) ? Math.min(7 * DAY, Math.max(0, Math.floor(ttl))) : DAY
  const results = await Promise.all(list.map((d) => sendPush(d, payload, keys, seconds, now).catch(() => 0)))
  const gone = list.filter((_, i) => results[i] === 404 || results[i] === 410).map((d) => d.endpoint)
  if (gone.length) await drop(kv, gone)
  const sent = results.filter((code) => code >= 200 && code < 300).length
  return { configured: true, sent, failed: list.length - sent - gone.length, removed: gone.length, total: list.length }
}
