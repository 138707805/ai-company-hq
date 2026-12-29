// AI마다 따로 받은 연결 코드로 맡은 지시와 현황을 읽고, 결과와 인수인계 메모만 남기는 공통 통로. 지우기, 결제, 제출, 설정, 모드 변경은 없다.
import { HEARTBEAT_TTL_MS, queueMode, type Duty } from '../../../src/acting'
import { AIS, headOf, isAi, isAssistant, isLead, owners, reportId, type AiId, type LeadId } from '../../../src/agents'
import { LEGAL_DIRECT, isUrgent } from '../../../src/data'
import { handover } from '../../../src/handover'
import { LEGAL_PANELS, doneIn } from '../../../src/legal'
import { merge, stable, type Change, type LiveActing } from '../../../src/live'
import { agenda, upcoming } from '../../../src/ops'
import { QA_GATES, gateCount, isOpen, qaItems } from '../../../src/qa'
import { DEFAULTS, type State } from '../../../src/storage'
import { accept, bearer, json, limited, lines, mirrorReport, readBody, serveLater, type Later } from '../hq'
import { run, settle, type DB, type LiveEnv } from '../live'
import { review } from '../review'
import { autoTriage } from '../triage'

const MAX_WORK = 50
const MAX_SHARED = 10

const sha256 = async (text: string) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))].map((b) => b.toString(16).padStart(2, '0')).join('')

/** 연결 코드로 어느 AI인지 찾고 다녀간 시각을 남긴다. 어느 주소를 불러도 하트비트로 치고, 총괄을 바로 다시 정한다. CEO 토큰으로는 들어올 수 없고, 이 코드로 다른 주소를 부를 수도 없다. */
async function enter(request: Request, { HQ_DB: db }: LiveEnv): Promise<Response | { db: DB; me: AiId; code: string; now: Awaited<ReturnType<typeof settle>> }> {
  if (!db) return json({ error: 'db_missing' }, 501)
  const wait = limited(request, Date.now())
  if (wait) return wait
  const code = bearer(request)
  const [[agent]] = code ? await run(db, ['UPDATE agents SET seen = ?2 WHERE hash = ?1 RETURNING id', await sha256(code), new Date().toISOString()]) : [[]]
  return code && isAi(agent?.id) ? { db, me: agent.id, code, now: await settle(db, Date.now()) } : json({ error: 'unauthorized' }, 401)
}

/** 서버에 있는 상태와, 그중 이 AI가 맡아 아직 보고하지 않은 지시. 비공개 앱과 관리자 주소는 읽지도 않는다. */
async function assigned(db: DB, me: AiId, duty: Duty, settled?: LeadId) {
  const [rows] = await run(db, ['SELECT key, value FROM items WHERE value IS NOT NULL AND key NOT LIKE ?1', 'app:%'])
  const state: State = { ...DEFAULTS, ...merge(DEFAULTS, rows.map(({ key, value }) => [key, value] as Change)) }
  const mode = queueMode(duty, settled) // 앞의 AI가 끊겨 넘겨받았으면 비상 모드처럼 나뉜다. settled는 settle()가 정한 지금 총괄.
  const mine = (state.commands ?? []).filter((c) => !c.done && owners(c, state.reports, mode).includes(me))
  return { state, mode, mine, reported: (id: string, ai = me) => state.reports?.find((r) => r.command === id && r.ai === ai) }
}

/** 어느 AI나 읽는 일정·검수·법무의 요약. 저장된 항목에서 계산하고, 메모와 비공개 앱은 넣지 않는다. */
const shared = (state: State, now: number) => ({
  deadlines: upcoming(agenda(state, now)).slice(0, MAX_SHARED).map(({ name, at, left }) => ({ name, at, left: left.label })),
  qa: qaItems(state.qa).map((i) => ({ name: i.name, gates: `${gateCount(i)}/${QA_GATES.length}`, state: isOpen(i) ? 'open' : i.verdict })),
  legal: LEGAL_DIRECT.parts.map((part) => ({ part, done: doneIn(LEGAL_PANELS[part].checks, state.legal), total: LEGAL_PANELS[part].checks.length })),
})

