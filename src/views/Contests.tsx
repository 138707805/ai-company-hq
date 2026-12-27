import { useState, type FormEvent, type ReactNode } from 'react'
import type { ViewProps } from '../App'
import { AWARDS, ESTIMATE, OVERALL, queueId, rangeText, sortAwards, tierMix, type Award, type AwardSort } from '../award'
import { CONTEST_STATUSES, CONTEST_TAGS, type Contest, type ContestTag, type PartOf } from '../data'
import { focusSoon } from '../focus'
import { gateFor } from '../gates'
import GateBadges from '../GateBadges'
import { contestDone, dday, formatDeadline, isDeadline, mergeContests, sortContests, toggleContest } from '../logic'
import { useBackClose } from '../navigation'
import { leftOf, type Order } from '../ops'
import { UnitStaff } from '../OrgStaff'
import { CANDIDATES, DOCS, ODDS } from '../parts'
import { QA_GATES, gateCount, qaItems } from '../qa'
import { Odds, RangeBar, Tier } from './Award'
import { Chips } from './Projects'
import { Orders, QaRequest, Report, usePart } from './Unit'

const NEW = 'new'

/** 비워도 저장되는 글 항목 */
const TEXTS = [
  ['status', '진행 상태', '예: 제출 준비'],
  ['stage', '단계', '예: 초안 완성'],
  ['scoreNote', '점수 설명', '예: 모의심사 100점 만점'],
  ['host', '주최', '모르면 확인 필요'],
  ['field', '분야', ''],
  ['prize', '상금', '모르면 확인 필요'],
  ['idea', '핵심 아이디어', ''],
  ['approach', '어떻게 나갈지', ''],
  ['nextStep', '다음 한 걸음', ''],
] as const satisfies readonly [keyof Contest, string, string][]

function ContestForm({ contest, onSave, onCancel }: { contest?: Contest; onSave: (c: Omit<Contest, 'id'>) => void; onCancel: () => void }) {
  useBackClose(onCancel)
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const name = String(form.get('name')).trim()
    const deadline = form.get('deadline')
    if (!name || !isDeadline(deadline)) return
    const score = String(form.get('score'))
    onSave({
      name,
      deadline,
      tags: form.getAll('tags') as ContestTag[],
      memo: String(form.get('memo')).trim(),
      score: score ? Number(score) : null,
      ...Object.fromEntries(TEXTS.map(([key]) => [key, String(form.get(key)).trim()])),
    })
  }
  return (
    <form className="card contest-form" onSubmit={submit} aria-label={contest ? `${contest.name} 수정` : '새 공모전 추가'}>
      <label>
        이름
        <input name="name" required maxLength={80} pattern=".*\S.*" title="공백이 아닌 글자를 넣어 주세요" defaultValue={contest?.name} autoFocus />
      </label>
      <label>
        마감일과 시간(한국 시간)
        <input name="deadline" type="datetime-local" required max="2099-12-31T23:59" defaultValue={contest?.deadline} />
      </label>
      <fieldset>
        <legend>태그</legend>
        {CONTEST_TAGS.map((t) => (
          <label key={t} className="check">
            <input type="checkbox" name="tags" value={t} defaultChecked={contest?.tags.includes(t)} />
            {t}
          </label>
        ))}
      </fieldset>
      <fieldset className="optional">
        <legend>진행상황·정보·전략(선택)</legend>
        <label>
          점수
          <input name="score" type="number" min="0" step="any" defaultValue={contest?.score ?? ''} />
        </label>
        {TEXTS.map(([key, label, hint]) => (
          <label key={key}>
            {label}
            <input name={key} maxLength={200} placeholder={hint} defaultValue={contest?.[key]} list={key === 'status' ? 'contest-statuses' : undefined} />
          </label>
        ))}
        <datalist id="contest-statuses">
          {CONTEST_STATUSES.map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>
      </fieldset>
      <label>
        메모(선택)
        <textarea name="memo" rows={2} maxLength={300} defaultValue={contest?.memo} aria-describedby="memo-hint" />
        <small id="memo-hint">이 브라우저에만 저장되고, 내보낸 JSON 파일에는 들어갑니다.</small>
      </label>
      <div className="form-actions">
        <button type="submit" className="primary">저장</button>
        <button type="button" onClick={onCancel}>취소</button>
      </div>
    </form>
  )
}

/** 제목이 있는 한 칸. 빈 값은 ‘미입력’으로 적는다. */
const Block = ({ title, rows }: { title: string; rows: [label: string, value: ReactNode][] }) => (
  <div>
    <h4>{title}</h4>
    <dl>
      {rows.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value || <span className="none">미입력</span>}</dd>
        </div>
      ))}
    </dl>
  </div>
)

