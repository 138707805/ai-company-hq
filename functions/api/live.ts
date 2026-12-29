// 지시·승인·검수·일정을 D1에 두고, 받은 GitHub 소식과 앱 접속 상태를 함께 준다. 읽을 때도 CEO_TOKEN이 있어야 한다.
import { actingOf, coalesceTransitions, nextTransition, transitionDetail, type Duty, type Heartbeat, type LastTransition, type Transition, type TransitionSource } from '../../src/acting'
import { headOf, type AssistantId, type Handoff, type LeadId } from '../../src/agents'
import type { DB } from '../../src/boardSync'
import type { ModeId } from '../../src/data'
import { unitFreshness } from '../../src/freshness'
import { WATCHED, isChanges, stable, type Change, type LiveActing, type LiveCheck } from '../../src/live'
import { accept, json, serveLater, sharedUpdatedAt, type Env, type Later } from './hq'
import { collect, type Run } from './research'
import { liveAutonomyOf } from './autonomy/engine'

export type { DB }
/** Pages secret에만 둔다. */
export interface LiveEnv extends Env {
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
  'CREATE TABLE IF NOT EXISTS acting_transitions (id INTEGER PRIMARY KEY, prev TEXT NOT NULL, next TEXT NOT NULL, at TEXT NOT NULL, reason TEXT NOT NULL, source TEXT, detail TEXT)',
  'CREATE TABLE IF NOT EXISTS acting_override (id TEXT PRIMARY KEY, ai TEXT NOT NULL, at TEXT NOT NULL) WITHOUT ROWID', // CEO가 고정한 총괄. 없으면 자동 복귀
]
/** v2.26.0에서 이미 있던 acting_transitions 표에 source·detail 칸을 더한다. DB마다 한 번만 시도한다. */
const migrated = new WeakSet<object>()
async function ensureTransitionColumns(db: DB): Promise<void> {
  if (migrated.has(db)) return
  migrated.add(db)
  try {
    await db.batch([db.prepare('ALTER TABLE acting_transitions ADD COLUMN source TEXT'), db.prepare('ALTER TABLE acting_transitions ADD COLUMN detail TEXT')])
  } catch {
    // 새 표에는 이미 칸이 있거나, 다른 인스턴스가 먼저 더했다.
  }
}

/** 표가 없으면 만들고, 모두 한 트랜잭션으로 돌린다. */
export const run = async (db: DB, ...list: [sql: string, ...values: (string | number)[]][]) =>
  (await db.batch([...SCHEMA.map((sql) => db.prepare(sql)), ...list.map(([sql, ...values]) => db.prepare(sql).bind(...values))])).slice(SCHEMA.length).map((r) => r.results)

/** 화면이 마지막으로 본 뒤에 다른 기기가 바꾼 항목은 덮어쓰지 않는다. 화면이 답을 보고 대표에게 묻는다. */
const SAVE = `INSERT INTO items (key, value, rev)
  SELECT value ->> 0, value ->> 1, (SELECT COALESCE(MAX(rev), 0) + 1 FROM items) FROM json_each(?1) WHERE true
  ON CONFLICT (key) DO UPDATE SET value = excluded.value, rev = excluded.rev WHERE items.rev <= ?2`

const TRANSITION_COLUMNS = `prev AS "from", next AS "to", at, reason, COALESCE(source, 'real') AS source, detail`

/** 인수인계 메모는 한 건만 남는다. 덮어쓴 앞 메모를 같은 트랜잭션에서 읽어 돌려준다(없으면 null). */
export async function saveHandoff(db: DB, ai: AssistantId, text: string): Promise<Handoff | null> {
  const [[old]] = await run(db, ["SELECT value FROM items WHERE key = 'handoff:now' AND value IS NOT NULL"], [
    "INSERT INTO items (key, value, rev) SELECT 'handoff:now', ?1, (SELECT COALESCE(MAX(rev), 0) + 1 FROM items) WHERE true ON CONFLICT (key) DO UPDATE SET value = excluded.value, rev = excluded.rev",
    stable({ ai, at: new Date().toISOString(), text }),
  ])
  return old ? (JSON.parse(String(old.value)) as Handoff) : null
}

/**
 * 지금 총괄을 다시 정하고, 바뀌었으면 까닭과 함께 한 번만 남긴다. 화면이 받는 번호(rev)는 올리지 않는다.
 * v2.26.0: 자동 복귀가 쿨다운(5분) 안에 되돌아가는 핑퐁은 참고, CEO의 수동 고정·해제(force)는 즉시 반영한다.
 * 테스트·점검 전환은 source='test'로 남겨 화면에서 기본으로 숨긴다.
 */
