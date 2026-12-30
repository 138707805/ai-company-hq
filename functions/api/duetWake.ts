// 피클이 끊기면 클로드 듀엣의 예약을 바로 실행시킨다. 듀엣은 한 시간에 한 번만 스스로 확인하므로, 앱이 먼저 깨워야 30분 안에 인수인계가 시작된다.
// 주소와 토큰은 알람 Worker의 비밀값(DUET_WAKE_URL · DUET_WAKE_TOKEN)에만 둔다. 이 저장소는 공개이므로 예약 id도 코드·기록·로그에 적지 않는다.
import type { DB } from '../../src/boardSync'
import type { Env } from './hq'

/** 한 부재 구간에서 거절당했을 때까지 합쳐 부르는 횟수. */
export const DUET_WAKE_TRIES = 3
const FIRE_URL = /^https:\/\/api\.anthropic\.com\/v1\/claude_code\/routines\/[\w-]+\/fire$/

const TABLE = 'CREATE TABLE IF NOT EXISTS wake (id TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID'
// 이 주소에는 중복 방지 키가 없어, 부르기 전에 D1에서 자리를 먼저 잡는다. 새 부재이거나 앞 시도가 분명히 거절됐을 때만 잡힌다.
const CLAIM = `INSERT INTO wake (id, value) VALUES ('duet', json_object('absence', ?1, 'tries', 1, 'at', ?2, 'result', 'pending'))
ON CONFLICT (id) DO UPDATE SET value = json_object('absence', ?1, 'tries', CASE WHEN value ->> '$.absence' = ?1 THEN (value ->> '$.tries') + 1 ELSE 1 END, 'at', ?2, 'result', 'pending')
WHERE value ->> '$.absence' <> ?1 OR (value ->> '$.result' = 'failed' AND value ->> '$.tries' < ${DUET_WAKE_TRIES})
RETURNING id`
const RESULT = "UPDATE wake SET value = json_set(value, '$.result', ?1) WHERE id = 'duet'"

/** ok는 실행됨, null은 부를 필요가 없었음(열쇠 없음·이미 부름), error는 실패한 까닭이다. */
export type DuetWake = { ok: true } | { error: string } | null

/**
 * 듀엣의 예약을 한 번 실행시킨다. absence는 피클의 마지막 신호 시각이라 같은 부재면 늘 같다.
 * 거절(2xx 아님)은 다음 알람에 다시 부른다. 답을 못 받으면 이미 실행됐을 수 있어 다시 부르지 않고, 듀엣의 매시 확인에 맡긴다.
 */
export async function wakeDuet(env: Env, db: DB, absence: string, now: number): Promise<DuetWake> {
  const url = env.DUET_WAKE_URL?.trim()
  const token = env.DUET_WAKE_TOKEN?.trim()
  if (!url || !token) return null
  const [, { results }] = await db.batch([db.prepare(TABLE), db.prepare(CLAIM).bind(absence, new Date(now).toISOString())])
  if (!results.length) return null
  const save = (result: 'ok' | 'failed' | 'unknown') => db.batch([db.prepare(RESULT).bind(result)])
  // 주소를 잘못 넣었으면 토큰을 다른 곳으로 보내지 않는다.
  if (!FIRE_URL.test(url)) {
    await save('failed')
    return { error: 'duet_wake_bad_url' }
  }
  let status: number
  try {
    const res = await fetch(url, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'anthropic-version': '2023-06-01' }, signal: AbortSignal.timeout(10_000) })
    await res.body?.cancel()
    status = res.status
  } catch {
    await save('unknown')
    return { error: 'duet_wake_no_answer' }
  }
  const ok = status >= 200 && status < 300
  await save(ok ? 'ok' : 'failed')
  return ok ? { ok } : { error: `duet_wake_${status}` }
}
