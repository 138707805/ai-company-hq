// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeD1 } from '../../src/test-d1'
import { callOf, candidate, lastThursday, sameKey, type VolunteerView } from '../../src/volunteer'
import { wake } from './duties'
import type { Env } from './hq'
import { collect, onRequest } from './volunteer'

const TOKEN = 'test-only-value'
const KEY = 'sample/key+=='
const AREA = '3740000'
const kst = (time: string) => Date.parse(`${time}:00+09:00`)
const THU = kst('2027-01-07T09:05')
type Row = Record<string, string | number>
const xml = (rows: Row[], code = '00', total = rows.length) =>
  `<response><header><resultCode>${code}</resultCode></header><body><items>${rows.map((r) => `<item>${Object.entries(r).map(([k, v]) => `<${k}>${v}</${k}>`).join('')}</item>`).join('')}</items><totalCount>${total}</totalCount></body></response>`
const row = (id: number, more: Row = {}): Row => ({
  progrmRegistNo: id, progrmSj: `책 정리 ${'가나다라마바사아자차카타파하'[id % 14]}`, nanmmbyNm: `도서관${id}`, mnnstNm: `도서관${id}`, adultPosblAt: 'Y', progrmBgnde: '20270102', progrmEndde: '20270131',
  noticeBgnde: '20261223', noticeEndde: '20270131', actBeginTm: 9, actEndTm: 13, actWkdy: '0000011', rcritNmpr: 2, appTotal: 0, actPlace: '자료실', telno: '담당 번호', nanmmbyNmAdmn: '담당자', ...more,
})

let rows: Row[]
let urls: string[]
let env: Env
let store: Map<string, string>
let ip = 0
const call = async (body?: object, token = TOKEN) => {
  const response = await onRequest({ request: new Request('https://hq.example/api/volunteer', { method: body ? 'POST' : 'GET', headers: { Authorization: `Bearer ${token}`, 'CF-Connecting-IP': `198.51.100.${ip}` }, body: body && JSON.stringify(body) }), env })
  return { status: response.status, data: (await response.json()) as VolunteerView & { error?: string } }
}
const serveApi = (reply?: (url: URL) => Response) =>
  vi.stubGlobal('fetch', vi.fn(async (input: string) => {
    const url = new URL(String(input))
    urls.push(String(input))
    if (reply) return reply(url)
    const id = url.searchParams.get('progrmRegistNo')
    return new Response(xml(id ? rows.filter((r) => String(r.progrmRegistNo) === id) : rows))
  }))

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: THU })
  ip++
  rows = [row(1)]
  urls = []
  store = new Map()
  env = { CEO_TOKEN: TOKEN, DATA_GO_KR_KEY: KEY, HQ_DB: fakeD1().db, HQ_KV: { get: async (k) => store.get(k) ?? null, put: async (k, v) => void store.set(k, v) } }
  serveApi()
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('이번 주 자원봉사', () => {
  it('지역을 고르기 전에는 부르지 않고, 고르면 바로 한 번, 그 뒤로는 목요일마다 모은다', async () => {
    expect(await collect(env, THU)).toBeNull()
    expect(urls).toEqual([])
    expect((await call({ area: AREA })).data).toMatchObject({ area: AREA, at: '', calls: [] })
    expect(await collect(env, kst('2027-01-04T12:00'))).toBe(1)
    expect(urls[0]).toContain('serviceKey=sample%2Fkey%2B%3D%3D&')
    expect(urls[0]).toContain(`schSign1=${AREA}`)
    expect(await collect(env, kst('2027-01-07T08:59'))).toBeNull()
    rows = [row(1), row(2)]
    expect(await collect(env, THU)).toBe(1)
    expect(await collect(env, THU + 300_000)).toBeNull()
    const { data } = await call()
    expect(data.calls).toMatchObject([{ id: '2', days: '토·일', hours: '9시~13시', close: '2027-01-31', want: 2, applied: 0 }])
    expect(JSON.stringify(data)).not.toMatch(/담당/)
  })

  it('다섯 건까지, 실력을 쓰는 일과 마감이 가까운 것부터, 한 기관에서는 하나만 고른다', async () => {
    rows = [1, 2, 3, 4, 5, 6].map((id) => row(id, { noticeEndde: `202701${20 + id}` }))
    rows.push(row(7, { progrmSj: '스마트폰 사용 안내' }), row(8, { nanmmbyNm: '도서관1', noticeEndde: '20270122' }))
    await call({ area: AREA })
    expect(await collect(env, THU)).toBe(5)
    const { data } = await call()
    expect(data.calls.map((c) => c.id)).toEqual(['7', '1', '2', '3', '4'])
    expect(data.calls[0].skill).toBe(true)
  })

  it('새 모집을 듀엣에게 쪽지로 알린다. 없으면 보내지 않는다', async () => {
    await call({ area: AREA })
    await collect(env, THU)
    const notes = () => JSON.parse(store.get('hq:relay') ?? '[]')
    expect(notes()).toMatchObject([{ to: 'claude', topic: '이번 주 자원봉사 1건' }])
    await collect(env, THU + 7 * 86_400_000)
    expect(notes()).toHaveLength(1)
  })

  it('실패하면 까닭을 남기고 한 시간 뒤에 다시 한다. 인증키는 어디에도 남기지 않는다', async () => {
    await call({ area: AREA })
    serveApi(() => new Response('<OpenAPI_ServiceResponse><cmmMsgHeader><returnReasonCode>30</returnReasonCode></cmmMsgHeader></OpenAPI_ServiceResponse>', { status: 400 }))
    expect(await collect(env, THU)).toBeNull()
    const { data } = await call()
    expect(data).toMatchObject({ error: 'key', at: '' })
    expect(JSON.stringify(data)).not.toContain('sample')
    serveApi()
    expect(await collect(env, THU + 300_000)).toBeNull()
    expect(await collect(env, THU + 3_600_000)).toBe(1)
    delete env.DATA_GO_KR_KEY
    await collect(env, THU + 7 * 86_400_000)
    expect((await call()).data).toMatchObject({ error: 'key_missing', calls: [{ id: '1' }] })
  })

  it('연결이 끊겨도 앱을 깨우는 일은 끝까지 간다', async () => {
    await call({ area: AREA })
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new Error('down'))))
    expect(await wake(env, THU)).toMatchObject({ started: 0 })
    expect((await call()).data.error).toBe('api')
  })

  it('로그인하지 않았거나 없는 지역이면 거절하고, 빈 지역이면 멈춘다', async () => {
    expect((await call(undefined, 'wrong')).status).toBe(401)
    expect((await call({ area: '123' })).status).toBe(400)
    await call({ area: AREA })
    await call({ area: '' })
    expect(await collect(env, THU)).toBeNull()
  })
})

