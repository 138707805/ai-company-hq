import { useId, useState } from 'react'
import type { ViewProps } from './App'
import { api, linkAfter, signedIn } from './kv'
import { kstMinute } from './logic'
import { External } from './views/Projects'
import { AREAS, VOLUNTEER_MAX, callUrl, type VolunteerError, type VolunteerView } from './volunteer'

const ERROR: Record<VolunteerError, string> = {
  key_missing: '공공데이터포털 인증키가 아직 없어 모으지 못했습니다.',
  key: '공공데이터포털이 인증키를 받지 않았습니다. 활용신청 상태를 확인해 주세요.',
  limit: '오늘 쓸 수 있는 조회 횟수를 넘었습니다. 한 시간마다 다시 해 봅니다.',
  api: '자료를 읽지 못했습니다. 한 시간마다 다시 해 봅니다.',
}

/** 이번 주 자원봉사. 화면을 열 때는 부르지 않고 버튼을 눌렀을 때만 읽는다. */
export default function VolunteerCard({ kv, setKv, announce }: Pick<ViewProps, 'kv' | 'setKv' | 'announce'>) {
  const id = useId()
  const [view, setView] = useState<VolunteerView>()
  const [busy, setBusy] = useState(false)

  async function call(body: object | undefined, done: string) {
    if (busy) return
    setBusy(true)
    const { data, error } = await api('volunteer', kv.token, body)
    setBusy(false)
    setKv(linkAfter(error))
    if (!error) setView(data as unknown as VolunteerView)
    announce(error ?? done, Boolean(error))
  }

  return (
    <div className="stack" role="group" aria-labelledby={`${id}-title`}>
      <h3 id={`${id}-title`}>이번 주 자원봉사</h3>
      <p className="note">목요일 오전 9시마다 1365 자원봉사포털의 공개 자료에서 주말에 갈 수 있는 성인 모집을 새것만 {VOLUNTEER_MAX}건까지 모읍니다. 신청은 1365에서 직접 합니다.</p>
      {!view ? (
        <button type="button" disabled={!signedIn(kv) || busy} onClick={() => void call(undefined, '자원봉사를 불러왔습니다')}>
          {signedIn(kv) ? '자원봉사 보기' : '로그인하면 볼 수 있습니다'}
        </button>
      ) : (
        <>
          <label htmlFor={`${id}-area`}>모을 지역</label>
          <select id={`${id}-area`} value={view.area} disabled={busy} onChange={(e) => void call({ area: e.target.value }, e.target.value ? '지역을 정했습니다. 몇 분 안에 모읍니다' : '자원봉사 모으기를 멈췄습니다')}>
            <option value="">모으지 않음</option>
            {AREAS.map(([code, name]) => (
              <option key={code} value={code}>{name}</option>
            ))}
          </select>
          {view.error && <p role="status">{ERROR[view.error]}</p>}
          <p className="note">{view.at ? `마지막으로 모음 ${kstMinute(Date.parse(view.at))}` : '아직 모은 적이 없습니다'}</p>
          {view.at && (
            <ul className="orders" aria-label="모집 중인 자원봉사">
              {view.calls.map((c) => (
                <li key={c.id}>
                  <div>
                    {c.skill && <span className="badge on">실력 활용</span>} <b>{c.title}</b>
                    <small>{[c.org, c.days || '요일은 1365에서 확인', c.hours, c.place].filter(Boolean).join(' · ')}</small>
                    <small>{[`봉사 ${c.begin}~${c.end}`, `모집 마감 ${c.close}`, c.want !== null && `모집 ${c.want}명`, c.applied !== null && `신청 ${c.applied}명`].filter(Boolean).join(' · ')}</small>
                  </div>
                  <External href={callUrl(c.id)} label={`${c.title} 1365에서 보기`}>1365에서 보기</External>
                </li>
              ))}
              {!view.calls.length && <li>이번 주에는 새 모집이 없습니다</li>}
            </ul>
          )}
        </>
      )}
    </div>
  )
}
