import type { ViewProps } from '../App'
import type { PartOf } from '../data'
import { toggle } from '../logic'
import { CAREER_APPS, EXAMS, PORTFOLIO, type Order } from '../ops'
import { BLIND_CHECKS } from '../parts'
import { PersonalHint } from './Personal'
import { External } from './Projects'
import { Facts, Orders, UnitHead, usePart } from './Unit'

export default function Career({ state, update, now, instruct, link }: ViewProps) {
  const [part, setPart] = usePart<PartOf<'career'>>()
  const blind = state.blind ?? []
  const cleared = BLIND_CHECKS.filter((c) => blind.includes(c.id)).length
  const order = ({ name }: Order) => instruct({ name, division: 'career' })
  const button = (name: string) => (
    <button type="button" aria-label={`${name} 지시`} aria-haspopup="dialog" onClick={() => order({ name })}>
      지시
    </button>
  )
  return (
    <>
      <UnitHead
        id="career"
        state={state}
        now={now}
        part={part}
        onPart={setPart}
        panel={
          part !== '포트폴리오·이직' || (
            <div className="card checklist">
              <h3>
                블라인드 PDF 제출 점검 <span className={cleared === BLIND_CHECKS.length ? 'badge on' : 'badge warn'}>{cleared}/{BLIND_CHECKS.length}</span>
              </h3>
              <p>블라인드 공고에 내기 전에 모두 확인하세요.</p>
              <ul>
                {BLIND_CHECKS.map((c) => (
                  <li key={c.id}>
                    <label className="check">
                      <input type="checkbox" checked={blind.includes(c.id)} onChange={() => update('blind', toggle(blind, c.id))} />
                      <span>{c.name}</span>
                    </label>
                  </li>
                ))}
              </ul>
            </div>
          )
        }
      />
      {part !== '시험·자격' && (
        <div className="tools">
          {CAREER_APPS.filter((a) => !part || a.name === part).map((a) => (
            <article key={a.name} className="card stack" aria-label={a.name}>
              <h3>
                {a.name} {a.version}
              </h3>
              <Facts rows={[...a.facts, ['테스트', a.tests]]} />
              <div className="app-links">
                <External href={a.live} label={`${a.name} 라이브`}>라이브</External>
                {a.repo && <External href={a.repo} label={`${a.name} GitHub`}>GitHub</External>}
              </div>
              {button(a.name)}
            </article>
          ))}
          {part !== 'SpeakFlow' && (
            <article className="card stack" aria-label={PORTFOLIO.name}>
              <h3>{PORTFOLIO.name}</h3>
              <p>
                <span className="badge wait">블라인드 점검 경고</span>
              </p>
              <p>{PORTFOLIO.warning}</p>
              <div className="app-links">
                <External href={PORTFOLIO.live} label={`${PORTFOLIO.name} 라이브`}>라이브</External>
              </div>
              {button(PORTFOLIO.name)}
            </article>
          )}
        </div>
      )}

      {(!part || part === '시험·자격') && (
        <section aria-labelledby="exams-title">
          <div className="head">
            <h2 id="exams-title">시험·자격증</h2>
          </div>
          <Orders label="시험·자격증" items={[...(state.personal?.exams ?? []), ...EXAMS]} now={now} onOrder={order} />
        </section>
      )}
      {(!part || part === '포트폴리오·이직') && (
        <section aria-labelledby="jobs-title">
          <div className="head">
            <h2 id="jobs-title">이직 공고 파이프라인</h2>
            <p>날짜가 없는 곳은 마감을 확인하지 못했습니다.</p>
          </div>
          <Orders label="이직 공고 파이프라인" items={state.personal?.jobs ?? []} now={now} onOrder={order} />
          <PersonalHint missing={!state.personal?.jobs} link={link} />
        </section>
      )}
    </>
  )
}
