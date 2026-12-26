// 지시·승인·검수·일정을 D1에 두고, 받은 GitHub 소식과 앱 접속 상태를 함께 준다. 읽을 때도 CEO_TOKEN이 있어야 한다.
import { actingOf, reasonOf, type Duty, type Heartbeat, type Transition } from '../../src/acting'
import { headOf, type AiId } from '../../src/agents'
import type { ModeId } from '../../src/data'
import { unitFreshness } from '../../src/freshness'
import { WATCHED, isChanges, type Change, type LiveActing, type LiveCheck } from '../../src/live'
import { accept, json, serveLater, synced, type Env, type Later } from './hq'
import { collect, type Run } from './research'

interface Statement {
  bind(...values: (string | number)[]): Statement
}
export interface DB {
  prepare(sql: string): Statement
  batch(list: Statement[]): Promise<{ results: Record<string, unknown>[] }[]>
}
/** HQ_DB는 wrangler.toml에, 나머지는 Pages secret에만 둔다. */
export interface LiveEnv extends Env {
  HQ_DB?: DB
  GITHUB_WEBHOOK_SECRET?: string
  GEMINI_API_KEY?: string
}

/** 앱 접속을 다시 확인하는 간격. Pages에는 예약 실행이 없어, 화면이 연결된 동안에만 확인한다. */
const CHECK_EVERY = 10 * 60_000
/** 화면이 기다리는 시간(src/live.ts)보다 짧아야 한다. */
const CHECK_TIMEOUT = 4000
const MAX_EVENTS = 10
const MAX_TRANSITIONS = 10

const SCHEMA = [
  'CREATE TABLE IF NOT EXISTS items (key TEXT PRIMARY KEY, value TEXT, rev INTEGER NOT NULL) WITHOUT ROWID',
  'CREATE INDEX IF NOT EXISTS items_rev ON items (rev)',
  'CREATE TABLE IF NOT EXISTS events (id TEXT PRIMARY KEY, at TEXT NOT NULL, repo TEXT NOT NULL, kind TEXT NOT NULL, title TEXT NOT NULL, state TEXT NOT NULL, url TEXT NOT NULL) WITHOUT ROWID',
  'CREATE INDEX IF NOT EXISTS events_at ON events (at)',
  'CREATE TABLE IF NOT EXISTS agents (id TEXT PRIMARY KEY, hash TEXT NOT NULL, seen TEXT) WITHOUT ROWID',
  'CREATE TABLE IF NOT EXISTS checks (id TEXT PRIMARY KEY, status INTEGER NOT NULL, at TEXT NOT NULL) WITHOUT ROWID',
  'CREATE TABLE IF NOT EXISTS runs (id TEXT PRIMARY KEY, run TEXT, at TEXT NOT NULL) WITHOUT ROWID', // Gemini가 아직 조사하는 지시
  'CREATE TABLE IF NOT EXISTS acting_transitions (id INTEGER PRIMARY KEY, prev TEXT NOT NULL, next TEXT NOT NULL, at TEXT NOT NULL, reason TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS acting_override (id TEXT PRIMARY KEY, ai TEXT NOT NULL, at TEXT NOT NULL) WITHOUT ROWID', // CEO가 고정한 총괄. 없으면 자동 복귀
]
/** 표가 없으면 만들고, 모두 한 트랜잭션으로 돌린다. */
export const run = async (db: DB, ...list: [sql: string, ...values: (string | number)[]][]) =>
  (await db.batch([...SCHEMA.map((sql) => db.prepare(sql)), ...list.map(([sql, ...values]) => db.prepare(sql).bind(...values))])).slice(SCHEMA.length).map((r) => r.results)

/** 화면이 마지막으로 본 뒤에 다른 기기가 바꾼 항목은 덮어쓰지 않는다. 화면이 답을 보고 대표에게 묻는다. */
const SAVE = `INSERT INTO items (key, value, rev)
  SELECT value ->> 0, value ->> 1, (SELECT COALESCE(MAX(rev), 0) + 1 FROM items) FROM json_each(?1) WHERE true
  ON CONFLICT (key) DO UPDATE SET value = excluded.value, rev = excluded.rev WHERE items.rev <= ?2`