async function work(request: Request, env: LiveEnv): Promise<Response> {
  const entered = await enter(request, env)
  if (entered instanceof Response) return entered
  const { db, me, now: head } = entered
  const { state, mode, mine, reported } = await assigned(db, me, head.duty, head.acting)
  const commands = mine.filter((c) => reported(c.id)?.state !== 'done').slice(0, MAX_WORK)
  const now = Date.now()
  const acting = headOf(mode) === me // AI를 정하지 않은 지시까지 맡는가
  return json({
    ai: me,
    acting,
    at: new Date(now).toISOString(),
    brief: handover({ ...state, commands }, now, me, acting && me !== AIS[0].id),
    work: commands.map(({ id, at, text, division }) => ({ id, at, text, division, state: reported(id) ? 'doing' : 'waiting', startedAt: reported(id)?.at })),
    head: head.acting,
    auto: head.auto,
    handoff: state.handoff ?? null,
    shared: shared(state, now),
  })
}

/** 할 일이 없을 때 신호만 남긴다. 시각은 enter가 이미 적었다. */
async function heartbeat(request: Request, env: LiveEnv): Promise<Response> {
  const entered = await enter(request, env)
  if (entered instanceof Response) return entered
  const { me, now } = entered
  return json({ ok: true, ai: me, head: now.acting, auto: now.auto, ttlMinutes: HEARTBEAT_TTL_MS / 60_000 })
}

/** 다음 AI와 화면이 함께 보는 인수인계 메모. 한 건만 두고 새로 쓰면 바꾼다. */
async function note(request: Request, env: LiveEnv): Promise<Response> {
  const entered = await enter(request, env)
  if (entered instanceof Response) return entered
  const { db, me, code } = entered
  const body = await readBody(request, code)
  if (body instanceof Response) return body
  const text = typeof body.text === 'string' ? lines(body.text) : ''
  if (!text) return json({ error: 'invalid_note' }, 400)
  await run(db, [
    "INSERT INTO items (key, value, rev) SELECT 'handoff:now', ?1, (SELECT COALESCE(MAX(rev), 0) + 1 FROM items) WHERE true ON CONFLICT (key) DO UPDATE SET value = excluded.value, rev = excluded.rev",
    stable({ ai: me, at: new Date().toISOString(), text }),
  ])
  return json({ ok: true })
}

async function report(request: Request, env: LiveEnv, later?: Later): Promise<Response> {
  const entered = await enter(request, env)
  if (entered instanceof Response) return entered
  const { db, me, code, now: head } = entered
  const body = await readBody(request, code)
  if (body instanceof Response) return body
  const { id, state } = body
  const text = typeof body.text === 'string' ? lines(body.text) : '' // 길이는 readBody가 본다.
  if (typeof id !== 'string' || !(state === 'doing' || (state === 'done' && text))) return json({ error: 'invalid_report' }, 400)
  const { mode, mine, reported } = await assigned(db, me, head.duty, head.acting)
  const command = mine.find((c) => c.id === id)
  if (!command) return json({ error: 'not_assigned' }, 404)
  // 정하지 않은 지시는 먼저 시작한 AI 하나만 맡는다. 비상 모드에서 앞의 AI가 끝내지 못한 것은 막지 않고, 이미 시작한 AI의 보고는 늦어도 받는다.
  // 같은 AI가 두 번 시작하는 것도 막아, 겹친 예약 작업이 같은 일을 두 번 하지 않는다.
  const others = command.ai?.length || (state === 'done' && reported(id)) ? [] : AIS.map((a) => a.id).filter((ai) => ai !== me && !(isUrgent(mode) && reported(id, ai)?.state === 'doing'))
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
  const now = Date.now()
  if (state === 'done') {
    later?.(review(env, db, id))
    later?.(mirrorReport(env, db, id, { ai: me, state: 'done', text }, now, later))
  } else {
    later?.(mirrorReport(env, db, id, { ai: me, state: 'doing' }, now, later))
  }
  return json({ ok: true })
}

