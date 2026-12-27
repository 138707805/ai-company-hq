// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { encryptPushPayload, fromBase64Url, isPushEndpoint, readSubscription, toBase64Url, vapidJwt, vapidOf } from './webpush'

const ECDH = { name: 'ECDH', namedCurve: 'P-256' }
const utf8 = (s: string) => new TextEncoder().encode(s)
const bytes = (s: string) => fromBase64Url(s)!
const jwkOf = (point: string, d: string) => ({ kty: 'EC', crv: 'P-256', x: toBase64Url(bytes(point).slice(1, 33)), y: toBase64Url(bytes(point).slice(33)), d })

/** RFC 8291 부록 A의 예시 값 */
const RFC = {
  text: 'When I grow up, I want to be a watermelon',
  auth: 'BTBZMqHH6r4Tts7J_aSIgg',
  salt: 'DGv6ra1nlYgDCS1FRnbzlw',
  serverPublic: 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8',
  serverPrivate: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw',
  clientPublic: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
  clientPrivate: 'q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94',
  message: 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN',
}

/** 브라우저가 하는 일: 받은 본문의 머리말을 읽고 자기 개인키로 푼다. */
async function decrypt(message: Uint8Array<ArrayBuffer>, client: { point: Uint8Array<ArrayBuffer>; key: CryptoKey; auth: Uint8Array<ArrayBuffer> }) {
  const [salt, server, record] = [message.slice(0, 16), message.slice(21, 86), message.slice(86)]
  const hmac = async (key: Uint8Array<ArrayBuffer>, ...data: Uint8Array[]) => new Uint8Array(await crypto.subtle.sign('HMAC', await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']), new Uint8Array(data.flatMap((d) => [...d]))))
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: await crypto.subtle.importKey('raw', server, ECDH, false, []) }, client.key, 256))
  const one = Uint8Array.of(1)
  const ikm = await hmac(await hmac(client.auth, shared), utf8('WebPush: info\0'), client.point, server, one)
  const prk = await hmac(salt, ikm)
  const cek = (await hmac(prk, utf8('Content-Encoding: aes128gcm\0'), one)).slice(0, 16)
  const nonce = (await hmac(prk, utf8('Content-Encoding: nonce\0'), one)).slice(0, 12)
  const plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce }, await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['decrypt']), record))
  expect(plain.at(-1)).toBe(2) // 마지막 레코드라는 표시
  return new TextDecoder().decode(plain.slice(0, -1))
}

describe('base64url', () => {
  it('패딩 없이 바꾸고 그대로 되돌린다', () => {
    for (const list of [[], [255], [251, 255], [1, 2, 3], [...Array(65).keys()]]) {
      const text = toBase64Url(Uint8Array.from(list))
      expect(text).toMatch(/^[\w-]*$/)
      if (list.length) expect([...fromBase64Url(text)!]).toEqual(list)
    }
    expect(toBase64Url(Uint8Array.of(251, 255, 254))).toBe('-__-')
  })

  it.each<[unknown, string]>([['', '빈 글'], ['a', '길이'], ['ab==', '패딩'], ['a+b/', '표준 base64'], ['가나', '한글'], [1, '숫자'], [null, 'null'], [undefined, '없음']])('%j(%s)은 받지 않는다', (value) => {
    expect(fromBase64Url(value)).toBeNull()
  })
})

describe('VAPID', () => {
  const { serverPublic: publicKey, serverPrivate: privateKey } = RFC
  const subject = 'https://ai-company-hq-3y8.pages.dev'

  it('세 값이 모두 있고 형식이 맞아야 키로 본다', () => {
    expect(vapidOf(publicKey, privateKey, subject)).toEqual({ publicKey, privateKey, subject })
    expect(vapidOf(publicKey, privateKey, 'mailto:x')).not.toBeNull()
    for (const [a, b, c] of [
      [undefined, privateKey, subject], [publicKey, undefined, subject], [publicKey, privateKey, undefined], ['', '', ''],
      [privateKey, privateKey, subject], [publicKey, publicKey, subject], [`${publicKey}=`, privateKey, subject], [toBase64Url(new Uint8Array(65)), privateKey, subject],
      [publicKey, privateKey, 'http://hq.example'], [publicKey, privateKey, 'https://'], [publicKey, privateKey, 'hq.example'],
    ]) expect(vapidOf(a, b, c)).toBeNull()
  })

  it('JWT는 ES256이고 푸시 서비스의 오리진과 12시간의 끝을 담으며, 공개키로 확인된다', async () => {
    const now = 1_800_000_000_999
    const [head, body, signature, ...rest] = (await vapidJwt(subject, 'https://fcm.googleapis.com', { publicKey, privateKey }, now)).split('.')
    const parse = (part: string) => JSON.parse(new TextDecoder().decode(bytes(part)))
    expect([parse(head), parse(body), rest]).toEqual([{ typ: 'JWT', alg: 'ES256' }, { aud: 'https://fcm.googleapis.com', exp: 1_800_000_000 + 43_200, sub: subject }, []])
    expect(bytes(signature)).toHaveLength(64)
    const key = await crypto.subtle.importKey('raw', bytes(publicKey), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify'])
    const check = (data: string) => crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, bytes(signature), utf8(data))
    expect([await check(`${head}.${body}`), await check(`${head}.${body}x`)]).toEqual([true, false])
  })
})

