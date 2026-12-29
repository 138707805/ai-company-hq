// 되풀이할 일의 모양. 서버(functions/api/duties.ts)와 화면(DutiesCard.tsx)이 함께 쓴다.
import type { UnitId } from './data'

/** 등록할 수 있는 일의 수이자 하루에 스스로 시작하는 지시의 상한 */
export const DUTY_MAX = 5
export interface Duty {
  id: string
  text: string
  /** 시작할 한국 시각(0~23) */
  hour: number
  division: UnitId | null
}
/** 마지막으로 깨어난 기록 */
export interface WakeLog {
  at: string
  started: number
  judged: number
}
export interface DutyView {
  on: boolean
  duties: (Duty & { status: string | null })[]
  last: WakeLog | null
}
