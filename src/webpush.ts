// 표준 Web Push를 WebCrypto만으로 보낸다: VAPID 서명(RFC 8292)과 본문 암호화(RFC 8291·8188 aes128gcm). 서버(functions/api/push)가 쓴다.

type Bytes = Uint8Array<ArrayBuffer>
export interface PushSubscriptionInfo {
  endpoint: string
  keys: { p256dh: string; auth: string }
}
export interface VapidKeys {
  publicKey: string
  privateKey: string
  /** https 주소나 mailto: */
  subject: string
}

const text = (s: string): Bytes => new TextEncoder().encode(s)
const concat = (...parts: Uint8Array[]): Bytes => new Uint8Array(parts.flatMap((p) => [...p]))

/** 패딩이 없는 URL-safe base64 */
export const toBase64Url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')
/** 글이 아니거나 형식이 틀리면 null */
export function fromBase64Url(value: unknown): Bytes | null {
  if (typeof value !== 'string' || !/^[\w-]+$/.test(value) || value.length % 4 === 1) return null
  return Uint8Array.from(atob(value.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0))
}
/** 압축하지 않은 P-256 공개키(0x04 || X || Y) */
const pointOf = (value: unknown) => {
  const bytes = fromBase64Url(value)
  return bytes?.length === 65 && bytes[0] === 4 ? bytes : null
}

/** 세 값이 모두 있고 형식이 맞을 때만 키를 준다. */
export function vapidOf(publicKey?: string, privateKey?: string, subject?: string): VapidKeys | null {
  if (!publicKey || !privateKey || !subject) return null
  return pointOf(publicKey) && fromBase64Url(privateKey)?.length === 32 && /^(https:\/\/|mailto:)./.test(subject) ? { publicKey, privateKey, subject } : null
}

/** 주소를 받아 서버가 대신 부르므로 브라우저들의 푸시 서비스만 받는다. */
const SERVICES = ['fcm.googleapis.com', 'android.googleapis.com', 'push.services.mozilla.com', 'push.apple.com', 'notify.windows.com']
export function isPushEndpoint(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 1024 || !URL.canParse(value)) return false
  const { protocol, hostname } = new URL(value)
  return protocol === 'https:' && SERVICES.some((s) => hostname === s || hostname.endsWith(`.${s}`))
}
/** 브라우저가 준 구독에서 필요한 값만 꺼낸다. 하나라도 틀리면 null */
export function readSubscription(value: unknown): PushSubscriptionInfo | null {
  const { endpoint, keys } = (value ?? {}) as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } | null }
  if (!isPushEndpoint(endpoint) || !pointOf(keys?.p256dh) || fromBase64Url(keys?.auth)?.length !== 16) return null
  return { endpoint, keys: { p256dh: keys!.p256dh as string, auth: keys!.auth as string } }
}

const JWT_SECONDS = 12 * 60 * 60 // 표준이 허용하는 최대는 24시간이다.
/** 푸시 서비스(audienceOrigin)에 이 서버임을 증명하는 ES256 JWT */
export async function vapidJwt(subject: string, audienceOrigin: string, { publicKey, privateKey }: Pick<VapidKeys, 'publicKey' | 'privateKey'>, now: number) {
  const point = pointOf(publicKey)!
  const jwk = { kty: 'EC', crv: 'P-256', x: toBase64Url(point.slice(1, 33)), y: toBase64Url(point.slice(33)), d: privateKey }
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign'])
  const part = (value: object) => toBase64Url(text(JSON.stringify(value)))
  const body = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud: audienceOrigin, exp: Math.floor(now / 1000) + JWT_SECONDS, sub: subject })}`
  return `${body}.${toBase64Url(new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, text(body))))}`
}

/** HKDF-SHA256의 추출과 확장을 한 번에 한다. */
async function hkdf(salt: Bytes, secret: Bytes, info: Bytes, length: number): Promise<Bytes> {
  const key = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits'])
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, length * 8))
}

const ECDH = { name: 'ECDH', namedCurve: 'P-256' }
const RECORD = 4096
/** 푸시 서비스는 본문을 4096바이트까지 받는다. 머리말 86, 구분자 1, 인증 태그 16바이트를 뺀 길이다. */
const MAX_PAYLOAD = RECORD - 86 - 1 - 16
/** 구독한 브라우저만 풀 수 있게 암호화한다. opts는 표준의 예시 값으로 시험할 때만 쓴다. */
export async function encryptPushPayload({ keys }: Pick<PushSubscriptionInfo, 'keys'>, payload: Uint8Array, opts: { salt?: Bytes; pair?: CryptoKeyPair } = {}): Promise<Bytes> {
  const [client, auth] = [pointOf(keys.p256dh), fromBase64Url(keys.auth)]
  if (!client || !auth) throw new TypeError('invalid_subscription')
  if (payload.length > MAX_PAYLOAD) throw new RangeError('payload_too_large')
  const { salt = crypto.getRandomValues(new Uint8Array(16)), pair = (await crypto.subtle.generateKey(ECDH, true, ['deriveBits'])) as CryptoKeyPair } = opts
  const server = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey))
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: await crypto.subtle.importKey('raw', client, ECDH, false, []) }, pair.privateKey, 256))
  const ikm = await hkdf(auth, shared, concat(text('WebPush: info\0'), client, server), 32)
  const [cek, nonce] = await Promise.all([hkdf(salt, ikm, text('Content-Encoding: aes128gcm\0'), 16), hkdf(salt, ikm, text('Content-Encoding: nonce\0'), 12)])
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt'])
  const record = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, concat(payload, Uint8Array.of(2)))) // 2는 마지막 레코드라는 표시다.
  return concat(salt, Uint8Array.of(0, 0, RECORD >> 8, RECORD & 255, server.length), server, record)
}

/** 한 기기에 보낸다. 받은 HTTP 상태를 돌려주고, 연결하지 못하면 던진다. */
export async function sendPush(subscription: PushSubscriptionInfo, payload: object, vapid: VapidKeys, ttl: number, now: number): Promise<number> {
  const jwt = await vapidJwt(vapid.subject, new URL(subscription.endpoint).origin, vapid, now)
  const response = await fetch(subscription.endpoint, {
    method: 'POST',
    signal: AbortSignal.timeout(8000), // 화면이 기다리는 10초(src/kv.ts)보다 짧아야 한다.
    headers: { TTL: String(ttl), Urgency: 'normal', 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', Authorization: `vapid t=${jwt}, k=${vapid.publicKey}` },
    body: await encryptPushPayload(subscription, text(JSON.stringify(payload))),
  })
  await response.body?.cancel() // 읽지 않는 본문을 두면 Workers의 동시 연결 한도를 차지한다.
  return response.status
}
