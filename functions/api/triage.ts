// 서버 자동 대행. 피클(Claude Code)의 신호가 끊겼거나 대표가 직접 눌렀을 때만 대기 지시를 훑어, 위험한 것은 막고 조회·정리·초안·요약에는 무료 AI의 초안 메모만 남긴다. 지시를 실행하지 않는다.
import { signalLeft } from '../../src/acting'
import { cleanText, isRecord } from '../../src/logic'
import { MAX_TRIAGE, TRIAGE_GUIDE, answerable, blockedNote, danger, draftNote, type Drafter, type Triaged } from '../../src/triage'
import { AI_TIMEOUT, COMMANDS, MAX_COMMANDS, MAX_TEXT, accept, afterStatus, answer, askFree, json, read, type Later } from './hq'
import type { DB, LiveEnv } from './live'

const ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/interactions'
/** 무료 티어가 있는 모델. 이름이 없어지면 폴백만 실패하고 지시는 대기로 남는다. https://ai.google.dev/gemini-api/docs/pricing 에서 확인한다. */
const GEMINI = 'gemini-3.5-flash-lite'

interface Waiting extends Record<string, unknown> {
  id: string
}
/** 2.8까지 저장한 지시에는 status가 없다. */
const isWaiting = (c: unknown): c is Waiting => isRecord(c) && c.action === 'instruct' && typeof c.id === 'string' && (c.status === undefined || c.status === 'queued')
const textOf = (c: Waiting) => cleanText(c.text, MAX_TEXT)
const listOf = (log: unknown): unknown[] => (Array.isArray(log) ? log : [])

/** live.ts의 run은 표를 만들고 settle은 총괄을 다시 정하므로 쓰지 않는다. 읽지 못하면 신호가 없는 것으로 본다. */
async function pickleSeen(db?: DB) {
  if (!db) return null
  try {
    const [{ results }] = await db.batch([db.prepare('SELECT seen FROM agents WHERE id = ?1').bind('pickle')])
    return cleanText(results[0]?.seen, 40)
  } catch {
    return null
  }
}

async function gemini(key: string, input: string) {
  const response = await fetch(ENDPOINT, {
    method: 'POST',
    signal: AbortSignal.timeout(AI_TIMEOUT),
    headers: { 'x-goog-api-key': key, 'Api-Revision': '2026-05-20', 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: GEMINI, system_instruction: TRIAGE_GUIDE, input, store: false, generation_config: { max_output_tokens: 300, thinking_level: 'minimal' } }),
  })
  const data: unknown = response.ok ? await response.json() : null
  const last = isRecord(data) && data.status === 'completed' && Array.isArray(data.steps) ? data.steps.findLast((s) => isRecord(s) && s.type === 'model_output') : null
  const content: unknown[] = isRecord(last) && Array.isArray(last.content) ? last.content : []
  return answer({ response: content.map((c) => (isRecord(c) && typeof c.text === 'string' ? c.text : '')).join('') })
}

/** Workers AI에 먼저 묻고, 없거나 실패하면 Gemini에 한 번만 더 묻는다. 둘 다 안 되면 null. */
async function draftOf(env: LiveEnv, text: string): Promise<{ by: Drafter; text: string } | null> {
  const input = `지시문: ${text}`
  const first = env.AI && (await askFree(env.AI, [{ role: 'system', content: TRIAGE_GUIDE }, { role: 'user', content: input }]))
  if (first) return { by: 'workers-ai', text: first.text }
  const second = env.GEMINI_API_KEY && (await gemini(env.GEMINI_API_KEY, input).catch(() => ''))
  return second ? { by: 'gemini', text: second } : null
}

type Decision = Triaged & { note: string }
async function decide(env: LiveEnv, c: Waiting): Promise<Decision | null> {
  const { id } = c
  const text = textOf(c)
  const reason = danger(text)
  if (reason) return { id, action: 'blocked', by: null, reason, note: blockedNote(reason) }
  const made = await draftOf(env, text)
  if (!made) return null
  if (/^\W*거절/u.test(made.text)) return { id, action: 'blocked', by: made.by, reason: 'AI가 거절', note: blockedNote('AI가 거절') } // 낱말로 못 거른 위험한 지시도 막는다.
  return { id, action: 'drafted', by: made.by, ...draftNote(made.by, made.text) }
}

export async function autoTriage(request: Request, env: LiveEnv, later?: Later): Promise<Response> {
  const now = Date.now()
  const accepted = await accept(request, env, now)
  if (accepted instanceof Response) return accepted
  const { kv, body } = accepted
  const forced = body.force === true
  const [log, seen] = await Promise.all([read(kv, COMMANDS), pickleSeen(env.HQ_DB)])
  const waiting = listOf(log).filter(isWaiting)
  const alive = (signalLeft(seen, now) ?? -1) >= 0
  const base = { configured: true, ok: true, pickle: alive ? 'alive' : 'stale' }
  const pending = waiting.length
  if (!pending || (alive && !forced)) return json({ ...base, skipped: pending > 0, pending, triaged: [], counts: { blocked: 0, drafted: 0, failed: 0 } })

  // 기록은 오래된 것이 앞에 있다. 코드 수정처럼 글로 끝나지 않는 지시는 세지 않고 대기로 남겨 피클이 가져가게 한다.
  // 메모가 있는 지시에는 초안을 다시 쓰지 않는다. 초안을 남긴 지시도 대기로 두므로, 거르지 않으면 부를 때마다 AI를 또 쓴다.
  const targets = waiting.filter((c) => danger(textOf(c)) || (!c.note && answerable(textOf(c)))).slice(0, MAX_TRIAGE)
  const decided = await Promise.all(targets.map((c) => decide(env, c)))
  // AI를 기다리는 동안 들어온 지시와 바뀐 상태를 덮어쓰지 않게 쓰기 직전에 다시 읽는다.
  // shortcut: 그래도 KV는 원자적이지 않아 거의 동시에 들어온 새 지시를 덮어쓸 수 있다. 자주 부르게 되면 D1으로 옮긴다.
  const latest = decided.some(Boolean) ? listOf(await read(kv, COMMANDS)) : []
  const applied = decided.filter((d) => d !== null).filter((d) => latest.some((c) => isWaiting(c) && c.id === d.id))
  if (applied.length) {
    const updatedAt = new Date().toISOString()
    const next = latest.map((c) => {
      const made = isWaiting(c) && applied.find((d) => d.id === c.id)
      return made ? { ...c, status: made.action === 'blocked' ? 'blocked' : 'queued', note: made.note, updatedAt } : c // 초안은 끝낸 일이 아니다.
    })
    await kv.put(COMMANDS, JSON.stringify(next.slice(-MAX_COMMANDS)))
    // 막은 지시는 AI 업무 게시판과 BY 알림도 함께 맞춘다. 초안만 남긴 지시는 여전히 대기라 알리지 않는다.
    for (const entry of next) if (isRecord(entry) && applied.some((d) => d.action === 'blocked' && d.id === entry.id)) await afterStatus(env, kv, entry, Date.now(), later).catch(() => {})
  }
  const count = (action: Triaged['action']) => applied.filter((d) => d.action === action).length
  return json({
    ...base,
    forced,
    pending,
    triaged: applied.map(({ note: _, ...rest }) => rest),
    counts: { blocked: count('blocked'), drafted: count('drafted'), failed: decided.filter((d) => !d).length },
  })
}
