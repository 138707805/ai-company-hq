// BY 알림(Web Push). 구독한 기기를 KV에 두고, 감시기나 화면이 부르면 브라우저의 무료 푸시 서비스로 바로 보낸다. 구독 주소와 키는 응답에도 로그에도 적지 않는다.
import { cleanText, isRecord } from '../../../src/logic'
import { TEAMWORK, teamwork } from '../../../src/sender'
import { readSubscription, sendPush, vapidOf, type PushSubscriptionInfo } from '../../../src/webpush'
import { accept, authorize, json, lines, read, readBody, serve, type Env } from '../hq'

const SUBS = 'hq:push:subs'
const MAX_DEVICES = 10
const DAY = 86_400
const APP = '범용 비서실'

type Device = PushSubscriptionInfo & { addedAt: string; updatedAt: string }
type Store = NonNullable<Env['HQ_KV']>
const vapid = (env: Env) => vapidOf(env.VAPID_PUBLIC_KEY, env.VAPID_PRIVATE_KEY, env.VAPID_SUBJECT)
/** 저장된 구독. 깨진 것은 버린다. */
const devices = async (kv: Store) => {
  const saved = await read(kv, SUBS)
  return (Array.isArray(saved) ? saved : []).filter((d): d is Device => isRecord(d) && readSubscription(d) !== null)
}
/** 구독을 빼고 저장한 뒤 남은 수와 뺀 수를 준다. 바뀐 것이 없으면 쓰지 않는다. */
async function drop(kv: Store, endpoints: string[]) {
  const list = await devices(kv)
  const left = list.filter((d) => !endpoints.includes(d.endpoint))
  if (left.length < list.length) await kv.put(SUBS, JSON.stringify(left))
  return { count: left.length, removed: list.length - left.length }
}

async function publicKey(request: Request, env: Env): Promise<Response> {
  const allowed = await authorize(request, env, Date.now())
  if (allowed instanceof Response) return allowed
  const keys = vapid(env)
  return json({ configured: keys !== null, publicKey: keys?.publicKey ?? null })
}

async function status(request: Request, env: Env): Promise<Response> {
  const allowed = await authorize(request, env, Date.now())
  if (allowed instanceof Response) return allowed
  return json({ configured: vapid(env) !== null, count: (await devices(allowed.kv)).length })
}

async function subscribe(request: Request, env: Env): Promise<Response> {
  const now = Date.now()
  const accepted = await accept(request, env, now)
  if (accepted instanceof Response) return accepted
  const { kv, body } = accepted
  const subscription = readSubscription(body.subscription ?? body)
  if (!subscription) return json({ error: 'invalid_subscription' }, 400)
  // shortcut: KV에는 원자적 추가가 없어 두 기기가 같은 순간에 켜면 하나가 빠질 수 있다. 여러 사람이 쓰게 되면 D1으로 옮긴다.
  const list = await devices(kv)
  const same = list.findIndex((d) => d.endpoint === subscription.endpoint)
  if (same < 0 && list.length >= MAX_DEVICES) return json({ error: 'too_many_devices' }, 400)
  const at = new Date(now).toISOString()
  const device: Device = { ...subscription, addedAt: list[same]?.addedAt ?? at, updatedAt: at }
  const next = same < 0 ? [...list, device] : list.with(same, device)
  await kv.put(SUBS, JSON.stringify(next))
  return json({ configured: true, ok: true, count: next.length })
}

async function unsubscribe(request: Request, env: Env): Promise<Response> {
  const allowed = await authorize(request, env, Date.now())
  if (allowed instanceof Response) return allowed
  let endpoint: unknown = new URL(request.url).searchParams.get('endpoint')
  if (!endpoint && request.body && request.headers.get('Content-Length') !== '0') {
    const body = await readBody(request, allowed.token)
    if (body instanceof Response) return body
    endpoint = body.endpoint
  }
  if (typeof endpoint !== 'string' || !endpoint) return json({ error: 'missing_field' }, 400)
  return json({ configured: true, ok: true, ...(await drop(allowed.kv, [endpoint])) })
}

/** 발신자(from)와 알림 제목 앞에 붙일 이름(label). 협업한 일만 총괄 비서실의 이름으로 보낸다. 호출한 쪽이 대괄호까지 적어도 겹치지 않게 뗀다. */
function senderFrom({ sender, collaborators }: Record<string, unknown>) {
  const name = (value: unknown, max: number) => cleanText(typeof value === 'string' ? value.replace(/[[\]]/g, '') : '', max)
  const names = [...new Set((Array.isArray(collaborators) ? collaborators : []).slice(0, 5).map((c) => name(c, 40)).filter(Boolean))]
  if (names.length > 1) return { from: TEAMWORK, label: teamwork(names) }
  const from = name(sender, 60) || names[0] || APP
  return { from, label: from }
}

async function send(request: Request, env: Env): Promise<Response> {
  const now = Date.now()
  const accepted = await accept(request, env, now)
  if (accepted instanceof Response) return accepted
  const { kv, body } = accepted
  const keys = vapid(env)
  if (!keys) return json({ error: 'push_not_configured', configured: false }, 503)
  const message = typeof body.body === 'string' ? lines(body.body, 300) : ''
  if (!message) return json({ error: 'missing_field' }, 400)
  const { url = '/', ttl } = body
  const { origin } = new URL(request.url)
  // `//다른주소`와 `/\다른주소`도 `/`로 시작하므로 풀어 본 오리진까지 견준다.
  if (typeof url !== 'string' || !url.startsWith('/') || url.length > 1000 || !URL.canParse(url, origin) || new URL(url, origin).origin !== origin) return json({ error: 'invalid_url' }, 400)
  const title = cleanText(body.title, 80) || APP
  const { from, label } = senderFrom(body)
  const payload = { title: title.startsWith('[') ? title : `[${label}] ${title}`, body: message, url, tag: cleanText(body.tag, 64) }
  const seconds = typeof ttl === 'number' && Number.isFinite(ttl) ? Math.min(7 * DAY, Math.max(0, Math.floor(ttl))) : DAY

  const list = await devices(kv)
  const results = await Promise.all(list.map((d) => sendPush(d, payload, keys, seconds, now).catch(() => 0)))
  const gone = list.filter((_, i) => results[i] === 404 || results[i] === 410).map((d) => d.endpoint) // 알림을 껐거나 앱을 지운 기기
  if (gone.length) await drop(kv, gone)
  const sent = results.filter((code) => code >= 200 && code < 300).length
  return json({ configured: true, ok: true, sent, failed: list.length - sent - gone.length, removed: gone.length, total: list.length, from })
}

export const onRequest = serve([
  ['/api/push/public-key', 'GET', publicKey],
  ['/api/push/status', 'GET', status],
  ['/api/push/subscribe', 'POST', subscribe],
  ['/api/push/subscribe', 'DELETE', unsubscribe],
  ['/api/push/send', 'POST', send],
])
