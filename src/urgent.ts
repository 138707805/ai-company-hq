// 개요의 긴급 결재 배너에 적을 세 수. 화면(views/Urgent.tsx)과 테스트가 함께 쓰는 순수 계산이다.
// 승인 대기는 홈의 `결재 대기`와 같은 정의(검수·승인 대기 프로젝트 수)를 쓰고, 거기에 어느 프로젝트에도 붙지 않은 릴레이 ④ 지시를 더한다.
import { mergeProjects } from './logic'
import { agenda, countDueSoon } from './ops'
import { qaWaiting } from './qa'
import { CHECKPOINT, RELAY, relayOf } from './relay'
import type { State } from './storage'

export interface Urgent {
  /** D-7 이내 마감 */
  due: number
  /** 검수·승인 대기 프로젝트 수(홈의 ‘결재 대기’와 같다)와, 어느 프로젝트에도 붙지 않은 릴레이 ④ 지시. 그 지시의 검수 항목이 이미 세어졌으면 한 번만 센다. */
  approval: number
  /** GPT가 ‘보완 필요’나 ‘확인 필요’라 했고 아직 ⑤로 가지 않은 지시 */
  fix: number
}
/** 홈의 ‘결재 대기’: 검수·승인 대기 상태인 프로젝트 수. */
export const waitingReviews = (state: Pick<State, 'projects'>) => mergeProjects(state.projects).filter((p) => p.status === 'review').length
/** 완료로 표시한 지시는 대표가 끝낸 일이라 세지 않는다. */
const openRelays = (state: State) => (state.commands ?? []).filter((c) => !c.done).map((command) => ({ command, ...relayOf(command, state) }))
/** 승인을 기다리는 것 셋: 검수·승인 대기 프로젝트, 어느 승인 대기 프로젝트에도 붙지 않은 검수 통과 항목(예: AI 지시의 검수 항목), 그 항목으로 세지 않은 릴레이 ④ 지시. */
export function approvalsOf(state: State) {
  const reviews = mergeProjects(state.projects).filter((p) => p.status === 'review')
  const waiting = qaWaiting(state.qa, state.projects)
  return {
    reviews,
    alone: waiting.filter((i) => !reviews.some((p) => p.id === i.linkedProject)),
    relays: openRelays(state).filter((c) => c.stage === CHECKPOINT && !waiting.some((i) => i.id === c.item?.id)).map((c) => c.command),
  }
}
export function urgentOf(state: State, now: number): Urgent {
  const { reviews, alone, relays } = approvalsOf(state)
  return {
    due: countDueSoon(agenda(state, now)),
    approval: reviews.length + alone.length + relays.length,
    fix: openRelays(state).filter((c) => c.warned && c.stage < RELAY.length).length,
  }
}
/** 배너를 닫을 때 저장하는 값. 수가 하나라도 바뀌면 달라져 다시 보인다. */
export const signatureOf = ({ due, approval, fix }: Urgent) => `${due}-${approval}-${fix}`