export async function settle(db: DB, now: number, opts: { force?: boolean; source?: TransitionSource } = {}): Promise<LiveActing & { duty: Duty }> {
  await ensureTransitionColumns(db)
  const [agents, [pinned], [mode], lastRows, [activeRow]] = await run(
    db,
    ['SELECT id, seen FROM agents'],
    ["SELECT ai FROM acting_override WHERE id = 'now'"],
    ["SELECT value ->> '$.id' AS id FROM items WHERE key = 'mode:now'"],
    [`SELECT prev AS "from", next AS "to", at, reason FROM acting_transitions ORDER BY id DESC LIMIT 1`],
    ["SELECT COUNT(*) AS n FROM items WHERE key LIKE 'command:%' AND value IS NOT NULL AND COALESCE(json_extract(value, '$.done'), 0) = 0"],
  )
  const duty: Duty = { agents: agents as unknown as Heartbeat[], manual: (pinned?.ai as LeadId) ?? null, mode: (mode?.id as ModeId) ?? undefined, now }
  const last = (lastRows?.[0] as unknown as LastTransition | undefined) ?? null
  const prev = last?.to ?? headOf(duty.mode)
  // v2.26.5: 아무도 신호가 없을 때 지금 맡은 AI(prev)의 다음 순위로 내려가게 prev를 넘긴다(1순위로 되돌아가던 핑퐁 수리).
  const candidate = actingOf({ ...duty, prev })
  const verdict = nextTransition({ prev, candidate, last, duty, now, force: opts.force })
  const acting = verdict.acting
  let transitions: Transition[]
  if (verdict.record && verdict.reason) {
    const active = Number(activeRow?.n) || 0
    const detail = transitionDetail(verdict.reason, prev, acting, active)
    const [, , rows] = await run(
      db,
      // 동시에 온 요청이 같은 전환을 두 번 남기지 않는다. 직전과 같은 from>to·reason이 60초 안에 겹쳐도 한 번만 남긴다.
      [`INSERT INTO acting_transitions (prev, next, at, reason, source, detail) SELECT ?, ?, ?, ?, ?, ?
        WHERE ? <> ? AND COALESCE((SELECT next FROM acting_transitions ORDER BY id DESC LIMIT 1), ?) = ?
          AND NOT EXISTS (SELECT 1 FROM acting_transitions WHERE prev = ? AND next = ? AND reason = ? AND at > ?)`,
        prev, acting, new Date(now).toISOString(), verdict.reason, opts.source ?? 'real', detail, prev, acting, prev, prev, prev, acting, verdict.reason, new Date(now - 60_000).toISOString()],
      ['DELETE FROM acting_transitions WHERE id <= (SELECT MAX(id) FROM acting_transitions) - ?', MAX_TRANSITIONS],
      [`SELECT ${TRANSITION_COLUMNS} FROM acting_transitions ORDER BY id DESC LIMIT ?`, MAX_TRANSITIONS],
    )
    transitions = coalesceTransitions(rows as unknown as Transition[])
  } else {
    const [rows] = await run(db, [`SELECT ${TRANSITION_COLUMNS} FROM acting_transitions ORDER BY id DESC LIMIT ?`, MAX_TRANSITIONS])
    transitions = coalesceTransitions(rows as unknown as Transition[])
  }
  return { acting, auto: !duty.manual, transitions, duty }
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
  const [{ acting, auto, transitions }, updatedAt, autonomy] = await Promise.all([
    settle(db, now), // 신호가 끊긴 것은 AI가 아니라 화면이 읽을 때 알게 된다.
    sharedUpdatedAt(accepted.kv, now).catch(() => null), // v2.26.5: 30초 폴링마다 KV를 새로 읽지 않고 60초 인스턴스 캐시를 쓴다. KV가 잠시 안 돼도 D1에서 읽은 것은 준다.
    liveAutonomyOf(accepted.kv, now).catch(() => null), // 3색 자율 판단 정책·최근 기록(실제만 기본 10건) — 판단 기록도 60초 캐시
  ])
  return json({ rev, at: new Date().toISOString(), items: items.map(({ key, value }) => [key, value] as Change), events, agents, checks, acting, auto, transitions, updatedAt, freshness: unitFreshness(now, updatedAt), autonomy })
}

export const onRequest = serveLater([['/api/live', 'POST', live]])
