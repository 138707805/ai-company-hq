import type { ViewProps } from '../App'
import { CAREER_APPS, EXAMS, JOBS, PORTFOLIO, type Order } from '../ops'
import { External } from './Projects'
import { Facts, Orders, UnitHead } from './Unit'

export default function Career({ state, now, instruct }: ViewProps) {
  const order = ({ name }: Order) => instruct({ name, division: 'career' })
  const button = (name: string) => (
    <button type="button" aria-label={`${name} 지시`} aria-haspopup="dialog" onClick={() => order({ name })}>
      지시
    </button>
  )
  return (
    <>
      <UnitHead id="career" state={state} now={now} />
      <div className="tools">
        {CAREER_APPS.map((a) => (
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
      </div>

      <section aria-labelledby="exams-title">
        <div className="head">
          <h2 id="exams-title">시험·자격증</h2>
        </div>
        <Orders label="시험·자격증" items={EXAMS} now={now} onOrder={order} />
      </section>
      <section aria-labelledby="jobs-title">
        <div className="head">
          <h2 id="jobs-title">이직 공고 파이프라인</h2>
          <p>날짜가 없는 곳은 마감을 확인하지 못했습니다.</p>
        </div>
        <Orders label="이직 공고 파이프라인" items={JOBS} now={now} onOrder={order} />
      </section>
    </>
  )
}