/** 지금 총괄을 다시 정하고, 바뀌었으면 까닭과 함께 한 번만 남긴다. 화면이 받는 번호(rev)는 올리지 않는다. */
export async function settle(db: DB, now: number): Promise<LiveActing & { duty: Duty }> {
  const [agents, [pinned], [mode], [last]] = await run(
    db,
    ['SELECT id, seen FROM agents'],
    ["SELECT ai FROM acting_override WHERE id = 'now'"],
    ["SELECT value ->> '$.id' AS id FROM items WHERE key = 'mode:now'"],
    ['SELECT next FROM acting_transitions ORDER BY id DESC LIMIT 1'],
  )
  const duty: Duty = { agents: agents as unknown as Heartbeat[], manual: (pinned?.ai as AiId) ?? null, mode: (mode?.id as ModeId) ?? undefined, now }
  const from = (last?.next as AiId) ?? headOf(duty.mode)
  const acting = actingOf(duty)
  const [, , transitions] = await run(
    db,
    // 동시에 온 요청이 같은 전환을 두 번 남기지 않는다.
    [`INSERT INTO acting_transitions (prev, next, at, reason) SELECT ?1, ?2, ?3, ?4
      WHERE ?1 <> ?2 AND COALESCE((SELECT next FROM acting_transitions ORDER BY id DESC LIMIT 1), ?1) = ?1`, from, acting, new Date(now).toISOString(), reasonOf(from, acting, duty)],
    ['DELETE FROM acting_transitions WHERE id <= (SELECT MAX(id) FROM acting_transitions) - ?1', MAX_TRANSITIONS],
    ['SELECT prev AS "from", next AS "to", at, reason FROM acting_transitions ORDER BY id DESC LIMIT ?1', MAX_TRANSITIONS],
  )
  return { acting, auto: !duty.manual, transitions: transitions as unknown as Transition[], duty }
}

/** pages.dev는 이름(User-Agent) 없는 요청을 막을 수 있다. */
const probe = async ({ id, live }: { id: string; live: string }): Promise<LiveCheck> => ({
  id,
  status: await fetch(live, { method: 'HEAD', redirect: 'manual', headers: { 'User-Agent': 'uptime-check/1.0' }, signal: AbortSignal.timeout(CHECK_TIMEOUT) }).then((r) => r.status, () => 0),
  at: new Date().toISOString(),
})

async function live(request: Request, env: LiveEnv, later?: Later): Promise<Response> {
  const now = Date.now()
  const accepted = await accept(request, env, now)
  if (accepted instanceof Response) return accepted
  const { HQ_DB: db } = env
  if (!db) return json({ error: 'db_missing' }, 501)
  const { since, changes } = accepted.body
  if (typeof since !== 'number' || !Number.isInteger(since) || since < 0 || !isChanges(changes)) return json({ error: 'invalid_changes' }, 400)

  const [, items, [{ rev }], events, agents, saved, runs] = await run(
    db,
    [SAVE, JSON.stringify(changes), since],
    ['SELECT key, value FROM items WHERE rev > ?1', since],
    ['SELECT COALESCE(MAX(rev), 0) AS rev FROM items'],
    ['SELECT id, at, repo, kind, title, state, url FROM events ORDER BY at DESC LIMIT ?1', MAX_EVENTS],
    ['SELECT id, seen FROM agents'],
    ['SELECT id, status, at FROM checks'],
    ['SELECT id, run, at FROM runs'],
  )
  if (runs.length) later?.(collect(env, db, runs as unknown as Run[], now)) // 결과는 다음 차례에 화면으로 간다.
  let checks = saved as unknown as LiveCheck[]
  const due = WATCHED.filter((a) => !checks.some((c) => c.id === a.id && now - Date.parse(c.at) < CHECK_EVERY))
  if (due.length) {
    const fresh = await Promise.all(due.map(probe))
    await run(db, ['INSERT OR REPLACE INTO checks (id, status, at) SELECT value ->> \'$.id\', value ->> \'$.status\', value ->> \'$.at\' FROM json_each(?1)', JSON.stringify(fresh)])
    checks = [...checks.filter((c) => !fresh.some((f) => f.id === c.id)), ...fresh]
  }
  const [{ acting, auto, transitions }, updatedAt] = await Promise.all([
    settle(db, now), // 신호가 끊긴 것은 AI가 아니라 화면이 읽을 때 알게 된다.
    synced(accepted.kv).then(([, at]) => at, () => null), // KV가 잠시 안 돼도 D1에서 읽은 것은 준다.
  ])
  return json({ rev, at: new Date().toISOString(), items: items.map(({ key, value }) => [key, value] as Change), events, agents, checks, acting, auto, transitions, updatedAt, freshness: unitFreshness(now, updatedAt) })
}

export const onRequest = serveLater([['/api/live', 'POST', live]])
