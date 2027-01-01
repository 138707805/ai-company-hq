// 되풀이할 일(부서가 매일 스스로 시작하는 일). 목록과 스위치는 D1에만 두고 공개 코드에는 적지 않는다.
// GET·POST /api/duties는 화면이 부르고, wake()는 화면 없이 도는 worker/index.ts가 한 시간마다 부른다.
import type { TaskAi } from '../../src/agents'
import { classifyAutonomy } from '../../src/autonomy'
import type { DB } from '../../src/boardSync'
import { isUnitId, type UnitId } from '../../src/data'
import { DUTY_MAX, type Duty, type WakeLog } from '../../src/duties'
import { stable } from '../../src/live'
import { cleanText, isRecord, kstDate } from '../../src/logic'
import { withSenderPrefix } from '../../src/sender'
import { runFailover } from './failover'
import { COMMANDS, MAX_COMMANDS, accept, authorize, json, read, refreshRepos, serve, type Env, type KV } from './hq'

/** 만든 지시를 맡을 AI. 웹을 깊이 찾는 일은 앱이 못 하므로 MCP hq_list_commands로 지시를 받아 가는 클로드 듀엣에게 맡긴다. */
const WORKER_AI: TaskAi = 'claude'
const CLOSED = ['done', 'cancelled', 'rejected']

const TABLE = 'CREATE TABLE IF NOT EXISTS wake (id TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID'
const PUT = 'INSERT INTO wake (id, value) VALUES (?1, ?2) ON CONFLICT (id) DO UPDATE SET value = excluded.value'
interface Saved {
  on: boolean
  duties: Duty[]
  last: WakeLog | null
}
export async function load(db: DB): Promise<Saved> {
  const [, { results }] = await db.batch([db.prepare(TABLE), db.prepare('SELECT id, value FROM wake')])
  const of = Object.fromEntries(results.map((r) => [String(r.id), JSON.parse(String(r.value))]))
  return { on: of.on ?? true, duties: of.duties ?? [], last: of.last ?? null }
}
const save = (db: DB, id: keyof Saved, value: Saved[keyof Saved]) => db.batch([db.prepare(PUT).bind(id, JSON.stringify(value))])

export const commandsOf = async (kv: KV): Promise<unknown[]> => {
  const log = await read(kv, COMMANDS)
  return Array.isArray(log) ? log : []
}

/** 게시판 항목을 먼저 넣은 쪽만 지시를 만든다. KV에는 원자적 추가가 없어, 두 번 깨어나도 D1이 하나만 받는다. */
export async function claim(db: DB, command: { id: string } & Record<string, unknown>): Promise<boolean> {
  const [{ results }] = await db.batch([
    db.prepare('INSERT INTO items (key, value, rev) SELECT ?1, ?2, (SELECT COALESCE(MAX(rev), 0) + 1 FROM items) WHERE true ON CONFLICT (key) DO NOTHING RETURNING key').bind(`command:${command.id}`, stable({ ...command, done: false })),
  ])
  return results.length > 0
}
/** 명령 기록(KV) 끝에 붙인다. 실패하면 게시판 항목을 되돌려 다음 시각에 다시 만들 수 있게 한다. */
export async function append(kv: KV, db: DB, made: Record<string, unknown>[]): Promise<void> {
  try {
    // shortcut: hq.ts의 command()처럼 원자적이지 않아 같은 순간에 온 지시를 덮어쓸 수 있다. 자주 겹치면 지시를 D1으로 옮긴다.
    await kv.put(COMMANDS, JSON.stringify([...(await commandsOf(kv)), ...made].slice(-MAX_COMMANDS)))
  } catch (error) {
    await db.batch(made.map((c) => db.prepare('DELETE FROM items WHERE key = ?1').bind(`command:${c.id}`)))
    throw error
  }
}

