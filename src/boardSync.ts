// 서버 명령 기록(KV)의 처리 상태를 AI 업무 게시판(D1 items의 relay·report)에 옮긴다. functions/api/hq.ts가 쓴다. DB 모양을 여기 두어 hq.ts와 live.ts가 서로를 import하지 않게 한다.
import { TASK_AIS, reportId, type Report } from './agents'
import { cleanArtifacts, type Artifact } from './artifact'
import type { Command } from './commands'
import { stable } from './live'
import { cleanNote, cleanText } from './logic'
import { withSenderPrefix } from './sender'

interface Statement {
  bind(...values: (string | number)[]): Statement
}
export interface DB {
  prepare(sql: string): Statement
  batch(list: Statement[]): Promise<{ results: Record<string, unknown>[] }[]>
}

/** 처리 상태마다의 릴레이 단계. 여기 없는 상태(취소·거절)는 게시판을 바꾸지 않는다. */
const STAGE: Record<string, number> = { queued: 1, running: 3, blocked: 4, done: 5 }
const REPORT: Record<string, Pick<Report, 'state' | 'text'>> = { running: { state: 'doing' }, blocked: { state: 'doing', text: '보류되었습니다' }, done: { state: 'done', text: '완료되었습니다' } }

/** 화면이 바뀐 줄로 알고 받아 가게, live.ts의 SAVE처럼 가장 큰 번호 다음을 매긴다. */
const UPSERT = `INSERT INTO items (key, value, rev) SELECT ?1, ?2, (SELECT COALESCE(MAX(rev), 0) + 1 FROM items) WHERE true
  ON CONFLICT (key) DO UPDATE SET value = excluded.value, rev = excluded.rev`
/** 이미 그 단계면 두어, 대표가 적은 예외 통과 사유를 지우지 않는다. */
const RELAY = `${UPSERT} WHERE items.value ->> '$.stage' IS NOT excluded.value ->> '$.stage'`
/** 새 메모가 없으면 이미 받은 보고를 덮지 않는다. */
const KEEP_DONE = `${UPSERT} WHERE items.value ->> '$.state' IS NOT 'done'`

/** KV 항목과 같은 지시. 이 서버 기록에 이어진 것을 먼저 찾고, 없으면 아직 어디에도 이어지지 않은 같은 글 가운데 가장 최근 것이다. */
function find(commands: Command[], { id, text }: Record<string, unknown>) {
  const same = cleanText(text, 2000)
  return (
    commands.find((c) => c.remoteId === id) ??
    commands.find((c) => c.id === id) ??
    commands.filter((c) => !c.remoteId && same && cleanText(c.text, 2000) === same).sort((a, b) => Date.parse(b.at) - Date.parse(a.at))[0]
  )
}

/** entry는 상태를 바꾼 KV 항목이다. 게시판에 없는 지시면 아무것도 쓰지 않는다. */
export async function syncBoard(db: DB, entry: Record<string, unknown>, now: number): Promise<void> {
  const status = String(entry.status)
  if (!Object.hasOwn(STAGE, status)) return
  const [{ results }] = await db.batch([db.prepare("SELECT value FROM items WHERE key LIKE 'command:%' AND value IS NOT NULL")])
  const command = find(results.map(({ value }): Command => JSON.parse(String(value))), entry)
  if (!command) return
  const at = new Date(now).toISOString()
  const save = (sql: string, key: string, value: object) => db.prepare(sql).bind(key, stable(value))
  const list = [save(RELAY, `relay:${command.id}`, { stage: STAGE[status], at })]
  if (Object.hasOwn(REPORT, status)) {
    const ai = [entry.ai, command.ai].flat().find((id) => TASK_AIS.some((a) => a.id === id)) ?? 'pickle' // 맡길 AI는 게시판에만 있을 때가 많다.
    const division = typeof entry.division === 'string' ? entry.division : command.division
    const note = cleanNote(entry.note)
    const artifacts: Artifact[] = cleanArtifacts(entry.artifacts)
    const { state, text } = REPORT[status]
    const memo = withSenderPrefix(note || (status === 'running' ? '' : text || ''), division)
    list.push(
      save(status === 'running' || !note ? KEEP_DONE : UPSERT, `report:${reportId(command.id, ai as Report['ai'])}`, {
        command: command.id,
        ai,
        state,
        at,
        ...(status !== 'running' && memo && { text: memo }),
        ...(artifacts.length && { artifacts }),
      }),
    )
  }
  await db.batch(list)
}