/**
 * 대표가 총괄을 한 AI로 고정하거나 자동 교대로 되돌린다. AI의 연결 코드로는 부를 수 없다.
 * - `{ ai: "muse" }` 또는 `{ ai: "muse", auto: false }` → 그 AI로 수동 고정(auto:false)
 * - `{ ai: null }` 또는 `{ ai: "pickle", auto: true }` → 고정을 풀어 자동 교대(auto:true) (v2.26.5: auto:true를 명시해도 안전하게 처리, 기존 {ai:null} 호환 유지)
 */
async function pin(request: Request, env: LiveEnv): Promise<Response> {
  const now = Date.now()
  const accepted = await accept(request, env, now)
  if (accepted instanceof Response) return accepted
  const { HQ_DB: db } = env
  if (!db) return json({ error: 'db_missing' }, 501)
  const { ai, auto } = accepted.body
  if (auto !== undefined && typeof auto !== 'boolean') return json({ error: 'invalid_auto' }, 400)
  // auto:true는 고정 해제(자동 교대 ON)다. ai가 함께 와도 고정하지 않는다. 잘못된 ai 이름은 auto:true와 함께 와도 거절한다.
  if (ai !== null && ai !== undefined && !isLead(ai)) return json({ error: 'invalid_agent' }, 400)
  // auto:false는 반드시 고정할 ai가 있어야 한다. auto를 빼고 보내면 예전처럼 ai:null은 해제, ai는 고정이다.
  if (auto === false && !isLead(ai)) return json({ error: 'invalid_agent' }, 400)
  const releasing = auto === true || (auto === undefined && ai === null)
  if (!releasing && !isLead(ai)) return json({ error: 'invalid_agent' }, 400)
  // v2.26.0: 점검·스모크 전환은 source:'test'로 표시해 화면의 ‘테스트 이력 보기’ 뒤에만 보인다(기본 숨김).
  if (accepted.body.source !== undefined && accepted.body.source !== 'test' && accepted.body.source !== 'real') return json({ error: 'invalid_source' }, 400)
  const source = accepted.body.source === 'test' || request.headers.get('X-HQ-Test') === '1' ? 'test' : 'real'
  await run(db, releasing ? ['DELETE FROM acting_override'] : ["INSERT OR REPLACE INTO acting_override (id, ai, at) VALUES ('now', ?1, ?2)", ai as string, new Date(now).toISOString()])
  // CEO의 고정·해제는 쿨다운을 건너뛰고 즉시 반영한다(force).
  const { acting, auto: isAuto, transitions }: LiveActing = await settle(db, now, { force: true, source })
  return json({ ok: true, acting, auto: isAuto, transitions })
}

/** 대표가 AI의 연결 코드를 만들거나 끊는다. 코드는 이 응답에만 있고 DB에는 해시만 남는다. 어사이드·GPT 닷츠의 키는 /mcp 전용이다(이 통로 /api/agent는 서열 3종만 쓴다). */
async function key(request: Request, env: LiveEnv): Promise<Response> {
  const accepted = await accept(request, env, Date.now())
  if (accepted instanceof Response) return accepted
  const { HQ_DB: db } = env
  if (!db) return json({ error: 'db_missing' }, 501)
  const { ai, on } = accepted.body
  if (!isAssistant(ai) || typeof on !== 'boolean') return json({ error: 'invalid_agent' }, 400)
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
  ['/api/agent/heartbeat', 'POST', heartbeat],
  ['/api/agent/note', 'POST', note],
  ['/api/agent/acting', 'POST', pin],
  ['/api/agent/key', 'POST', key],
  ['/api/agent/auto-triage', 'POST', autoTriage], // 여기만 연결 코드가 아니라 CEO 토큰을 받는다.
])