describe('구독', () => {
  const endpoint = 'https://fcm.googleapis.com/fcm/send/abc'
  const keys = { p256dh: RFC.clientPublic, auth: RFC.auth }

  it('푸시 서비스의 https 주소만 받는다', () => {
    for (const host of ['fcm.googleapis.com', 'android.googleapis.com', 'updates.push.services.mozilla.com', 'web.push.apple.com', 'db5p.notify.windows.com']) expect(isPushEndpoint(`https://${host}/x`), host).toBe(true)
    for (const url of ['http://fcm.googleapis.com/x', 'https://evil.example/fcm.googleapis.com', 'https://evilfcm.googleapis.com.example/x', 'https://notfcm.googleapis.com/x', `https://fcm.googleapis.com${'@'}evil.example/x`, 'https://127.0.0.1/x', 'x', '', null, `https://fcm.googleapis.com/${'a'.repeat(1024)}`]) expect(isPushEndpoint(url), String(url).slice(0, 60)).toBe(false)
  })

  it('필요한 값만 꺼내고, 키의 길이나 첫 바이트가 다르면 받지 않는다', () => {
    expect(readSubscription({ endpoint, expirationTime: null, keys: { ...keys, extra: 1 } })).toEqual({ endpoint, keys })
    const compressed = toBase64Url(Uint8Array.from([2, ...bytes(keys.p256dh).slice(1)]))
    for (const bad of [null, 'x', {}, { endpoint }, { endpoint, keys: null }, { endpoint, keys: { p256dh: keys.p256dh } }, { endpoint, keys: { ...keys, auth: 'AAAA' } }, { endpoint, keys: { ...keys, p256dh: keys.auth } }, { endpoint, keys: { ...keys, p256dh: compressed } }, { endpoint: 'https://evil.example', keys }]) expect(readSubscription(bad)).toBeNull()
  })
})

describe('본문 암호화(aes128gcm)', () => {
  it('RFC 8291의 예시와 한 바이트도 다르지 않다', async () => {
    const pair = {
      publicKey: await crypto.subtle.importKey('raw', bytes(RFC.serverPublic), ECDH, true, []),
      privateKey: await crypto.subtle.importKey('jwk', jwkOf(RFC.serverPublic, RFC.serverPrivate), ECDH, false, ['deriveBits']),
    }
    const message = await encryptPushPayload({ keys: { p256dh: RFC.clientPublic, auth: RFC.auth } }, utf8(RFC.text), { salt: bytes(RFC.salt), pair })
    expect(toBase64Url(message)).toBe(RFC.message)
    const key = await crypto.subtle.importKey('jwk', jwkOf(RFC.clientPublic, RFC.clientPrivate), ECDH, false, ['deriveBits'])
    expect(await decrypt(message, { point: bytes(RFC.clientPublic), key, auth: bytes(RFC.auth) })).toBe(RFC.text)
  })

  it('보낼 때마다 새 소금과 임시 키를 쓰고, 구독한 브라우저가 풀면 같은 글이다', async () => {
    const client = (await crypto.subtle.generateKey(ECDH, true, ['deriveBits'])) as CryptoKeyPair
    const point = new Uint8Array(await crypto.subtle.exportKey('raw', client.publicKey))
    const auth = crypto.getRandomValues(new Uint8Array(16))
    const keys = { p256dh: toBase64Url(point), auth: toBase64Url(auth) }
    const text = JSON.stringify({ title: '[정보본부] 오늘 날씨', body: '맑음' })
    const [a, b] = await Promise.all([1, 2].map(() => encryptPushPayload({ keys }, utf8(text))))
    expect([...a.slice(16, 21)]).toEqual([0, 0, 16, 0, 65]) // 레코드 크기 4096, 공개키 길이 65
    expect(a[21]).toBe(4)
    expect(a).toHaveLength(86 + utf8(text).length + 1 + 16)
    expect(toBase64Url(a.slice(0, 16))).not.toBe(toBase64Url(b.slice(0, 16)))
    expect(toBase64Url(a.slice(21, 86))).not.toBe(toBase64Url(b.slice(21, 86)))
    for (const message of [a, b]) expect(await decrypt(message, { point, key: client.privateKey, auth })).toBe(text)
  })

  it('키가 틀렸거나 푸시 서비스가 받는 4096바이트를 넘으면 던진다', async () => {
    const keys = { p256dh: RFC.clientPublic, auth: RFC.auth }
    await expect(encryptPushPayload({ keys: { ...keys, p256dh: 'AAAA' } }, utf8('x'))).rejects.toThrow('invalid_subscription')
    await expect(encryptPushPayload({ keys }, new Uint8Array(3994))).rejects.toThrow('payload_too_large')
    expect(await encryptPushPayload({ keys }, new Uint8Array(3993))).toHaveLength(4096)
  })
})
