// POST /api/autonomy/triage — v2.26.0 무인 자율 판단.
// 권한대행 ON(auto=true)일 때만 실제 판단하고, 꺼져 있으면 { skipped:true, reason:'delegation_off' }로 멈춘다.
// dryRun:true는 아무것도 쓰지 않는 미리보기(test로 표시), source:'test'는 테스트 기록만 남기고 지시·보고·알림을 건드리지 않는다.
import type { AutonomySource } from '../../../src/autonomy'
import { cleanText, isRecord } from '../../../src/logic'
import { MAX_TEXT, json, read, COMMANDS, type Env, type KV } from '../hq'
import { autonomyAuth, commitDecisions, decisionView, delegationOf, judge, readAutonomyBody, type Judged } from './engine'

const MAX_BATCH = 5
const SOURCES = ['manual', 'auto', 'test'] as const

async function findCommand(env: Env, commandId: string): Promise<Record<string, unknown> | null> {
  const log = await read(env.HQ_KV!, COMMANDS)
  const entry = (Array.isArray(log) ? log : []).find((c) => typeof c === 'object' && c !== null && (c as Record<string, unknown>).action === 'instruct' && (c as Record<string, unknown>).id === commandId)
  return (entry as Record<string, unknown> | undefined) ?? null
}

/** 아직 자율 판단하지 않은 대기 지시를 오래된 순으로 최대 5건 판단해 남긴다. 예약 실행(../duties.ts)도 쓴다. 되풀이할 일로 만든 지시(duty)는 등록할 때 이미 걸렀으므로 뺀다. */
export async function triageWaiting(env: Env, kv: KV, actor: string, source: AutonomySource, now: number): Promise<{ commandId: string; judged: Judged }[]> {
  const raw = await read(kv, COMMANDS)
  const waiting = (Array.isArray(raw) ? raw : [])
    .filter((c): c is Record<string, unknown> => isRecord(c) && c.action === 'instruct' && c.id !== undefined && (c.status === undefined || c.status === 'queued') && !c.autonomy && !c.duty)
    .slice(0, MAX_BATCH)
  if (!waiting.length) return []
  const judgedList = await Promise.all(
    waiting.map(async (entry) => {
      const commandId = cleanText(entry.id, 200)
      return { commandId, judged: await judge(env, { text: cleanText(entry.text, MAX_TEXT), commandId, actor, source, dryRun: false }, now) }
    }),
  )
  await commitDecisions(env, kv, judgedList, now)
  return judgedList
}

export async function onRequest({ request, env }: { request: Request; env: Env }): Promise<Response> {
  const now = Date.now()
  const { origin, pathname } = new URL(request.url)
  const from = request.headers.get('Origin')
  if (from !== null && from !== origin) return json({ error: 'forbidden_origin' }, 403)
  if (pathname !== '/api/autonomy/triage') return json({ error: 'not_found' }, 404)
  if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405, { Allow: 'POST' })

  const auth = await autonomyAuth(request, env, now)
  if (auth instanceof Response) return auth
  const parsed = await readAutonomyBody(request, env)
  if (parsed instanceof Response) return parsed
  const { body } = parsed

  if (body.commandId !== undefined && typeof body.commandId !== 'string') return json({ error: 'invalid_command' }, 400)
  if (body.text !== undefined && typeof body.text !== 'string') return json({ error: 'invalid_text' }, 400)
  if (body.dryRun !== undefined && typeof body.dryRun !== 'boolean') return json({ error: 'invalid_dry_run' }, 400)
  if (body.source !== undefined && !SOURCES.includes(body.source as (typeof SOURCES)[number])) return json({ error: 'invalid_source' }, 400)
  const commandId = typeof body.commandId === 'string' ? cleanText(body.commandId, 200) : ''
  const textIn = typeof body.text === 'string' ? cleanText(body.text, MAX_TEXT) : ''
  const dryRun = body.dryRun === true
  const source = (body.source as (typeof SOURCES)[number] | undefined) ?? 'manual'
  const kv = env.HQ_KV!

  if (commandId && !textIn && dryRun) {
    const found = await findCommand(env, commandId)
    if (!found) return json({ error: 'not_found' }, 404)
  }
  if (!commandId && !textIn && dryRun) return json({ error: 'missing_field' }, 400)

  const delegation = await delegationOf(env, now)

  // 권한대행 OFF(수동 고정 또는 스위치 OFF)면 실제 자동 판단을 하지 않는다. 테스트·미리보기만 예외다.
  if (!dryRun && source !== 'test' && !delegation.on) {
    return json({ configured: true, ok: true, skipped: true, reason: 'delegation_off', delegated: false, dryRun: false })
  }

  // ① 미리보기: 아무것도 쓰지 않는다(source test, 로그·지시·알림 없음).
  if (dryRun) {
    let text = textIn
    let id = commandId || undefined
    if (!text && commandId) {
      const found = await findCommand(env, commandId)
      if (!found) return json({ error: 'not_found' }, 404)
      text = cleanText(found.text, MAX_TEXT)
      id = commandId
    }
    if (!text) return json({ error: 'missing_field' }, 400)
    const judged = await judge(env, { text, commandId: id, actor: auth.actor, source: 'test', dryRun: true }, now)
    return json({ configured: true, ok: true, skipped: false, dryRun: true, delegated: delegation.on, ...decisionView(judged), source: 'test' })
  }

  // ② 문장 하나만 온 경우(명령 없는 분류·테스트): 기록만 남기고 지시·보고·알림은 실제 판단일 때만 알린다.
  if (!commandId && textIn) {
    const judged = await judge(env, { text: textIn, actor: auth.actor, source, dryRun: false }, now)
    await commitDecisions(env, kv, [{ judged }], now)
    return json({ configured: true, ok: true, skipped: false, dryRun: false, delegated: delegation.on, applied: false, ...decisionView(judged), log: judged.log })
  }

  // ③ 지시 하나(commandId): 규칙 분류 → (초록·노랑만) 초안 → 지시 메모·보고·알림·기록.
  if (commandId) {
    const found = await findCommand(env, commandId)
    if (!found) return json({ error: 'not_found' }, 404)
    const text = cleanText(found.text, MAX_TEXT)
    if (!text) return json({ error: 'missing_field' }, 400)
    const judged = await judge(env, { text, commandId, actor: auth.actor, source, dryRun: false }, now)
    await commitDecisions(env, kv, [{ commandId, judged }], now)
    return json({ configured: true, ok: true, skipped: false, dryRun: false, delegated: delegation.on, applied: judged.real, ...decisionView(judged), log: judged.log })
  }

  // ④ 지정 없음: 아직 자율 판단하지 않은 대기 지시를 오래된 순으로 최대 5건.
  const judgedList = await triageWaiting(env, kv, auth.actor, source, now)
  if (!judgedList.length) return json({ configured: true, ok: true, skipped: false, dryRun: false, delegated: delegation.on, pending: 0, triaged: [], counts: { green: 0, yellow: 0, red: 0 } })
  const count = (tier: string) => judgedList.filter((j) => j.judged.log.tier === tier).length
  return json({
    configured: true,
    ok: true,
    skipped: false,
    dryRun: false,
    delegated: delegation.on,
    pending: judgedList.length,
    applied: judgedList.filter((j) => j.judged.real).length,
    triaged: judgedList.map((j) => decisionView(j.judged)),
    counts: { green: count('green'), yellow: count('yellow'), red: count('red') },
  })
}