/** 시각이 된 일을 지시로 만든다. 같은 일은 하루 한 번, 앞 지시가 끝난 뒤에만 만든다. */
async function start(kv: KV, db: DB, duties: Duty[], now: number): Promise<number> {
  const today = kstDate(now)
  const hour = new Date(now + 9 * 3_600_000).getUTCHours()
  const mine = (await commandsOf(kv)).filter((c): c is Record<string, unknown> => isRecord(c) && typeof c.duty === 'string')
  let left = DUTY_MAX - mine.filter((c) => String(c.id).endsWith(today)).length
  const made: Record<string, unknown>[] = []
  for (const duty of duties) {
    if (left <= 0) break
    if (hour < duty.hour || mine.some((c) => c.duty === duty.id && !CLOSED.includes(String(c.status)))) continue
    if (classifyAutonomy(duty.text).tier === 'red') continue // 등록한 뒤에 규칙이 엄해져도 빨강은 시작하지 않는다.
    const id = `duty:${duty.id}:${today}`
    const at = new Date(now).toISOString()
    const base = { id, at, text: duty.text, division: duty.division, ai: [WORKER_AI] }
    if (!(await claim(db, base))) continue
    made.push({ ...base, action: 'instruct', status: 'queued', duty: duty.id, division: duty.division ?? '', note: withSenderPrefix('정한 시각이 되어 스스로 시작했습니다. 클로드 듀엣의 보고를 기다립니다.', duty.division), updatedAt: at })
    left--
  }
  if (made.length) await append(kv, db, made)
  return made.length
}

/**
 * 한 번 깨어나서 하는 일: 시각이 된 일을 지시로 만들고, 24시간 무인 폴백 엔진을 돌린다(대기 지시 자율 판단 포함).
 * 피클이 20분 넘게 끊겼거나 지금 총괄이 피클이 아니면 0원 AI로 쪽지 요약·대기 지시 초안·마감 경보를 처리한다. 밖으로 보내거나 지우지 않는다.
 */
export async function wake(env: Env, now: number): Promise<WakeLog | null> {
  const { HQ_KV: kv, HQ_DB: db } = env
  if (!kv || !db) throw new Error('not_configured')
  const { on, duties } = await load(db)
  if (!on) return null
  const started = await start(kv, db, duties, now)
  await refreshRepos(env, kv, now).catch(() => undefined) // 못 받아도 앞의 스냅샷으로 이어 간다.
  const outcome = await runFailover(env, now)
  const log = { at: new Date(now).toISOString(), started, judged: outcome.judged }
  await save(db, 'last', log)
  return log
}

async function view(kv: KV, db: DB): Promise<Response> {
  const [saved, list] = await Promise.all([load(db), commandsOf(kv)])
  const status = (id: string) => list.findLast((c): c is Record<string, unknown> => isRecord(c) && c.duty === id)?.status
  return json({ configured: true, ...saved, duties: saved.duties.map((d) => ({ ...d, status: status(d.id) ?? null })) })
}

async function get(request: Request, env: Env): Promise<Response> {
  const allowed = await authorize(request, env, Date.now())
  if (allowed instanceof Response) return allowed
  return env.HQ_DB ? view(allowed.kv, env.HQ_DB) : json({ error: 'db_missing' }, 501)
}

/** `{ on }`은 전체 스위치, `{ add: { text, hour, division } }`은 등록, `{ remove: id }`는 빼기. 이미 만든 지시는 그대로 둔다. */
async function post(request: Request, env: Env): Promise<Response> {
  const accepted = await accept(request, env, Date.now())
  if (accepted instanceof Response) return accepted
  const { HQ_DB: db } = env
  if (!db) return json({ error: 'db_missing' }, 501)
  const { on, add, remove } = accepted.body
  const { duties } = await load(db)
  if (typeof on === 'boolean') await save(db, 'on', on)
  else if (typeof remove === 'string') await save(db, 'duties', duties.filter((d) => d.id !== remove))
  else if (isRecord(add)) {
    const text = cleanText(add.text, 500)
    const { hour, division } = add
    if (!text) return json({ error: 'missing_field' }, 400)
    if (typeof hour !== 'number' || !Number.isInteger(hour) || hour < 0 || hour > 23) return json({ error: 'invalid_hour' }, 400)
    if (division !== null && !isUnitId(division)) return json({ error: 'invalid_division' }, 400)
    const { tier, reason } = classifyAutonomy(text)
    // 거절은 화면이 까닭을 보여 줄 수 있게 200으로 답한다(api()는 4xx의 까닭을 버린다).
    if (tier === 'red') return json({ configured: true, refused: `혼자 시작할 수 없는 일입니다: ${reason}` })
    if (duties.length >= DUTY_MAX) return json({ configured: true, refused: `되풀이할 일은 ${DUTY_MAX}개까지 둘 수 있습니다` })
    await save(db, 'duties', [...duties, { id: crypto.randomUUID().slice(0, 8), text, hour, division: division as UnitId | null }])
  } else return json({ error: 'missing_field' }, 400)
  return view(accepted.kv, db)
}

export const onRequest = serve([
  ['/api/duties', 'GET', get],
  ['/api/duties', 'POST', post],
])
