// 교대할 때 놓치기 쉬운 일을 공유 장부에서 골라낸다. 앱이 아는 것은 기록·쪽지·GitHub 최근 push뿐이라, 아무 흔적도 남기지 않은 일은 여기에도 나오지 않는다.
// 읽기만 한다. 상태를 바꾸거나 밖으로 알리지 않는다.
import { cleanText, isRecord, kstMinute } from './logic'
import type { RelayMessage } from './relayBridge'
import type { RepoBoard } from './repos'

const HOUR = 3_600_000
/** 진행·대기 기록이 이만큼 그대로면 멈춘 일로 본다. */
export const STALL_MS = 3 * HOUR
/** 마감이 이 안으로 들어오거나, 지난 지 이만큼이 안 됐으면 알린다. */
const DUE_MS = 72 * HOUR
const NOTE_WAIT_MS = 3 * HOUR
const PUSH_MS = 24 * HOUR
/** push 몇 시간 전 기록까지 같은 일로 볼지 */
const RECORD_BEFORE_PUSH_MS = 6 * HOUR
const REPOS_OLD_MS = 6 * HOUR
export const ATTENTION_MAX = 12

const DATE = String.raw`(?:(20\d\d)-(\d{1,2})-(\d{1,2})|(\d{1,2})\/(\d{1,2}))(?:[ T]+(\d{1,2})(?::(\d\d)|시))?`
const DUE = [new RegExp(String.raw`(?:마감|접수|제출)[^\d\n]{0,6}${DATE}`), new RegExp(String.raw`${DATE}[^\d\n]{0,4}(?:마감|까지)`)]
/** 완료로 적혔는데 글에는 제출이 남았다고 되어 있는 경우 */
const UNSUBMITTED = /미제출|제출[^.\n]{0,30}대기/

/** 자유롭게 적은 글에서 마감(KST)을 찾는다. 연도가 없으면 기록한 날 뒤로 처음 오는 그 날짜로 본다. */
export function dueOf(text: string, at: number): number | null {
  const m = DUE.map((re) => re.exec(text)).find(Boolean)
  if (!m) return null
  const [month, day] = [Number(m[2] ?? m[4]), Number(m[3] ?? m[5])]
  const [hour, minute] = m[6] === undefined ? [23, 59] : [Number(m[6]), Number(m[7] ?? 0)]
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 24 || minute > 59) return null
  const kst = (year: number) => Date.UTC(year, month - 1, day, hour - 9, minute)
  if (m[1]) return kst(Number(m[1]))
  const year = new Date(at + 9 * HOUR).getUTCFullYear()
  return kst(year) < at - 24 * HOUR ? kst(year + 1) : kst(year)
}

const hours = (ms: number) => (ms < 48 * HOUR ? `${Math.floor(ms / HOUR)}시간` : `${Math.floor(ms / (24 * HOUR))}일`)
/** 저장소 이름에서 기록과 맞춰 볼 말. ‘ironfront-fps’의 일은 ‘IRONFRONT v0.18.0’처럼 적힌다. */
const wordsOf = (repo: string) => [repo, ...repo.split(/[-_.]/).filter((w) => w.length >= 5)].map((w) => w.toLowerCase())

/** 먼저 볼 것부터 한 줄씩. 없으면 빈 배열이다. */
export function attentionOf({ commands, relay = [], repos, now }: { commands: unknown; relay?: readonly RelayMessage[]; repos?: (Pick<RepoBoard, 'repos'> & { fetchedAt: number }) | null; now: number }): string[] {
  const list = (Array.isArray(commands) ? commands : [])
    .filter((c): c is Record<string, unknown> => isRecord(c) && c.action === 'instruct')
    .map((c) => {
      const at = Date.parse(String(c.at)) || 0
      return { id: cleanText(c.id, 200), title: cleanText(c.text, 60), status: typeof c.status === 'string' ? c.status : 'queued', at, seen: Date.parse(String(c.updatedAt)) || at, body: `${String(c.text ?? '')}\n${String(c.note ?? '')}`, all: JSON.stringify([c.id, c.text, c.note, c.artifacts]).toLowerCase() }
    })
    .filter((c) => c.id && c.title)
  const open = list.filter((c) => c.status === 'queued' || c.status === 'running')
  const unsent = list.filter((c) => c.status === 'done' && UNSUBMITTED.test(c.body))

  const due = [...open, ...unsent, ...list.filter((c) => c.status === 'blocked')]
    .map((c) => ({ ...c, due: dueOf(c.body, c.at) }))
    .filter((c): c is typeof c & { due: number } => c.due !== null && Math.abs(c.due - now) <= DUE_MS)
    .sort((a, b) => a.due - b.due)
    .map((c) => (c.due >= now ? `마감 임박: ‘${c.title}’ ${kstMinute(c.due)} KST까지 (${hours(c.due - now)} 남음, ${c.id})` : `마감 지남: ‘${c.title}’ ${kstMinute(c.due)} KST. 제출했는지 확인 (${c.id})`))
  const pushed = (repos?.repos ?? [])
    .map((r) => ({ name: r.name, at: Date.parse(r.pushedAt ?? '') || 0 }))
    .filter((r) => now - r.at < PUSH_MS)
    .filter((r) => !list.some((c) => (open.includes(c) || c.seen >= r.at - RECORD_BEFORE_PUSH_MS) && wordsOf(r.name).some((w) => c.all.includes(w))))
    .map((r) => `기록 없는 작업: ${cleanText(r.name, 80)} 저장소가 ${kstMinute(r.at)} KST에 바뀌었는데 지시 기록이 없음`)
  const stalled = open.filter((c) => now - c.seen >= STALL_MS).map((c) => `${c.status === 'running' ? '멈춘 일' : '시작 안 한 일'}: ‘${c.title}’ ${hours(now - c.seen)}째 그대로 (${c.id})`)
  const wrong = unsent.map((c) => `완료로 적혔지만 제출이 남은 일: ‘${c.title}’ (${c.id})`)
  const waiting = relay
    .filter((m) => m.needsReply && m.status !== 'done' && now - Date.parse(m.createdAt) >= NOTE_WAIT_MS)
    .map((m) => `답 없는 쪽지: ${m.from} → ${m.to} ‘${cleanText(m.topic, 60)}’ ${hours(now - Date.parse(m.createdAt))}째 (${m.id})`)
  const old = repos && now - repos.fetchedAt >= REPOS_OLD_MS ? [`GitHub를 본 지 ${hours(now - repos.fetchedAt)} 지나, 그 뒤에 바뀐 저장소는 모름`] : []
  return [...due, ...pushed, ...stalled, ...wrong, ...waiting, ...old].slice(0, ATTENTION_MAX)
}
