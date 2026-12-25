import type { ReactNode } from 'react'
import { ESTIMATE, rangeText, type Award, type Range } from '../award'

export const Tier = ({ tier }: Pick<Award, 'tier'>) => <span className={`badge tier${tier}`}>Tier {tier}</span>

/** 0부터 max%까지의 눈금에서 추정 구간만 칠한다. 값은 곁에 글로도 적는다. */
export const RangeBar = ({ label, range: [low, high], max = 25 }: { label: string; range: Range; max?: number }) => (
  <div className="range" data-max={max}>
    <div className="bar" role="img" aria-label={label}>
      <i style={{ marginLeft: `${(low / max) * 100}%`, width: `${((high - low) / max) * 100}%` }} />
    </div>
  </div>
)

/** 입상 추정(있으면 본선도)과 막대. children은 확률 앞에 놓는다. */
export const Odds = ({ name, award: { odds, finals }, children }: { /** 막대의 접근성 이름에 붙는 앞말 */ name: string; award: Award; children?: ReactNode }) => (
  <div>
    <p className="award-line">
      {children}
      <b>입상 추정 {rangeText(odds)}</b>
      {finals && <b>본선 추정 {rangeText(finals)}</b>}
      <small>{ESTIMATE}</small>
    </p>
    <RangeBar label={`${name} 입상 추정 확률`} range={odds} />
  </div>
)