/** 문서마다 검수 상태를 보여 주고, 반려된 것은 다시 넘긴다. */
function Docs({ state, link, requestQa }: Pick<ViewProps, 'state' | 'link' | 'requestQa'>) {
  const queue = qaItems(state.qa)
  return (
    <ul className="orders" aria-label="문서 폴리싱 현황">
      {DOCS.map(({ name, note, qa }) => {
        const item = queue.find((i) => i.id === qa)!
        return (
          <li key={name}>
            <div>
              <b>{name}</b> <span className="badge done">폴리싱 완료</span> {item.verdict === 'reject' && <span className="badge reject">반려: {item.reason}</span>}
              <small>{note}</small>
            </div>
            <QaRequest item={item} name={name} state={state} link={link} requestQa={requestQa} />
          </li>
        )
      })}
    </ul>
  )
}

const Chances = () => (
  <div className="card">
    <p>자체 추정이며 공식 확률이 아닙니다. 주최 쪽이 낸 값이 아니므로 순서를 정할 때만 참고합니다.</p>
    <ul className="odds" aria-label="자체 추정 입상 확률">
      {ODDS.map(({ name, odds }) => (
        <li key={name}>
          <span>{name}</span>
          <RangeBar label={`${name} 입상 추정 확률`} range={odds} />
          <b>{rangeText(odds)}</b>
        </li>
      ))}
    </ul>
  </div>
)

/** 검수 큐에서 짝이 되는 항목의 지금 상태 */
function QaState({ award, qa, gates }: { award: Award; qa: ViewProps['state']['qa']; /** 확인한 게이트 수도 함께 적는다 */ gates?: boolean }) {
  const item = qaItems(qa).find((i) => i.id === queueId(award))
  if (!item) return <span className="badge">{award.submitted ?? '검수 전'}</span>
  if (item.verdict) return <span className={item.verdict === 'pass' ? 'badge on' : 'badge reject'}>{item.verdict === 'pass' ? '통과' : '반려'}</span>
  return <span className="badge">검수 중{gates && `(게이트 ${gateCount(item)}/${QA_GATES.length})`}</span>
}

const SORTS: [AwardSort, string][] = [['odds', '확률순'], ['due', '마감순'], ['tier', 'Tier순']]

function Portfolio({ qa, contests, sort, onSort }: { qa: ViewProps['state']['qa']; contests: Contest[]; sort: AwardSort; onSort: (sort: AwardSort) => void }) {
  return (
    <section className="card portfolio" aria-label="포트폴리오 수상 기대값">
      <h2>포트폴리오 수상 기대값</h2>
      <p className="award-line">
        <strong>
          {OVERALL.entries}편 동시 제출 시 1편 이상 입상 추정 {rangeText(OVERALL.odds)}
        </strong>
        <span className="badge">{ESTIMATE}</span>
      </p>
      <ul className="tiers" aria-label="Tier 분포">
        {tierMix.map(({ tier, count, odds }) => (
          <li key={tier}>
            <Tier tier={tier} /> {count}편({rangeText(odds)})
          </li>
        ))}
      </ul>
      <Chips label="수상 가능성 정렬" options={SORTS} value={sort} onChange={(id) => onSort(id!)} />
      <ul className="awards" aria-label="수상 가능성 목록">
        {sortAwards(sort).map((a) => (
          <li key={a.id}>
            <b>{a.name}</b>
            <GateBadges gate={gateFor(a.contestId ?? a.id, contests)} label={`${a.name} 승인 게이트`} />
            <Odds name={a.name} award={a}>
              <Tier tier={a.tier} />
            </Odds>
            <small>수상 약점: {a.weak}</small>
            <small>승산 올릴 액션: {a.action}</small>
            <small>
              검수 상태 <QaState award={a} qa={qa} />
            </small>
          </li>
        ))}
      </ul>
    </section>
  )
}

