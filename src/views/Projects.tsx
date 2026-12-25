import { useState, type ReactNode } from 'react'
import type { ViewProps } from '../App'
import { DIVISIONS, PROJECTS, STATUSES, STATUS_LABEL, TAGS, type DivisionId, type Project, type Status, type Tag } from '../data'
import { focusSoon } from '../focus'
import type { Filter } from '../history'
import Icon from '../Icon'
import { clampProgress, filterProjects, mergeProjects, type Decision } from '../logic'
import { useBackClose } from '../navigation'
import { UnitHead } from './Unit'

/** 프로젝트를 맡은 본부. 나머지 본부는 자기 화면에서 일한다. */
const OWNERS = DIVISIONS.filter((d) => PROJECTS.some((p) => p.division === d.id))
const divisionOf = (p: Project) => DIVISIONS.find((d) => d.id === p.division)!

export function Chips<T extends string>({ label, options, value, onChange }: { label: string; options: [T | null, string][]; value: T | null; onChange: (v: T | null) => void }) {
  return (
    <div className="chips" role="group" aria-label={label}>
      {options.map(([id, text]) => (
        <button key={text} type="button" aria-pressed={value === id} onClick={() => onChange(id)}>
          {text}
        </button>
      ))}
    </div>
  )
}

export function Bar({ label, value }: { label: string; value: number }) {
  return (
    <div className="bar" role="progressbar" aria-label={`${label} 진행률`} aria-valuenow={value} aria-valuemin={0} aria-valuemax={100}>
      <i style={{ width: `${value}%` }} />
    </div>
  )
}

/** 한도 게이지. 95%부터 주홍이다. */
export const Meter = ({ of = '', label, value, text }: { /** 막대의 접근성 이름에만 붙는 앞말 */ of?: string; label: string; value: number; text: string }) => (
  <div className={value >= 95 ? 'meter hot' : 'meter'}>
    <p>
      {label} <b>{text}</b>
    </p>
    <Bar label={`${of} ${label}`.trim()} value={value} />
  </div>
)

/** 프로젝트 상태의 구성비. 막대는 한 그림으로 읽히고, 아래 범례가 같은 값을 글로 적는다. */
export function Mix({ projects }: { projects: Project[] }) {
  const parts = STATUSES.map((id) => {
    const count = projects.filter((p) => p.status === id).length
    return { id, count, text: `${STATUS_LABEL[id]} ${count}개 ${Math.round((count / projects.length) * 100)}%` }
  })
  return (
    <>
      <div className="segments" role="img" aria-label={`프로젝트 ${projects.length}개: ${parts.map((p) => p.text).join(', ')}`}>
        {parts.map((p) => p.count > 0 && <i key={p.id} className={p.id} style={{ flexGrow: p.count }} title={p.text} />)}
      </div>
      <ul className="key">
        {parts.map(({ id, count }) => (
          <li key={id} className={id}>
            {STATUS_LABEL[id]} <b>{Math.round((count / projects.length) * 100)}%</b>
          </li>
        ))}
      </ul>
    </>
  )
}

/** 새 탭으로 여는 바깥 링크 */
export const External = ({ href, label, children }: { href: string; label?: string; children: ReactNode }) => (
  <a className="live" href={href} target="_blank" rel="noopener noreferrer" aria-label={label && `${label}(새 탭)`}>
    {children}
    <Icon d="M7 17L17 7M9 7h8v8" />
  </a>
)

