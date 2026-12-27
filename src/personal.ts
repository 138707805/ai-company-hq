// 공개 저장소와 배포 파일에 두지 않는 개인 현황. 보안실에서 JSON으로 넣고, 이 기기와 로그인한 실시간 연결(D1)에만 둔다.
import { isDeadline, isRecord } from './logic'
import type { Order, Plan } from './ops'

export interface Rota {
  /** 주기의 첫날(월요일) `YYYY-MM-DD` */
  start: string
  /** 하루에 한 글자. D 주간, N 야간, O 비번. 7의 배수라 달력의 요일이 맞는다. */
  pattern: string
}
export interface Note {
  title: string
  source: string
  body: string
  verdict: string
}
export interface Personal {
  shift?: Rota
  plans?: Plan[]
  perks?: Order[]
  grants?: Order[]
  jobs?: Order[]
  exams?: Order[]
  /** API 키·토큰의 이름과 만료일. 값은 넣지 않는다. */
  keys?: Order[]
  notes?: Note[]
  /** 원격 PC의 기기 이름 */
  desktop?: string
}

const isDay = (v: unknown) => isDeadline(`${v}T00:00`)
const isAt = (v: unknown) => isDay(v) || isDeadline(v)
const isText = (v: unknown) => v === undefined || typeof v === 'string'
const isOptional = (check: (v: unknown) => boolean) => (v: unknown) => v === undefined || check(v)
const isOrder = (v: unknown) => isRecord(v) && typeof v.name === 'string' && v.name.trim() !== '' && [v.short, v.note, v.ask].every(isText) && [v.at, v.end].every(isOptional(isAt))
const isOrders = (v: unknown) => Array.isArray(v) && v.every(isOrder)
const isPlan = (v: unknown) => isOrder(v) && isRecord(v) && typeof v.id === 'string' && isAt(v.at) && v.contestId === undefined
const CHECKS: Record<keyof Personal, (v: unknown) => boolean> = {
  shift: (v) => isRecord(v) && isDay(v.start) && new Date(String(v.start)).getUTCDay() === 1 && typeof v.pattern === 'string' && /^(?:[DNO]{7}){1,8}$/.test(v.pattern),
  plans: (v) => Array.isArray(v) && v.every(isPlan) && new Set(v.map((p) => p.id)).size === v.length,
  perks: isOrders,
  grants: isOrders,
  jobs: isOrders,
  exams: isOrders,
  keys: isOrders,
  notes: (v) => Array.isArray(v) && v.every((n) => isRecord(n) && [n.title, n.source, n.body, n.verdict].every((t) => typeof t === 'string')),
  desktop: (v) => typeof v === 'string',
}
export const PERSONAL_FIELDS = Object.keys(CHECKS) as (keyof Personal)[]
/** 읽지 못하는 칸의 이름. 비어 있으면 그대로 쓸 수 있다. */
export const badFields = (v: Record<string, unknown>) => Object.keys(v).filter((key) => !Object.hasOwn(CHECKS, key) || !CHECKS[key as keyof Personal](v[key]))
export const isPersonal = (v: unknown): v is Personal => isRecord(v) && badFields(v).length === 0
