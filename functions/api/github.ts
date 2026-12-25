// GitHub 웹훅을 받아 PR, 머지, 테스트, 배포만 D1에 남긴다. 서명이 맞지 않으면 버리고, 저장한 것은 /api/live에서만 읽는다.
import { cleanText, isRecord } from '../../src/logic'
import type { LiveEvent } from '../../src/live'
import { json, serve } from './hq'
import { run, type LiveEnv } from './live'

const MAX_BODY = 1024 * 1024
const KEEP = 200

const pick = (v: unknown, ...path: string[]) => path.reduce<unknown>((o, key) => (isRecord(o) ? o[key] : undefined), v)
const text = (v: unknown, ...path: string[]) => cleanText(pick(v, ...path), 200)

/** 화면에 남길 소식. 나머지 이벤트는 null이다. */
function eventOf(type: string | null, body: unknown): Pick<LiveEvent, 'kind' | 'title' | 'state' | 'url'> | null {
  const action = pick(body, 'action')
  if (type === 'pull_request') {
    const pr = { title: `#${pick(body, 'number')} ${text(body, 'pull_request', 'title')}`, url: text(body, 'pull_request', 'html_url') }
    if (action === 'opened' || action === 'reopened') return { ...pr, kind: 'pr', state: 'open' }
    if (action === 'closed') return pick(body, 'pull_request', 'merged') === true ? { ...pr, kind: 'merge', state: 'merged' } : { ...pr, kind: 'pr', state: 'closed' }
  }
  if (type === 'check_run' && action === 'completed') {
    const state = text(body, 'check_run', 'conclusion')
    const kind = text(body, 'check_run', 'app', 'slug').startsWith('cloudflare') ? 'deploy' : 'test' // Cloudflare는 배포 결과를 검사로 남긴다.
    return state === 'skipped' ? null : { kind, state, title: text(body, 'check_run', 'name'), url: text(body, 'check_run', 'html_url') }
  }
  const state = text(body, 'deployment_status', 'state')
  if (type === 'deployment_status' && ['success', 'failure', 'error'].includes(state)) return { kind: 'deploy', state, title: text(body, 'deployment', 'environment'), url: `${text(body, 'repository', 'html_url')}/deployments` }
  return null
}

/** `X-Hub-Signature-256`을 견준다. subtle.verify는 걸린 시간으로 답을 흘리지 않는다. */
async function signed(secret: string, header: string | null, raw: ArrayBuffer) {
  const hex = /^sha256=([\da-f]{64})$/.exec(header ?? '')?.[1]
  if (!hex) return false
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify'])
  return crypto.subtle.verify('HMAC', key, Uint8Array.from(hex.match(/../g)!, (byte) => parseInt(byte, 16)), raw)
}

async function github(request: Request, env: LiveEnv): Promise<Response> {
  const { HQ_DB: db, GITHUB_WEBHOOK_SECRET: secret } = env
  if (!db || !secret) return json({ error: 'not_configured' }, 501)
  if (Number(request.headers.get('Content-Length')) > MAX_BODY) return json({ error: 'body_too_large' }, 413)
  const raw = await request.arrayBuffer()
  if (raw.byteLength > MAX_BODY) return json({ error: 'body_too_large' }, 413)
  if (!(await signed(secret, request.headers.get('X-Hub-Signature-256'), raw))) return json({ error: 'unauthorized' }, 401)
  const source = new TextDecoder().decode(raw)
  let body: unknown
  try {
    // 웹훅의 Content type을 기본값(form)으로 두면 payload 칸에 담겨 온다.
    body = JSON.parse(source.startsWith('payload=') ? new URLSearchParams(source).get('payload')! : source)
  } catch {
    return json({ error: 'invalid_json' }, 400)
  }
  const event = eventOf(request.headers.get('X-GitHub-Event'), body)
  if (!event || !event.url.startsWith('https://github.com/')) return json({ ok: true, saved: false })
  await run(
    db,
    // GitHub이 같은 소식을 다시 보내면 번호가 같다.
    ['INSERT OR IGNORE INTO events (id, at, repo, kind, title, state, url) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)', cleanText(request.headers.get('X-GitHub-Delivery'), 64) || crypto.randomUUID(), new Date().toISOString(), text(body, 'repository', 'name'), event.kind, event.title, event.state, event.url],
    ['DELETE FROM events WHERE id NOT IN (SELECT id FROM events ORDER BY at DESC LIMIT ?1)', KEEP],
  )
  return json({ ok: true, saved: true })
}

export const onRequest = serve([['/api/github', 'POST', github]])