function Editor({ id, children }: { id: string; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  useBackClose(() => {
    setOpen(false)
    focusSoon(id)
  }, open)
  return (
    <details open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary id={id}>진행률·상태 수정</summary>
      {children}
    </details>
  )
}

export default function Projects({ state, now, update, announce, ask, route, navigate, decide, instruct }: ViewProps) {
  const { status = null, tag = null, division = null } = route
  const setFilter = (change: Filter) => navigate({ ...route, ...change })
  const { view } = state
  const shown = filterProjects(mergeProjects(state.projects), status, tag, division)

  const edit = (p: Project, change: { status?: Status; progress?: number }) =>
    update('projects', { ...state.projects, [p.id]: { ...state.projects[p.id], ...change } })

  const editors = (p: Project) => (
    <div className="editors">
      <div className="stepper-row">
        <button type="button" aria-label={`${p.name} 진행률 5% 내리기`} disabled={p.progress === 0} onClick={() => edit(p, { progress: clampProgress(p.progress - 5) })}>
          −
        </button>
        <input type="range" min="0" max="100" value={p.progress} aria-label={`${p.name} 진행률`} onChange={(e) => edit(p, { progress: clampProgress(e.target.valueAsNumber) })} />
        <button type="button" aria-label={`${p.name} 진행률 5% 올리기`} disabled={p.progress === 100} onClick={() => edit(p, { progress: clampProgress(p.progress + 5) })}>
          +
        </button>
      </div>
      <select
        aria-label={`${p.name} 상태`}
        value={p.status}
        onChange={(e) => {
          const next = e.target.value as Status
          edit(p, { status: next })
          // 칸반에서는 카드가 다른 열로 옮겨 가므로 초점도 따라간다.
          if (view === 'kanban') focusSoon(`project-${p.id}`)
          announce(`${p.name} 상태를 ‘${STATUS_LABEL[next]}’로 바꿨습니다.`)
        }}
      >
        {STATUSES.map((s) => (
          <option key={s} value={s}>
            {STATUS_LABEL[s]}
          </option>
        ))}
      </select>
    </div>
  )

  function judge(p: Project, action: Decision) {
    decide(p, action)
    // 카드가 다른 열로 옮겨 가거나, 리스트에서 승인 버튼이 비활성이 되면 초점이 사라지므로 따라간다.
    if (action === 'approve' || (view === 'kanban' && p.status !== 'review')) focusSoon(`project-${p.id}`)
  }

  const actions = (p: Project) => (
    <div className="card-actions">
      <div className="decide" role="group" aria-label={`${p.name} 결재`}>
        <button type="button" className={p.status === 'review' ? 'primary' : undefined} aria-label={`${p.name} 승인`} disabled={p.status !== 'review'} onClick={() => judge(p, 'approve')}>승인</button>
        <button type="button" aria-label={`${p.name} 보류`} onClick={() => judge(p, 'hold')}>보류</button>
        <button type="button" aria-label={`${p.name} 지시`} aria-haspopup="dialog" onClick={() => instruct({ name: p.name, division: p.division, projectId: p.id })}>지시</button>
      </div>
      <Editor id={`edit-${p.id}`}>{editors(p)}</Editor>
      {p.url && (
        <External href={p.url} label={`${p.name} 라이브 열기`}>
          라이브 열기
        </External>
      )}
    </div>
  )

  const tags = (p: Project) => (
    <ul className="tags" aria-label="태그">
      {p.tags.map((t) => (
        <li key={t}>{t}</li>
      ))}
    </ul>
  )

  return (
    <>
      {division ? (
        <UnitHead id={division} state={state} now={now} />
      ) : (
        <div className="head">
          <h2>실시간 프로젝트 보드</h2>
          <p>기본 진행률과 상태는 예시 값입니다. 바꾸면 이 브라우저에 바로 저장됩니다.</p>
        </div>
      )}
      <div className="toolbar">
        <Chips label="상태 필터" value={status} onChange={(v) => setFilter({ status: v })} options={[[null, '전체'], ...STATUSES.map((s): [Status, string] => [s, STATUS_LABEL[s]])]} />
        <Chips label="본부 필터" value={division} onChange={(v) => setFilter({ division: v })} options={[[null, '전체'], ...OWNERS.map((d): [DivisionId, string] => [d.id, d.name])]} />
        <Chips label="태그 필터" value={tag} onChange={(v) => setFilter({ tag: v })} options={[[null, '모든 태그'], ...TAGS.map((t): [Tag, string] => [t, t])]} />
        <div className="toolbar-end">
          <div className="chips" role="group" aria-label="보기 방식">
            <button type="button" aria-pressed={view === 'kanban'} onClick={() => update('view', 'kanban')}>칸반</button>
            <button type="button" aria-pressed={view === 'list'} onClick={() => update('view', 'list')}>리스트</button>
          </div>
          <button
            type="button"
            disabled={!Object.keys(state.projects).length}
            onClick={() =>
              ask('프로젝트 진행률과 상태를 예시 값으로 되돌릴까요?', () => {
                update('projects', {})
                announce('프로젝트 변경 내용을 초기화했습니다.')
              })
            }
          >
            초기화
          </button>
        </div>
      </div>

      {view === 'kanban' ? (
        <div className="kanban">
          {STATUSES.filter((s) => !status || s === status).map((s) => {
            const column = shown.filter((p) => p.status === s)
            return (
              <section key={s} className={`column ${s}`} aria-label={STATUS_LABEL[s]}>
                <h3>
                  {STATUS_LABEL[s]} <span>{column.length}</span>
                </h3>
                {column.map((p) => (
                  <article key={p.id} id={`project-${p.id}`} tabIndex={-1} className="card" aria-label={p.name}>
                    <h4>
                      {p.name} {p.version && <small>{p.version}</small>}
                    </h4>
                    <p>{p.desc}</p>
                    <div className="progress">
                      <Bar label={p.name} value={p.progress} />
                      <b>{p.progress}%</b>
                    </div>
                    <div className="meta">
                      {tags(p)}
                      <span>{divisionOf(p).name}</span>
                    </div>
                    {actions(p)}
                  </article>
                ))}
                {!column.length && <p className="empty">조건에 맞는 프로젝트가 없습니다.</p>}
              </section>
            )
          })}
        </div>
      ) : shown.length ? (
        <table className="list">
          <thead>
            <tr>
              <th scope="col">프로젝트</th>
              <th scope="col">상태</th>
              <th scope="col">담당·태그</th>
              <th scope="col">진행률</th>
              <th scope="col">작업</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((p) => (
              <tr key={p.id} id={`project-${p.id}`} tabIndex={-1}>
                <th scope="row">
                  {p.name} {p.version && <small>{p.version}</small>}
                  <p>{p.desc}</p>
                </th>
                <td>
                  <span className={`badge ${p.status}`}>{STATUS_LABEL[p.status]}</span>
                </td>
                <td>
                  <div className="meta">
                    {divisionOf(p).name}
                    {tags(p)}
                  </div>
                </td>
                <td>
                  <div className="progress">
                    <Bar label={p.name} value={p.progress} />
                    <b>{p.progress}%</b>
                  </div>
                </td>
                <td>{actions(p)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="empty">조건에 맞는 프로젝트가 없습니다.</p>
      )}
    </>
  )
}
