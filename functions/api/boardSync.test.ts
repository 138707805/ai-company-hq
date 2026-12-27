// @vitest-environment node
import { beforeEach, describe, expect, it } from 'vitest'
import { merge, type Change } from '../../src/live'
import { DEFAULTS } from '../../src/storage'
import { fakeD1 } from '../../src/test-d1'
import { onRequest, type Env } from './hq'
import { run } from './live'

const SECRET = 'test-only-value'
const at = '2026-12-27T01:00:00.000Z'
const NOW = expect.stringMatching(/^\d{4}-.+Z$/)
let store: Map<string, string>
let env: Env
let db: ReturnType<typeof fakeD1>['db']
let ip = 0

const kv = (id: string, text = '배포된 앱을 점검해 줘', rest = {}) => ({ id, at, action: 'instruct', division: 'dev', text, status: 'queued', ...rest })
const order = (id: string, rest = {}) => ({ id, at, text: '배포된 앱을 점검해 줘', division: 'dev', done: false, ...rest })
const save = (...list: [key: string, value: object | null, rev: number][]) => run(db, ...list.map(([key, value, rev]): [string, ...(string | number)[]] => ['INSERT INTO items (key, value, rev) VALUES (?1, json(?2), ?3)', key, JSON.stringify(value), rev]))
const items = async () => (await run(db, ["SELECT key, value, rev FROM items WHERE key NOT LIKE 'command:%' ORDER BY rev"]))[0].map(({ key, value, rev }) => [key, JSON.parse(String(value)), rev])

const post = (body: object, on = env) =>
  onRequest({ request: new Request('https://hq.example/api/command/status', { method: 'POST', headers: { 'CF-Connecting-IP': `203.0.113.${ip}`, Authorization: `Bearer ${SECRET}` }, body: JSON.stringify(body) }), env: on })
/** 메모 앞에는 맡은 부서(dev)의 발신자 머리가 붙는다. 이미 `[이름]`으로 시작하면 그대로다. */
const prefixed = (note?: string) => (note && !note.startsWith('[') ? `[개발본부] ${note}` : note)
/** 상태를 바꾸고, 응답이 게시판과 상관없이 늘 같은 모양인지 본다. */
async function change(body: { id: string; status: string; note?: string }, on = env) {
  const response = await post(body, on)
  expect(response.status).toBe(200)
  const reply = await response.json()
  const entry = JSON.parse(store.get('hq:commands')!).find((c: { id: string }) => c.id === body.id)
  expect(entry).toMatchObject({ ...body, ...(body.note !== undefined && { note: prefixed(body.note) }) })
  expect(reply).toEqual({ configured: true, ok: true, command: entry })
}

beforeEach(() => {
  store = new Map([['hq:commands', JSON.stringify([kv('r1'), kv('r2', '다른 지시')])]])
  db = fakeD1().db
  env = { CEO_TOKEN: SECRET, HQ_DB: db, HQ_KV: { get: async (key) => store.get(key) ?? null, put: async (key, value) => void store.set(key, value) } }
  ip++
})

