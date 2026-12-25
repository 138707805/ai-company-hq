// AI마다 따로 받은 연결 코드로 맡은 지시와 현황을 읽고 결과만 보고하는 통로. 지우기, 설정, 모드 변경은 없다.
import { AIS, headOf, isAi, owners, reportId, type AiId } from '../../../src/agents'
import { isUrgent } from '../../../src/data'
import { handover } from '../../../src/handover'
import { merge, stable, type Change } from '../../../src/live'
import { DEFAULTS, type State } from '../../../src/storage'
import { accept, bearer, json, limited, lines, readBody, serveLater, type Later } from '../hq'
import { run, type DB, type LiveEnv } from '../live'
import { review } from '../review'

const MAX_WORK = 50

const sha256 = async (text: string) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))].map((b) => b.toString(16).padStart(2, '0')).join('')

/** 연결 코드로 어느 AI인지 찾고 다녀간 시각을 남긴다. CEO 토큰으로는 들어올 수 없고, 이 코드로 다른 주소를 부를 수도 없다. */
async function enter(request: Request, { HQ_DB: db }: LiveEnv): Promise<Response | { db: DB; me: AiId; code: string }> {
  if (!db) return json({ error: 'db_missing' }, 501)
  const wait = limited(request, Date.now())
  if (wait) return wait
  const code = bearer(request)
  const [[agent]] = code ? await run(db, ['UPDATE agents SET seen = ?2 WHERE hash = ?1 RETURNING id', await sha256(code), new Date().toISOString()]) : [[]]
  return code && isAi(agent?.id) ? { db, me: agent.id, code } : json({ error: 'unauthorized' }, 401)
}

/** 서버에 있는 상태와, 그중 이 AI가 맡아 아직 보고하지 않은 지시. 비공개 앱과 관리자 주소는 읽지도 않는다. */
async function assigned(db: DB, me: AiId) {
  const [rows] = await run(db, ['SELECT key, value FROM items WHERE value IS NOT NULL AND key NOT LIKE ?1', 'app:%'])
  const state: State = { ...DEFAULTS, ...merge(DEFAULTS, rows.map(({ key, value }) => [key, value] as Change)) }
  const mine = (state.commands ?? []).filter((c) => !c.done && owners(c, state.reports, state.mode).includes(me))
  return { state, mine, reported: (id: string, ai = me) => state.reports?.find((r) => r.command === id && r.ai === ai) }
}

async function work(request: Request, env: LiveEnv): Promise<Response> {
  const entered = await enter(request, env)
  if (entered instanceof Response) return entered
  const { db, me } = entered
  const { state, mine, reported } = await assigned(db, me)
  const commands = mine.filter((c) => reported(c.id)?.state !== 'done').slice(0, MAX_WORK)
  const now = Date.now()
  const acting = headOf(state.mode) === me
  return json({
    ai: me,
    acting,
    at: new Date(now).toISOString(),
    brief: handover({ ...state, commands }, now, me, acting && me !== AIS[0].id),
    work: commands.map(({ id, at, text, division }) => ({ id, at, text, division, state: reported(id) ? 'doing' : 'waiting', startedAt: reported(id)?.at })),
  })
}

async function report(request: Request, env: LiveEnv, later?: Later): Promise<Response> {
  const entered = await enter(request, env)
  if (entered instanceof Response) return entered
  const { db, me, code } = entered
  const body = await readBody(request, code)
  if (body instanceof Response) return body
  const { id, state } = body
  const text = typeof body.text === 'string' ? lines(body.text) : '' // 길이는 readBody가 본다.
  if (typeof id !== 'string' || !(state === 'doing' || (state === 'done' && text))) return json({ error: 'invalid_report' }, 400)
  const { state: now, mine, reported } = await assigned(db, me)
  const command = mine.find((c) => c.id === id)
  if (!command) return json({ error: 'not_assigned' }, 404)
  // 정하지 않은 지시는 먼저 시작한 AI 하나만 맡는다. 비상 모드에서 앞의 AI가 끝내지 못한 것은 막지 않고, 이미 시작한 AI의 보고는 늦어도 받는다.
  // 같은 AI가 두 번 시작하는 것도 막아, 겹친 예약 작업이 같은 일을 두 번 하지 않는다.
  const others = command.ai?.length || (state === 'done' && reported(id)) ? [] : AIS.map((a) => a.id).filter((ai) => ai !== me && !(isUrgent(now.mode) && reported(id, ai)?.state === 'doing'))
  const taken = [...others, ...(state === 'doing' ? [me] : [])].map((ai) => `report:${reportId(id, ai)}`)
  const [saved] = await run(
    db,
    [
      `INSERT INTO items (key, value, rev) SELECT ?1, ?2, (SELECT COALESCE(MAX(rev), 0) + 1 FROM items)
        WHERE NOT EXISTS (SELECT 1 FROM items WHERE value IS NOT NULL AND key IN (SELECT value FROM json_each(?3)))
        ON CONFLICT (key) DO UPDATE SET value = excluded.value, rev = excluded.rev RETURNING key`,
      `report:${reportId(id, me)}`,
      stable({ command: id, ai: me, state, at: new Date().toISOString(), ...(text && { text }) }),
      JSON.stringify(taken),
    ],
  )
  if (!saved.length) return json({ error: 'already_taken' }, 409)
  if (state === 'done') later?.(review(env, db, id))
  return json({ ok: true })
}

/** 대표가 AI의 연결 코드를 만들거나 끊는다. 코드는 이 응답에만 있고 DB에는 해시만 남는다. */
async function key(request: Request, env: LiveEnv): Promise<Response> {
  const accepted = await accept(request, env, Date.now())
  if (accepted instanceof Response) return accepted
  const { HQ_DB: db } = env
  if (!db) return json({ error: 'db_missing' }, 501)
  const { ai, on } = accepted.body
  if (!isAi(ai) || typeof on !== 'boolean') return json({ error: 'invalid_agent' }, 400)
  if (!on) {
    await run(db, ['DELETE FROM agents WHERE id = ?1', ai])
    return json({ ok: true })
  }
  const code = `${crypto.randomUUID()}${crypto.randomUUID()}`.replaceAll('-', '')
  await run(db, ['INSERT OR REPLACE INTO agents (id, hash) VALUES (?1, ?2)', ai, await sha256(code)])
  return json({ ok: true, code })
}

export const onRequest = serveLater([
  ['/api/agent/work', 'GET', work],
  ['/api/agent/report', 'POST', report],
  ['/api/agent/key', 'POST', key],
])
