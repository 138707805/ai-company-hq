import type { ReactNode } from 'react'
import type { ViewProps } from '../App'
import { ESTIMATE, OVERALL, rangeText } from '../award'
import { MARKETING, type PartOf } from '../data'
import { MEASURED, PERKS, type Order } from '../ops'
import { MARKETING_RULES, PRIZES, UNCHECKED } from '../parts'
import { PersonalHint } from './Personal'
import { Orders, UnitHead, usePart } from './Unit'

export default function Benefits({ state, now, instruct, link, live, kv }: ViewProps) {
  const [part, setPart] = usePart<PartOf<'benefits'>>()
  const order = ({ name }: Order) => instruct({ name, division: 'benefits' })
  /** 파트를 고르면 그 구역만 남긴다. */
  const section = (name: PartOf<'benefits'>, title: string, intro: string, body: ReactNode) =>
    (!part || part === name) && (
      <section aria-label={title}>
        <div className="head">
          <h2>{title}</h2>
          <p>{intro}</p>
        </div>
        {body}
      </section>
    )
  const unchecked = (name: PartOf<'benefits'>) => (
    <Orders label={`${name} 점검 필요`} items={UNCHECKED.filter((u) => u.part === name)} now={now} onOrder={order} />
  )

  return (
    <>
      <UnitHead id="benefits" state={state} now={now} live={live} kv={kv} part={part} onPart={setPart} panel>
        <span className="badge">{MEASURED} 기준</span>
      </UnitHead>
      {section(
        '만료 임박 무료 혜택',
        '만료 임박 무료 혜택·초기화권·크레딧',
        '제7조와 연동: 만료가 임박한 무료 혜택은 아침 브리핑이 알려 주고, 대표가 확인해 지시하면 실행합니다. 04:10 자동 실행 예약은 아직 등록되지 않았습니다(수동 확인). 돈·전화·소속기관 승인·삭제는 제외합니다.',
        <Orders label="만료 임박 무료 혜택" items={[...PERKS, ...(state.personal?.perks ?? [])]} now={now} onOrder={order} />,
      )}
      {section(
        '지원금·학비감면',
        '지원금·학비감면',
        '공고 전이라 조건은 바뀔 수 있습니다.',
        <>
          <Orders label="지원금·학비감면" items={state.personal?.grants ?? []} now={now} onOrder={order} />
          <PersonalHint missing={!state.personal?.grants} link={link} />
        </>,
      )}
      {section('할인·쿠폰·적립', '할인·쿠폰·적립/포인트', '점검 필요 · 실측한 자료가 아직 없습니다. 대표가 확인하면 채웁니다.', unchecked('할인·쿠폰·적립'))}
      {section('멤버십 혜택', '멤버십 혜택', '점검 필요 · 실측한 자료가 아직 없습니다. 대표가 확인하면 채웁니다.', unchecked('멤버십 혜택'))}
      {section(
        '공모전 상금 비교',
        '무료 공모전 상금·수상 기대값 비교',
        `출품 예정 ${OVERALL.entries}편 가운데 하나라도 입상할 추정 ${rangeText(OVERALL.odds)} · ${ESTIMATE}. 상금을 확인하지 못한 대회는 ‘확인 필요’로 적습니다.`,
        <Orders label="공모전 상금 비교" items={PRIZES} now={now} />,
      )}
      {section(
        '마케팅팀 (예비)',
        `예하 ${MARKETING.name}`,
        `지금은 쉬는 팀입니다. 사유: ${MARKETING.reason}. 조직도의 칸과 조직 수에는 넣지 않습니다.`,
        <article className="card plate stack" aria-label={MARKETING.name}>
          <h3>
            {MARKETING.name} <span className="badge">{MARKETING.state}</span>
          </h3>
          {MARKETING_RULES.map((r) => (
            <p key={r.title}>
              <b>{r.title}</b> {r.body}
            </p>
          ))}
        </article>,
      )}
    </>
  )
}
