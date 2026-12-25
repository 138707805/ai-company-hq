// 개요의 긴급 결재 배너에 적을 세 수. 화면(views/Urgent.tsx)과 테스트가 함께 쓰는 순수 계산이다.
import { agenda, countDueSoon } from './ops'
import { qaWaiting } from './qa'
import { CHECKPOINT, RELAY, relayOf } from './relay'
import type { State } from './storage'

export interface Urgent {
  /** D-7 이내 마감 */
  due: number
  /** 검수를 통과해 대표의 승인을 기다리는 항목과, 릴레이 ④에 머문 지시. 그 지시의 검수 항목이 이미 세어졌으면 한 번만 센다. */
  approval: number
  /** GPT가 ‘보완 필요’나 ‘확인 필요’라 했고 아직 ⑤로 가지 않은 지시 */
  fix: number
}
/** 완료로 표시한 지시는 대표가 끝낸 일이라 세지 않는다. */
export function urgentOf(state: State, now: number): Urgent {
  const waiting = qaWaiting(state.qa, state.projects).map((i) => i.id)
  const open = (state.commands ?? []).filter((c) => !c.done).map((c) => relayOf(c, state))
  return {
    due: countDueSoon(agenda(state, now)),
    approval: waiting.length + open.filter((c) => c.stage === CHECKPOINT && !(c.item && waiting.includes(c.item.id))).length,
    fix: open.filter((c) => c.warned && c.stage < RELAY.length).length,
  }
}
/** 배너를 닫을 때 저장하는 값. 수가 하나라도 바뀌면 달라져 다시 보인다. */
export const signatureOf = ({ due, approval, fix }: Urgent) => `${due}-${approval}-${fix}`
