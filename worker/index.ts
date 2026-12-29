// 화면을 아무도 보지 않아도 한 시간마다 앱을 깨우는 작은 Worker. Pages에는 예약 실행이 없고,
// 무료 요금제의 Cron Trigger는 계정에 5개뿐이라 이미 다른 앱이 다 쓴다. 그래서 개수 제한이 없는 Durable Object 알람을 쓴다.
import { wake } from '../functions/api/duties'
import type { Env } from '../functions/api/hq'

const HOUR = 3_600_000
const MINUTE_5 = 300_000
/** 다음 5분. 듀엣이 지시를 받아 가는 매시 23분보다 앞선다. */
export const nextWake = (now: number) => (Math.floor((now - MINUTE_5) / HOUR) + 1) * HOUR + MINUTE_5

interface Alarms {
  storage: { getAlarm(): Promise<number | null>; setAlarm(at: number): Promise<void> }
}
interface WorkerEnv extends Env {
  WAKER: { idFromName(name: string): unknown; get(id: unknown): { fetch(request: Request): Promise<Response> } }
}

export class Waker {
  ctx: Alarms
  env: Env
  constructor(ctx: Alarms, env: Env) {
    this.ctx = ctx
    this.env = env
  }
  /** 알람이 없을 때만 건다. 누가 여러 번 불러도 달라지는 것이 없다. */
  async fetch(): Promise<Response> {
    if ((await this.ctx.storage.getAlarm()) === null) await this.ctx.storage.setAlarm(nextWake(Date.now()))
    return new Response(null, { status: 204 })
  }
  async alarm(): Promise<void> {
    await this.ctx.storage.setAlarm(nextWake(Date.now())) // 먼저 건다. 이번 일이 실패해도 다음 시각에 다시 깨어난다.
    await wake(this.env, Date.now()).catch((error) => console.error('wake failed', error instanceof Error ? error.message : 'unknown'))
  }
}

export default {
  fetch: (request: Request, env: WorkerEnv) => env.WAKER.get(env.WAKER.idFromName('hq')).fetch(request),
}
