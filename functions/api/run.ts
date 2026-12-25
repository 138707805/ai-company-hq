// 업무 지시 한 건으로 Claude 예약 작업을 한 번 시작한다. 주소와 토큰은 Pages secret에만 둔다.
import { RUN_HOME, isRunLink, runnable } from '../../src/commands'
import { APPS, PROJECTS } from '../../src/data'
import { cleanText, isRecord, kstDate } from '../../src/logic'
import { accept, json, read, serve, type Env } from './hq'

const RUNS = 'hq:runs'
const MAX_RUNS = 200
const PER_DAY = 10
/** 화면이 기다리는 시간(src/kv.ts)보다 짧아야 한다. */
const TIMEOUT = 8000

async function run(request: Request, env: Env): Promise<Response> {
  const now = Date.now()
  const accepted = await accept(request, env, now)
  if (accepted instanceof Response) return accepted
  const { kv, body } = accepted
  const { CLAUDE_RUN_URL, CLAUDE_RUN_TOKEN } = env
  if (!CLAUDE_RUN_URL || !CLAUDE_RUN_TOKEN) return json({ error: 'run_not_configured' }, 501)
  const id = cleanText(body.id, 64)
  const text = cleanText(body.text, 2000)
  const projectId = cleanText(body.projectId, 200)
  if (!id || !text) return json({ error: 'missing_field' }, 400)
  if (!runnable({ projectId })) return json({ error: 'excluded_project' }, 400)

  const day = kstDate(now)
  const saved = async () => {
    const list = await read(kv, RUNS)
    return Array.isArray(list) ? list.filter(isRecord) : []
  }
  // shortcut: KV 값은 다른 지역에 늦게 퍼져, 두 기기에서 거의 동시에 누르면 둘 다 통과할 수 있다. 여러 사람이 쓰게 되면 D1으로 옮긴다.
  const runs = await saved()
  if (runs.some((r) => r.id === id)) return json({ error: 'already_run' }, 409)
  if (runs.filter((r) => r.day === day).length >= PER_DAY) return json({ error: 'daily_limit' }, 409)
  // 먼저 적고 부른다. 호출에 중복 방지 키가 없어, 답을 못 받은 지시를 다시 부르면 작업이 두 개 생긴다.
  await kv.put(RUNS, JSON.stringify([...runs, { id, day }].slice(-MAX_RUNS)))
  const written = Date.now()

  const project = PROJECTS.find((p) => p.id === projectId)?.name
  const repo = APPS.find((a) => a.projectId === projectId)?.repo
  let response: Response
  try {
    response = await fetch(CLAUDE_RUN_URL, {
      method: 'POST',
      signal: AbortSignal.timeout(TIMEOUT),
      headers: { Authorization: `Bearer ${CLAUDE_RUN_TOKEN}`, 'anthropic-version': '2023-06-01', 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: [`지시: ${text}`, project && `프로젝트: ${project}`, repo && `저장소: ${repo}`].filter(Boolean).join('\n') }),
    })
  } catch {
    return json({ error: 'run_unknown' }, 502)
  }
  if (response.status >= 400 && response.status < 500) {
    // 시작되지 않은 것이 분명하니 다시 누를 수 있게 지운다. KV는 같은 키에 1초에 한 번만 쓸 수 있다.
    await new Promise((resolve) => setTimeout(resolve, written + 1000 - Date.now()))
    await kv.put(RUNS, JSON.stringify((await saved()).filter((r) => r.id !== id)))
    return json({ error: 'run_refused', status: response.status }, 502)
  }
  if (!response.ok) return json({ error: 'run_unknown' }, 502)
  const data: unknown = await response.json().catch(() => null)
  const url = isRecord(data) ? data.claude_code_session_url : null
  return json({ configured: true, ok: true, url: isRunLink(url) ? url : RUN_HOME })
}

export const onRequest = serve([['/api/run', 'POST', run]])