describe('고르는 규칙', () => {
  const item = (more: Row) => Object.entries(row(1, more)).map(([k, v]) => `<${k}>${v}</${k}>`).join('')
  it('마감했거나 아직 열리지 않았거나 청소년만 받는 모집은 뺀다', () => {
    expect(candidate(item({}), '2027-01-07')).toMatchObject({ id: '1', close: '2027-01-31' })
    expect(candidate(item({ noticeEndde: '20270106' }), '2027-01-07')).toBeNull()
    expect(candidate(item({ noticeBgnde: '20270108' }), '2027-01-07')).toBeNull()
    expect(candidate(item({ adultPosblAt: 'N' }), '2027-01-07')).toBeNull()
  })
  it('평일에만 하는 모집과 다 찬 하루짜리를 빼고, 요일을 읽지 못하면 비워 둔다', () => {
    expect(callOf(item({ actWkdy: '1111100' }), false)).toBeNull()
    expect(callOf(item({ actWkdy: '월,화,토' }), false)?.days).toBe('토')
    expect(callOf(item({ actWkdy: '' }), false)?.days).toBe('')
    expect(callOf(item({ progrmEndde: '20270102', appTotal: 2 }), false)).toBeNull()
    expect(callOf(item({ actBeginTm: 1330, progrmSj: '&lt;b&gt; 책 &amp; 정리' }), false)).toMatchObject({ hours: '13시 30분~13시', title: '<b> 책 & 정리' })
  })
  it('달만 바꿔 다시 올린 모집을 같은 것으로 본다', () => {
    expect(sameKey('가', '■ 1월 [오전] 안내')).toBe(sameKey('가', '■ 12월 [오전] 안내'))
    expect(sameKey('가', '1월 [오전] 안내')).not.toBe(sameKey('가', '1월 [오후] 안내'))
  })
  it.each([['2027-01-07T08:59', '2026-12-31T09:00'], ['2027-01-07T09:00', '2027-01-07T09:00'], ['2027-01-06T23:00', '2026-12-31T09:00'], ['2027-01-09T00:30', '2027-01-07T09:00']])('%s의 가장 최근 목요일 9시는 %s', (now, want) => {
    expect(lastThursday(kst(now))).toBe(kst(want))
  })
})
