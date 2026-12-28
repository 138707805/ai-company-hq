// GET /api/autonomy/logs — v2.26.0 자율 판단 기록(읽기 전용). 기본은 실제 기록만, ?includeTest=1이면 테스트 기록도 섞는다.
import { INTENT_PRINCIPLES, autonomyPolicyView, recentAutonomyDecisions, summarizeAutonomy } from '../../../src/autonomy'
import { json, type Env } from '../hq'
import { autonomyAuth, readAutonomyLogs } from './engine'

export async function onRequest({ request, env }: { request: Request; env: Env }): Promise<Response> {
  const now = Date.now()
  const { origin, pathname } = new URL(request.url)
  const from = request.headers.get('Origin')
  if (from !== null && from !== origin) return json({ error: 'forbidden_origin' }, 403)
  if (pathname !== '/api/autonomy/logs') return json({ error: 'not_found' }, 404)
  if (request.method !== 'GET') return json({ error: 'method_not_allowed' }, 405, { Allow: 'GET' })
  const auth = await autonomyAuth(request, env, now)
  if (auth instanceof Response) return auth
  const includeTest = ['1', 'true'].includes(new URL(request.url).searchParams.get('includeTest') ?? '')
  const logs = await readAutonomyLogs(env.HQ_KV)
  return json({
    configured: true,
    ok: true,
    policy: autonomyPolicyView(),
    intentPrinciples: [...INTENT_PRINCIPLES],
    summary: summarizeAutonomy(logs),
    counts: { total: logs.length, test: logs.filter((l) => l.source === 'test').length },
    decisions: recentAutonomyDecisions(logs, { includeTest, limit: 50 }),
  })
}
