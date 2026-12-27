import { gateList, type ContestGate } from './gates'

/** 공모전 최종 승인 게이트 배지: 0원 · 온라인 / 소속기관 승인 필수 · 자동 제출 금지 / 유료 불가 / 마감 임박 대리제출 대상 */
export default function GateBadges({ gate, label = '승인 게이트' }: { gate: ContestGate | null; label?: string }) {
  const list = gateList(gate)
  if (!list.length) return null
  return (
    <p className="gate-badges" role="group" aria-label={label}>
      {list.map(({ key, label: text, tone }) => (
        <span key={key} className={`gate-badge ${tone}`}>
          {text}
        </span>
      ))}
    </p>
  )
}
