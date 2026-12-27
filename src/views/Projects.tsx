import { useState, type ReactNode } from 'react'
import type { ViewProps } from '../App'
import { APPS, APPS_CHECKED, DIVISIONS, PROJECTS, STATUSES, STATUS_LABEL, TAGS, type DivisionId, type Project, type Status, type Tag } from '../data'
import { focusSoon } from '../focus'
import { gateFor } from '../gates'
import GateBadges from '../GateBadges'
import { divisionRoute, type Filter } from '../history'
import Icon from '../Icon'
import { clampProgress, filterProjects, mergeContests, mergeProjects, type Decision } from '../logic'
import { useBackClose } from '../navigation'
import { MAINTENANCE, RELEASES, STATUS_PAGES } from '../parts'
import ReposCard from '../ReposCard'
import { At, reach } from './Live'
import { Facts, QaRequest, UnitHead, carryPart } from './Unit'

/** 프로젝트를 맡은 부. 나머지 부는 자기 화면에서 일한다. */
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
    <Icon name="external" />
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

/** 개발부의 파트가 보는 태그. 테스트/PR/배포는 전체의 배포 현황을, 유지보수팀은 제 패널을 본다. */
const TAG_OF: Partial<Record<string, Tag>> = { '앱/웹': '웹앱', '게임/3D': '게임' }

/** 유지보수팀의 실무 패널. 실시간 연결로 받은 접속 결과가 없으면 손으로 확인한 날짜를 적고, 지금 상태로 꾸미지 않는다. */
const Maintenance = ({ checks, kv, setKv }: Pick<ViewProps['live'], 'checks'> & Pick<ViewProps, 'kv' | 'setKv'>) => (
  <div className="maintenance">
    <ul className="tools" aria-label={`${MAINTENANCE.name} 역할`}>
      {MAINTENANCE.roles.map(({ title, body }) => (
        <li key={title} className="card stack">
          <h3>{title}</h3>
          <p>{body}</p>
        </li>
      ))}
    </ul>
    <section className="card stack" aria-labelledby="split-title">
      <h3 id="split-title">보안실 원격·인프라팀과의 분리</h3>
      <p>{MAINTENANCE.split}</p>
    </section>
    <section className="card stack" aria-labelledby="health-title">
      <h3 id="health-title">배포 앱 {APPS.length}곳 헬스 점검</h3>
      <p className="note">실시간 상태는 개요에서 실시간 연결을 켰을 때 받은 것만 적습니다. 나머지는 {APPS_CHECKED}에 손으로 확인한 값이라 지금과 다를 수 있습니다.</p>
      <ul className="orders" aria-label="배포 앱 헬스">
        {APPS.map((app) => {
          const check = checks.find((c) => c.id === app.id)
          const [tone, text] = check ? reach(check) : ['', `응답 200 · ${APPS_CHECKED}`]
          return (
            <li key={app.id}>
              <div>
                <b>{app.name}</b> <span className={`badge ${tone}`}>{text}</span>
                <small>
                  {check ? <At iso={check.at} label="실시간으로 확인한 시각" /> : '실시간 미확인'} · {app.host} · 보안 헤더: {app.headers[1]}
                </small>
              </div>
              <External href={app.live} label={`${app.name} 열기`}>열기</External>
            </li>
          )
        })}
      </ul>
      <div className="app-links" role="group" aria-label="공식 상태 페이지">
        {STATUS_PAGES.map(([name, url]) => (
          <External key={name} href={url} label={`${name} 공식 상태 페이지`}>{name} 상태</External>
        ))}
      </div>
    </section>
    <ReposCard kv={kv} setKv={setKv} />
  </div>
)

export default function Projects({ state, now, update, announce, ask, route, navigate, link, decide, requestQa, instruct, live, kv, setKv }: ViewProps) {
  const { status = null, tag = null, division = null } = route
  const setFilter = (change: Filter) => navigate({ ...route, ...change })
  const { view } = state
  const contests = mergeContests(state.contests)
  const shown = filterProjects(mergeProjects(state.projects), status, tag, division)
  const [untagged, setUntagged] = useState<string | null>(null) // 태그로 거르지 않는 파트
  const part = division === 'dev' ? (Object.keys(TAG_OF).find((p) => TAG_OF[p] === tag) ?? (tag ? null : untagged)) : null
  function openPart(next: string | null) {
    // 개발부가 아니면 실무 패널은 그 부의 화면에 있다.
    if (division && division !== 'dev') {
      carryPart(next)
      return navigate(divisionRoute(division))
    }
    const opened = next === part ? null : next
    setUntagged(opened && !TAG_OF[opened] ? opened : null)
    setFilter({ tag: opened ? TAG_OF[opened] : null })
  }
  const releases = (
    <ul className="tools" aria-label="테스트·PR·배포 현황">
      {RELEASES.map(({ projectId, tests, deploy }) => {
        const p = shown.find((x) => x.id === projectId) // 보드의 필터를 함께 따른다.
        const app = APPS.find((a) => a.projectId === projectId)!
        return (
          p && (
            <li key={projectId} className="card stack">
              <h3>
                {p.name} {p.version && <small>{p.version}</small>}
              </h3>
              <Facts
                rows={[
                  ['상태', <span className={`badge ${p.status}`}>{STATUS_LABEL[p.status]}</span>],
                  ['테스트', tests],
                  ['배포', `${app.host} · ${deploy}`],
                ]}
              />
              <div className="app-links">
                <External href={`${app.repo}/pulls`} label={`${p.name} PR 목록`}>PR 목록</External>
                <External href={app.live} label={`${p.name} 배포본`}>배포본</External>
              </div>
            </li>
          )
        )
      })}
    </ul>
  )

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
      <QaRequest item={{ id: p.id, name: p.name, division: p.division, note: p.desc, linkedProject: p.id }} state={state} link={link} requestQa={requestQa} />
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
        <UnitHead id={division} state={state} now={now} live={live} kv={kv} part={part} onPart={openPart} panel={part === MAINTENANCE.name ? <Maintenance checks={live.checks} kv={kv} setKv={setKv} /> : releases} />
      ) : (
        <div className="head">
          <h2>실시간 프로젝트 보드</h2>
          <p>기본 진행률과 상태는 예시 값입니다. 바꾸면 이 브라우저에 바로 저장됩니다.</p>
        </div>
      )}
      <div className="toolbar">
        <Chips label="상태 필터" value={status} onChange={(v) => setFilter({ status: v })} options={[[null, '전체'], ...STATUSES.map((s): [Status, string] => [s, STATUS_LABEL[s]])]} />
        <Chips label="부 필터" value={division} onChange={(v) => setFilter({ division: v })} options={[[null, '전체'], ...OWNERS.map((d): [DivisionId, string] => [d.id, d.name])]} />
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
                    <GateBadges gate={p.status === 'review' ? gateFor(p.id, contests) : null} label={`${p.name} 승인 게이트`} />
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
                  <GateBadges gate={p.status === 'review' ? gateFor(p.id, contests) : null} label={`${p.name} 승인 게이트`} />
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