describe('POST /api/command/status가 AI 업무 게시판을 맞춘다', () => {
  it('네 상태를 단계와 피클의 보고로 옮기고, 번호를 이어서 매긴다', async () => {
    await save(['command:l1', order('l1', { remoteId: 'r1' }), 4], ['command:l2', order('l2', { text: '다른 지시' }), 7])
    await change({ id: 'r1', status: 'running', note: '시작했어요' })
    const doing = { command: 'l1', ai: 'pickle', state: 'doing', at: NOW }
    expect(await items()).toEqual([['relay:l1', { stage: 3, at: NOW }, 8], ['report:l1/pickle', doing, 9]])
    await change({ id: 'r1', status: 'blocked', note: '' })
    expect(await items()).toEqual([['relay:l1', { stage: 4, at: NOW }, 10], ['report:l1/pickle', { ...doing, text: '[개발본부] 보류되었습니다' }, 11]])
    await change({ id: 'r1', status: 'done', note: '[개발본부] 앱 13개 모두 정상' })
    expect(await items()).toEqual([['relay:l1', { stage: 5, at: NOW }, 12], ['report:l1/pickle', { ...doing, state: 'done', text: '[개발본부] 앱 13개 모두 정상' }, 13]])
    await change({ id: 'r1', status: 'queued' }) // 보고는 그대로 둔다.
    expect((await items()).map(([key, value, rev]) => [key, value.stage ?? value.state, rev])).toEqual([['report:l1/pickle', 'done', 13], ['relay:l1', 1, 14]])
  })

  it('옮긴 항목은 화면이 그대로 받아 넣을 수 있다', async () => {
    await save(['command:l1', order('l1', { remoteId: 'r1' }), 1])
    await change({ id: 'r1', status: 'done' })
    const rows = (await run(db, ['SELECT key, value FROM items']))[0].map(({ key, value }) => [key, value] as Change)
    expect(merge(DEFAULTS, rows)).toMatchObject({ relay: { l1: { stage: 5 } }, reports: [{ command: 'l1', ai: 'pickle', state: 'done', text: '[개발본부] 완료되었습니다' }] })
  })

  it('이어진 id, 같은 id, 이어지지 않은 같은 글의 최신 순으로 찾는다', async () => {
    const relays = async () => (await items()).filter(([key]) => String(key).startsWith('relay:')).map(([key]) => key)
    await save(['command:old', order('old', { text: ' 배포된 앱을 점검해 줘 ' }), 9], ['command:new', order('new', { at: '2026-12-27T02:00:00.000Z' }), 1], ['command:linked', order('linked', { at: '2026-12-27T03:00:00.000Z', remoteId: 'other' }), 2])
    await change({ id: 'r1', status: 'running' })
    expect(await relays()).toEqual(['relay:new'])
    await save(['command:r1', order('r1', { text: '고친 글' }), 20])
    await change({ id: 'r1', status: 'done' })
    expect(await relays()).toEqual(['relay:new', 'relay:r1'])
    await save(['command:mine', order('mine', { text: '고친 글', remoteId: 'r1' }), 30])
    await change({ id: 'r1', status: 'done' })
    expect(await relays()).toEqual(['relay:new', 'relay:r1', 'relay:mine'])
  })

  it('게시판에 없거나 지운 지시면 아무것도 쓰지 않는다', async () => {
    await save(['command:gone', null, 1], ['command:x', order('x', { text: '전혀 다른 글' }), 2])
    await run(db, ["UPDATE items SET value = NULL WHERE key = 'command:gone'"])
    await change({ id: 'r1', status: 'done', note: '끝' })
    expect(await items()).toEqual([])
    expect((await run(db, ['SELECT key FROM items']))[0]).toHaveLength(2)
  })

  it('맡긴 AI의 이름으로 남기고, 새 메모가 없으면 이미 받은 보고와 예외 통과 사유를 지우지 않는다', async () => {
    const report = { command: 'l1', ai: 'muse', state: 'done', at, text: '뮤즈의 긴 보고' }
    const passed = { stage: 5, at, override: { reason: '급한 건', at, by: 'ceo', overridden: ['qa'] } }
    await save(['command:l1', order('l1', { remoteId: 'r1', ai: ['muse', 'claude'] }), 1], ['report:l1/muse', report, 2], ['relay:l1', passed, 3])
    await change({ id: 'r1', status: 'done' })
    expect(await items()).toEqual([['report:l1/muse', report, 2], ['relay:l1', passed, 3]])
    await change({ id: 'r1', status: 'running', note: '다시 봅니다' })
    expect(await items()).toEqual([['report:l1/muse', report, 2], ['relay:l1', { stage: 3, at: NOW }, 4]])
    await change({ id: 'r1', status: 'done', note: '새 결과' })
    expect((await items()).at(-1)).toEqual(['report:l1/muse', { ...report, at: NOW, text: '[개발본부] 새 결과' }, 6])
  })

  it('HQ_DB가 없거나 표가 없거나 실패해도 KV는 바뀌고 응답은 같다', async () => {
    await change({ id: 'r1', status: 'done', note: '끝' }, { ...env, HQ_DB: undefined })
    await change({ id: 'r1', status: 'running', note: '표 없음' })
    const broken = { prepare: () => { throw new Error('down') }, batch: async () => { throw new Error('down') } }
    await change({ id: 'r1', status: 'blocked', note: '장애' }, { ...env, HQ_DB: broken })
  })
})