export default function Contests(props: ViewProps) {
  const { state, update, announce, ask, now, instruct } = props
  const [part, setPart] = usePart<PartOf<'contest'>>()
  const [editing, setEditing] = useState<string | null>(null)
  const [sort, setSort] = useState<AwardSort>('odds')
  const saved = state.contests
  const merged = mergeContests(saved)
  const all = sortContests(merged, now)
  const open = all.filter((c) => !contestDone(c, saved.done))
  const done = all.filter((c) => contestDone(c, saved.done))
  const targets: Order[] = [...open.map((c) => ({ name: c.name, at: c.deadline, note: [c.host, c.stage].filter(Boolean).join(' · ') })), ...CANDIDATES.filter((o) => !all.some((c) => c.name === o.name))]
  const ranked = sortContests(targets.map((o) => ({ ...o, deadline: leftOf({ at: o.at! }, now).deadline })), now)

  function close(id: string) {
    setEditing(null)
    focusSoon(`edit-${id}`)
  }

  function save(id: string, values: Omit<Contest, 'id'>) {
    update('contests', { ...saved, items: [...saved.items.filter((c) => c.id !== id), { id, ...values }] })
    close(id)
    announce(`‘${values.name}’ 항목을 저장했습니다.`)
  }

  function remove(c: Contest) {
    ask(`‘${c.name}’ 항목을 삭제할까요?`, () => {
      const without = (list: string[]) => list.filter((id) => id !== c.id)
      update('contests', { items: saved.items.filter((x) => x.id !== c.id), done: without(saved.done), removed: [...without(saved.removed), c.id] })
      focusSoon('edit-new')
      announce(`‘${c.name}’ 항목을 삭제했습니다.`)
    })
  }

  function toggleDone(c: Contest) {
    const finished = contestDone(c, saved.done)
    update('contests', toggleContest(saved, c.id))
    focusSoon(`edit-${finished ? c.id : 'new'}`)
    announce(`‘${c.name}’ 항목을 ${finished ? '진행 중' : '완료'} 목록으로 옮겼습니다.`)
  }

  const item = (c: Contest) => {
    const finished = contestDone(c, saved.done)
    const d = dday(c.deadline, now)
    const award = AWARDS.find((a) => a.contestId === c.id)
    if (editing === c.id)
      return (
        <li key={c.id}>
          <ContestForm contest={c} onSave={(v) => save(c.id, v)} onCancel={() => close(c.id)} />
        </li>
      )
    return (
      <li key={c.id} className={`card contest ${finished ? 'finished' : d.tone}`}>
        <div className="contest-body">
          <h3>{c.name}</h3>
          {c.tags.length > 0 && (
            <ul className="tags" aria-label="태그">
              {c.tags.map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ul>
          )}
        </div>
        <GateBadges gate={gateFor(c.id, all)} label={`${c.name} 승인 게이트`} />
        <div className="contest-actions">
          <label className="check">
            <input type="checkbox" checked={finished} aria-label={`${c.name} 완료`} onChange={() => toggleDone(c)} />
            완료
          </label>
          <button type="button" id={`edit-${c.id}`} aria-label={`${c.name} 수정`} onClick={() => setEditing(c.id)}>수정</button>
          <button type="button" aria-label={`${c.name} 삭제`} onClick={() => remove(c)}>삭제</button>
        </div>
        <div className="contest-blocks">
          <Block
            title="진행상황"
            rows={[
              ['마감까지', <span className={`badge dday ${finished ? 'past' : d.tone}`}>{finished ? '완료' : d.label}</span>],
              ['진행 상태', c.status && <span className="badge">{c.status}</span>],
              ['단계', c.stage],
              ['점수', c.score != null && <><b>{c.score}</b> {c.scoreNote && <small>{c.scoreNote}</small>}</>],
            ]}
          />
          <Block
            title="공모전 정보"
            rows={[
              ['주최', c.host],
              ['분야', c.field],
              ['상금', c.prize],
              ['마감일', <time dateTime={`${c.deadline}+09:00`}>{formatDeadline(c.deadline)}</time>],
            ]}
          />
          <Block title="출전 전략" rows={[['핵심 아이디어', c.idea], ['어떻게 나갈지', c.approach], ['다음 한 걸음', c.nextStep]]} />
          {award && <Block title="수상 가능성" rows={[['Tier', <Tier tier={award.tier} />], ['추정 확률', <Odds name={c.name} award={award} />], ['검수 상태', <QaState award={award} qa={state.qa} gates />]]} />}
        </div>
        {c.memo && <p className="memo">{c.memo}</p>}
      </li>
    )
  }

  return (
    <>
      <div className="head">
        <h2>공모전·전략부</h2>
        <p>무료·온라인 공모전을 최대한 많이 출전합니다. 마감 D-day와 출전 전략을 한 화면에서 봅니다.</p>
        <button type="button" id="edit-new" className="primary"
          onClick={() => {
            setPart(null)
            setEditing(NEW)
          }}
          disabled={editing === NEW}
        >
          새 항목 추가
        </button>
        <UnitStaff id="contest" agents={props.live.agents} kv={props.kv} />
      </div>
      <Report
        id="contest"
        state={state}
        now={now}
        part={part}
        onPart={(next) => {
          setEditing(null) // 파트를 고르면 아래 목록과 편집기가 함께 사라진다.
          setPart(next)
        }}
        panel={
          part === '리서치·스캔' ? (
            <Orders label="출전 후보" items={ranked} now={now} onOrder={({ name }) => instruct({ name, division: 'contest' })} />
          ) : part === '제안서·HWPX' ? (
            <Docs {...props} />
          ) : (
            <Chances />
          )
        }
      />
      {!part && (
        <>
          {!editing && <Portfolio qa={state.qa} contests={merged} sort={sort} onSort={setSort} />}
          <ul className="legend" aria-label="배지 색 기준">
            <li><span className="badge red">D-7 이내</span></li>
            <li><span className="badge yellow">D-14 이내</span></li>
            <li><span className="badge green">여유</span></li>
            <li><span className="badge past">마감 지남</span></li>
          </ul>
          {editing === NEW && <ContestForm onSave={(v) => save(`user-${Date.now()}`, v)} onCancel={() => close(NEW)} />}
          {open.length ? <ul className="contests">{open.map(item)}</ul> : <p className="empty">진행 중인 공모전이 없습니다. ‘새 항목 추가’로 마감을 등록하세요.</p>}
          {done.length > 0 && (
            <details className="done-list">
              <summary>완료한 항목 {done.length}개</summary>
              <ul className="contests">{done.map(item)}</ul>
            </details>
          )}
        </>
      )}
    </>
  )
}
