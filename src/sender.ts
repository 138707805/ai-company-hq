// 누가 올린 보고인지 정한다. 단독 부서의 일은 그 부서가, 여러 부서가 협업한 일만 총괄 비서실이 보고한다. 홈의 보고 카드와 푸시 알림(functions/api/push)이 함께 쓴다.
import { SECRETARIAT, UNITS } from './data'

export const TEAMWORK = `${SECRETARIAT.name} · 협업`
/** 협업한 부서들의 이름을 붙인 발신자 */
export const teamwork = (names: string[]) => (names.length > 1 ? `${TEAMWORK}: ${names.join(' × ')}` : TEAMWORK)

const PREFIX = /^\s*\[([^\]]+)\]\s*/
/** 발신자 이름. 메모 앞의 `[이름]`을 먼저 보고, 없으면 맡은 부서, 그것도 없으면 총괄 비서실이다. */
export function senderOf({ note = '', division, collaborators = [] }: { note?: string; division?: string | null; collaborators?: string[] }): string {
  if (collaborators.length > 1) return teamwork(collaborators)
  const name = PREFIX.exec(note)?.[1].trim()
  if (!name) return UNITS.find((u) => u.id === division)?.name ?? SECRETARIAT.name
  if (!/[×,]|협업/.test(name)) return name
  const names = name.replaceAll(SECRETARIAT.name, '').replaceAll('협업', '').split(/[×,]/)
  return teamwork(names.map((n) => n.replace(/^[·:\s]+|[·:\s]+$/g, '')).filter(Boolean))
}
/** 앞의 `[이름]`을 뗀 메모 */
export const memoOf = (note: string) => note.replace(PREFIX, '')

/**
 * 상태를 쓰는 쪽이 메모 앞에 발신자를 붙인다. 이미 `[이름]`으로 시작하면 그대로 두고, 아니면 맡은 부서(없으면 총괄 비서실)의 이름을 붙인다.
 * 빈 메모는 빈 채로 둔다.
 */
export function withSenderPrefix(note: string, division?: string | null): string {
  const memo = note.trim()
  if (!memo || PREFIX.test(memo)) return memo
  return `[${senderOf({ note: '', division })}] ${memo}`
}
