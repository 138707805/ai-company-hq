import { useState, type FormEvent } from 'react'
import type { ViewProps } from '../App'
import { CONTEST_TAGS, type Contest, type ContestTag } from '../data'
import { focusSoon } from '../focus'
import { dday, formatDeadline, isDeadline, mergeContests, sortContests, toggle } from '../logic'
import { useBackClose } from '../navigation'

const NEW = 'new'

function ContestForm({ contest, onSave, onCancel }: { contest?: Contest; onSave: (c: Omit<Contest, 'id'>) => void; onCancel: () => void }) {
  useBackClose(onCancel)
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const name = String(form.get('name')).trim()
    const deadline = form.get('deadline')
    if (!name || !isDeadline(deadline)) return
    onSave({ name, deadline, tags: form.getAll('tags') as ContestTag[], memo: String(form.get('memo')).trim() })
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

export default function Contests({ state, update, announce, ask, now }: ViewProps) {
  const [editing, setEditing] = useState<string | null>(null)
  const saved = state.contests
  const all = sortContests(mergeContests(saved), now)
  const open = all.filter((c) => !saved.done.includes(c.id))
  const done = all.filter((c) => saved.done.includes(c.id))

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
    const finished = saved.done.includes(c.id)
    update('contests', { ...saved, done: toggle(saved.done, c.id) })
    focusSoon(`edit-${finished ? c.id : 'new'}`)
    announce(`‘${c.name}’ 항목을 ${finished ? '진행 중' : '완료'} 목록으로 옮겼습니다.`)
  }

  const item = (c: Contest) => {
    const finished = saved.done.includes(c.id)
    const d = dday(c.deadline, now)
    if (editing === c.id)
      return (
        <li key={c.id}>
          <ContestForm contest={c} onSave={(v) => save(c.id, v)} onCancel={() => close(c.id)} />
        </li>
      )
    return (
      <li key={c.id} className={`card contest ${finished ? 'finished' : d.tone}`}>
        <span className={`badge ${finished ? 'past' : d.tone}`}>{finished ? '완료' : d.label}</span>
        <div className="contest-body">
          <h3>{c.name}</h3>
          <p>
            <time dateTime={`${c.deadline}+09:00`}>{formatDeadline(c.deadline)}</time> 마감
          </p>
          {c.tags.length > 0 && (
            <ul className="tags" aria-label="태그">
              {c.tags.map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ul>
          )}
          {c.memo && <p className="memo">{c.memo}</p>}
        </div>
        <div className="contest-actions">
          <label className="check">
            <input type="checkbox" checked={finished} aria-label={`${c.name} 완료`} onChange={() => toggleDone(c)} />
            완료
          </label>
          <button type="button" id={`edit-${c.id}`} aria-label={`${c.name} 수정`} onClick={() => setEditing(c.id)}>수정</button>
          <button type="button" aria-label={`${c.name} 삭제`} onClick={() => remove(c)}>삭제</button>
        </div>
      </li>
    )
  }

  return (
    <>
      <div className="head">
        <h2>공모전 D-day</h2>
        <p>마감이 가까운 순서로 정렬합니다. 날짜는 한국 시간 기준입니다.</p>
        <button type="button" id="edit-new" className="primary" onClick={() => setEditing(NEW)} disabled={editing === NEW}>
          새 항목 추가
        </button>
      </div>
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
  )
}
