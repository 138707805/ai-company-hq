import type { ViewProps } from '../App'
import { STAGES, TOOL_GROUPS, VIDEOS, type PartOf } from '../data'
import { stageProgress } from '../logic'
import { ASSETS, COST, assetState } from '../ops'
import { CUTS, SCRIPTS, VEO_COST, WATERMARK } from '../parts'
import { qaItems } from '../qa'
import { Bar, Meter } from './Projects'
import { Facts, Orders, QaRequest, UnitHead, usePart } from './Unit'

/** 편집본마다 규격과 워터마크 게이트, 크레딧을 보고 검수실에 넘긴다. */
function Cuts({ state, link, requestQa }: Pick<ViewProps, 'state' | 'link' | 'requestQa'>) {
  const queue = qaItems(state.qa)
  return (
    <div className="apps">
      {CUTS.map(({ name, qa, credit, facts }) => {
        const item = queue.find((i) => i.id === qa)!
        const looked = item.gates.includes('look')
        return (
          <article key={name} className="card stack" aria-label={name}>
            <h3>{name}</h3>
            <Facts
              rows={[
                ...facts,
                ['워터마크', <><span className={looked ? 'badge on' : 'badge warn'}>{looked ? '육안 확인' : '확인 전'}</span> <small>{WATERMARK}</small></>],
                ['크레딧', credit],
              ]}
            />
            {item.verdict === 'reject' && <p><span className="badge reject">반려: {item.reason}</span></p>}
            <QaRequest item={item} name={name} state={state} link={link} requestQa={requestQa} />
          </article>
        )
      })}
    </div>
  )
}

const { used, daily } = COST.flow
const Flow = () => (
  <article className="card cost" aria-label="Google Flow 크레딧">
    <h3>Veo 3.1 Lite</h3>
    <Meter of="Google Flow" label="오늘 쓴 크레딧" value={(used / daily) * 100} text={`${used} / ${daily}`} />
    <Facts rows={[['규격', '8초 · 720p'], ['소모량', `${VEO_COST}크레딧/생성`], ['오늘 남은 생성', `${Math.floor((daily - used) / VEO_COST)}회`], ['워터마크', WATERMARK]]} />
  </article>
)

export default function Media(props: ViewProps) {
  const { state, update, now, instruct } = props
  const [part, setPart] = usePart<PartOf<'media'>>()
  const scripts = SCRIPTS.map(({ name, note, video }) => {
    const found = VIDEOS.find((v) => v.id === video)
    return { name, note: found ? `${note} · 제작 단계 ${STAGES[state.pipeline[found.id] ?? found.stage]}` : note }
  })
  return (
    <>
      <UnitHead
        id="media"
        state={state}
        now={now}
        live={props.live}
        kv={props.kv}
        part={part}
        onPart={setPart}
        panel={
          part === '콘티·대본' ? (
            <Orders label="콘티·대본" items={scripts} now={now} onOrder={({ name }) => instruct({ name, division: 'media' })} />
          ) : part === 'Google Flow' ? (
            <Flow />
          ) : (
            <Cuts {...props} />
          )
        }
      />
      {!part && (
        <div className="apps">
          {ASSETS.map((a) => {
            const { text, waiting } = assetState(a, state.projects)
            return (
              <article key={a.name} className="card stack" aria-label={a.name}>
                <h3>{a.name}</h3>
                <p>
                  <span className={waiting ? 'badge wait' : 'badge'}>{text}</span> {a.badge && <span className="badge">{a.badge}</span>}
                </p>
                <Facts rows={a.facts} />
              </article>
            )
          })}
        </div>
      )}

      {(!part || part === '콘티·대본') && (
        <>
          <div className="head">
            <h2>제작 파이프라인</h2>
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
        </>
      )}

      {(!part || part === 'Google Flow') && (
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
      )}
    </>
  )
}
