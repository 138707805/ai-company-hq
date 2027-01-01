// 화면을 아무도 보지 않아도 5분마다 앱을 깨우는 작은 Worker. Pages에는 예약 실행이 없고,
// 무료 요금제의 Cron Trigger는 계정에 5개뿐이라 이미 다른 앱이 다 쓴다. 그래서 개수 제한이 없는 Durable Object 알람을 쓴다.
// 깨어날 때마다 되풀이할 일(duties.wake → 무인 폴백 엔진 failover.runFailover)과 업무 흐름(flows.wakeFlows)을 돌린다.
import { wake } from '../functions/api/duties'
import { runFailover } from '../functions/api/failover'
import { wakeFlows } from '../functions/api/flows'
import { sameSecret, type Env } from '../functions/api/hq'

/** 깨어나는 주기(5분). src/failover.ts의 FAILOVER_EVERY_MINUTES와 같다. */
export const WAKE_EVERY_MS = 5 * 60_000
/** 다음 5분 경계. 듀엣이 지시를 받아 가는 매시 23분보다 앞선다. */
export const nextWake = (now: number) => (Math.floor(now / WAKE_EVERY_MS) + 1) * WAKE_EVERY_MS

interface Alarms {
  storage: { getAlarm(): Promise<number | null>; setAlarm(at: number): Promise<void> }
}
interface WorkerEnv extends Env {
  WAKER: { idFromName(name: string): unknown; get(id: unknown): { fetch(request: Request): Promise<Response> } }
}
const json = (body: object, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } })

export class Waker {
  ctx: Alarms
  env: Env
  constructor(ctx: Alarms, env: Env) {
    this.ctx = ctx
    this.env = env
  }
  /**
   * 알람이 없을 때만 건다. 누가 여러 번 불러도 달라지는 것이 없다.
   * POST /run-now 는 대표(CEO) 토큰을 가진 쪽이 무인 폴백 엔진을 한 번 강제로 돌리는 시험용 문이다(결과를 JSON으로 돌려준다).
   */
  async fetch(request?: Request): Promise<Response> {
    const url = new URL(request ? request.url : 'https://waker.invalid/')
    if (url.pathname === '/run-now') {
      const token = /^Bearer (.+)$/.exec(request?.headers.get('Authorization') ?? '')?.[1] ?? ''
      if (!this.env.CEO_TOKEN || !token || !(await sameSecret(token, this.env.CEO_TOKEN))) return json({ ok: false, error: 'unauthorized' }, 401)
      const now = Date.now()
      await this.ctx.storage.setAlarm(nextWake(now)) // 다음 알람도 같은 주기로 다시 건다.
      try {
        const outcome = await runFailover(this.env, now, { force: true })
        return json({ ok: true, at: new Date(now).toISOString(), outcome })
      } catch {
        return json({ ok: false, error: 'run_failed' }, 500)
      }
    }
    if ((await this.ctx.storage.getAlarm()) === null) await this.ctx.storage.setAlarm(nextWake(Date.now()))
    return new Response(null, { status: 204 })
  }
  async alarm(): Promise<void> {
    await this.ctx.storage.setAlarm(nextWake(Date.now())) // 먼저 건다. 이번 일이 실패해도 다음 시각에 다시 깨어난다.
    await wake(this.env, Date.now()).catch((error) => console.error('wake failed', error instanceof Error ? error.message : 'unknown'))
    await wakeFlows(this.env, Date.now()).catch((error) => console.error('flows failed', error instanceof Error ? error.message : 'unknown'))
  }
}

export default {
  fetch: (request: Request, env: WorkerEnv) => env.WAKER.get(env.WAKER.idFromName('hq')).fetch(request),
}
