// @vitest-environment node
import { beforeEach, describe, expect, it } from 'vitest'
import { PROVIDER_IDS } from '../../src/providers'
import { onRequest, signSession, type Env } from './hq'

const ORIGIN = 'https://hq.example'
const SECRET = 'test-only-value'
const KEYS = {
  GEMINI_API_KEY: 'fake-gemini-key-aaaa1111',
  GROQ_API_KEY: 'fake-groq-key-bbbb2222',
  OPENROUTER_API_KEY: 'fake-openrouter-key-cccc3333',
  GAMMA_API_KEY: 'fake-gamma-key-dddd4444',
} as const
let store: Map<string, string>
let env: Env
let ip = 0

beforeEach(() => {
  store = new Map()
  env = { CEO_TOKEN: SECRET, HQ_KV: { get: async (key) => store.get(key) ?? null, put: async (key, value) => void store.set(key, value) }, AI: { run: async () => ({}) } }
  ip++
})

const call = (headers: Record<string, string> = { Authorization: `Bearer ${SECRET}` }, on = env) =>
  onRequest({ request: new Request(`${ORIGIN}/api/providers`, { headers: { 'CF-Connecting-IP': `192.0.2.${ip}`, ...headers } }), env: on })

describe('GET /api/providers — 0원 무료 AI 4종 독립 연동 상태', () => {
  it('KV가 없으면 configured: false, 인증이 없거나 틀리면 401이고 등록 여부도 주지 않는다', async () => {
    expect(await (await call({}, { CEO_TOKEN: SECRET })).json()).toEqual({ configured: false })
    for (const headers of [{}, { Authorization: '' }, { Authorization: 'Bearer wrong' }, { Authorization: 'Basic x' }] as Record<string, string>[]) {
      const response = await call(headers)
      expect(response.status).toBe(401)
      expect(await response.json()).toEqual({ error: 'unauthorized' })
    }
  })

  it('30일 로그인 쿠키로도 읽는다', async () => {
    const { value } = await signSession(SECRET, Date.now())
    const response = await call({ Cookie: `hq_session=${value}` })
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ configured: true, providers: { 'workers-ai': true, groq: false, openrouter: false, gemini: false, gamma: false } })
  })

  it('4종 시크릿이 다 있으면 모두 true, 없으면 false를 불리언으로만 돌려준다', async () => {
    const before = await (await call()).json()
    expect(before).toEqual({ configured: true, providers: { 'workers-ai': true, groq: false, openrouter: false, gemini: false, gamma: false } })
    const all = await (await call({ Authorization: `Bearer ${SECRET}` }, { ...env, ...KEYS })).json()
    expect(all).toEqual({ configured: true, providers: { 'workers-ai': true, groq: true, openrouter: true, gemini: true, gamma: true } })
    expect(Object.keys(all.providers).sort()).toEqual([...PROVIDER_IDS].sort())
  })

  it('응답에는 키 값도, 키의 일부 문자도 담지 않는다', async () => {
    const response = await call({ Authorization: `Bearer ${SECRET}` }, { ...env, ...KEYS })
    const text = await response.text()
    expect(response.headers.get('content-type')).toContain('application/json')
    expect(response.headers.get('cache-control')).toBe('no-store')
    for (const value of Object.values(KEYS)) {
      expect(text).not.toContain(value)
      // 앞 6글자 같은 일부 조각도 나오면 안 된다.
      expect(text).not.toContain(value.slice(0, 6))
    }
    expect(text).not.toContain(SECRET)
    expect(text).not.toMatch(/secret|key/i) // 응답 본문에는 시크릿 이름조차 담지 않는다.
  })

  it('POST는 405이고 Allow에 GET을 적는다', async () => {
    const response = await onRequest({
      request: new Request(`${ORIGIN}/api/providers`, { method: 'POST', headers: { 'CF-Connecting-IP': `192.0.2.${ip}`, Authorization: `Bearer ${SECRET}` } }),
      env: { ...env, ...KEYS },
    })
    expect(response.status).toBe(405)
    expect(response.headers.get('Allow')).toBe('GET')
  })
})
