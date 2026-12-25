import type { ViewProps } from '../App'
import { STAGES, TOOL_GROUPS, VIDEOS } from '../data'
import { stageProgress } from '../logic'
import { Bar } from './Projects'

export default function Video({ state, update }: ViewProps) {
  return (
    <>
      <div className="head">
        <h2>영상·미디어 제작 파이프라인</h2>
        <p>처음 단계는 예시 값입니다. 단계를 누르면 현재 단계로 저장됩니다.</p>
      </div>
      <div className="videos">
        {VIDEOS.map((v) => {
          const stage = state.pipeline[v.id] ?? v.stage
          const progress = stageProgress(stage)
          return (
            <article key={v.id} className="card" aria-label={v.name}>
              <h3>{v.name}</h3>
              <ol className="stages">
                {STAGES.map((name, i) => (
                  <li key={name} className={i < stage ? 'passed' : undefined}>
                    <button type="button" aria-current={i === stage ? 'step' : undefined} onClick={() => update('pipeline', { ...state.pipeline, [v.id]: i })}>
                      <span aria-hidden="true">{i < stage || progress === 100 ? '✓' : i + 1}</span>
                      <em>{name}</em>
                    </button>
                  </li>
                ))}
              </ol>
              <p className="stage-now">
                <span>
                  현재 <b>{STAGES[stage]}</b>
                </span>
                <span>
                  다음 <b>{STAGES[stage + 1] ?? '없음'}</b>
                </span>
              </p>
              <div className="progress">
                <Bar label={v.name} value={progress} />
                <b>{progress}%</b>
              </div>
            </article>
          )
        })}
      </div>

      <section aria-labelledby="tools-title">
        <div className="head">
          <h2 id="tools-title">AI 도구 레지스트리</h2>
          <p>0원 모드에 맞는 도구부터 씁니다.</p>
        </div>
        <div className="tools">
          {TOOL_GROUPS.map((g) => (
            <article key={g.id} className={`card tool-group ${g.id}`} aria-label={g.title}>
              <h3>{g.title}</h3>
              <p>{g.note}</p>
              <ul>
                {g.tools.map(([name, desc]) => (
                  <li key={name}>
                    <h4>{name}</h4>
                    <span className="badge">{g.badge}</span>
                    <p>{desc}</p>
                  </li>
                ))}
              </ul>
            </article>
          ))}
        </div>
      </section>
    </>
  )
}
