import { useId, useState, type FormEvent } from 'react'
import type { ViewProps } from './App'
import { UNITS, type UnitId } from './data'
import { DUTY_MAX, type DutyView } from './duties'
import { api, linkAfter, signedIn } from './kv'
import { kstMinute } from './logic'

const STATUS: Record<string, string> = { queued: '대기', running: '진행 중', done: '완료', blocked: '보류', cancelled: '취소', rejected: '거절' }

/** 되풀이할 일의 목록, 추가, 전체 스위치. 화면을 열 때는 부르지 않고 버튼을 눌렀을 때만 읽는다. */
export default function DutiesCard({ kv, setKv, announce }: Pick<ViewProps, 'kv' | 'setKv' | 'announce'>) {
  const id = useId()
  const [view, setView] = useState<DutyView>()
  const [busy, setBusy] = useState(false)
  const [text, setText] = useState('')
  const [hour, setHour] = useState(9)
  const [division, setDivision] = useState<UnitId | ''>('')

  async function call(body: object | undefined, done: string) {
    if (busy) return false
    setBusy(true)
    const { data, error } = await api('duties', kv.token, body)
    setBusy(false)
    setKv(linkAfter(error))
    const refused = typeof data?.refused === 'string' ? data.refused : error
    if (refused) announce(refused, true)
    else {
      setView(data as unknown as DutyView)
      announce(done)
    }
    return !refused
  }

  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (text.trim() && (await call({ add: { text, hour, division: division || null } }, '되풀이할 일을 더했습니다'))) setText('')
  }

  return (
    <div className="stack" role="group" aria-labelledby={`${id}-title`}>
      <h3 id={`${id}-title`}>부서가 스스로 시작하는 일</h3>
      <p className="note">정한 시각이 되면 화면을 보지 않아도 지시를 만들어 클로드 듀엣에게 맡깁니다. 하루 {DUTY_MAX}건까지이고, 앞 지시가 끝나야 다음 것을 만듭니다. 돈·전화·삭제·승인·개인정보에 관한 일은 등록할 수 없습니다.</p>
      {!view ? (
        <button type="button" disabled={!signedIn(kv) || busy} onClick={() => void call(undefined, '되풀이할 일을 불러왔습니다')}>
          {signedIn(kv) ? '되풀이할 일 보기' : '로그인하면 볼 수 있습니다'}
        </button>
      ) : (
        <>
          <p>
            <span className={view.on ? 'badge on' : 'badge'}>{view.on ? '켜짐' : '꺼짐'}</span>{' '}
            {view.last ? `마지막으로 깨어남 ${kstMinute(Date.parse(view.last.at))} · 시작한 지시 ${view.last.started}건` : '아직 스스로 깨어난 적이 없습니다'}
          </p>
          <button type="button" disabled={busy} onClick={() => void call({ on: !view.on }, view.on ? '스스로 시작하기를 껐습니다' : '스스로 시작하기를 켰습니다')}>
            {view.on ? '모두 끄기' : '다시 켜기'}
          </button>
          <ul className="orders" aria-label="되풀이할 일">
            {view.duties.map((d) => (
              <li key={d.id}>
                <div>
                  <b>매일 {d.hour}시</b> {d.text}
                  <small>
                    {UNITS.find((u) => u.id === d.division)?.name ?? '총괄 비서실'} · {d.status ? `최근 지시 ${STATUS[d.status] ?? d.status}` : '아직 시작 전'}
                  </small>
                </div>
                <button type="button" disabled={busy} aria-label={`${d.text} 빼기`} onClick={() => void call({ remove: d.id }, '되풀이할 일에서 뺐습니다')}>
                  빼기
                </button>
              </li>
            ))}
            {!view.duties.length && <li>아직 없습니다</li>}
          </ul>
          {view.duties.length < DUTY_MAX && (
            <form className="stack" onSubmit={(e) => void add(e)}>
              <label htmlFor={`${id}-text`}>매일 시킬 일</label>
              <textarea id={`${id}-text`} rows={3} maxLength={500} value={text} onChange={(e) => setText(e.target.value)} />
              <label htmlFor={`${id}-hour`}>시작할 시각</label>
              <select id={`${id}-hour`} value={hour} onChange={(e) => setHour(Number(e.target.value))}>
                {Array.from({ length: 24 }, (_, h) => (
                  <option key={h} value={h}>{h}시</option>
                ))}
              </select>
              <label htmlFor={`${id}-division`}>맡을 부서</label>
              <select id={`${id}-division`} value={division} onChange={(e) => setDivision(e.target.value as UnitId | '')}>
                <option value="">총괄 비서실</option>
                {UNITS.map((u) => (
                  <option key={u.id} value={u.id}>{u.name}</option>
                ))}
              </select>
              <button type="submit" className="primary" disabled={busy || !text.trim()}>
                더하기
              </button>
            </form>
          )}
        </>
      )}
    </div>
  )
}
