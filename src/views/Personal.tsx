import { useState } from 'react'
import type { ViewProps } from '../App'
import { copyPlain } from '../handover'
import { isRecord } from '../logic'
import { PERSONAL_FIELDS, badFields } from '../personal'

/** 개인 현황을 넣어야 채워지는 칸에 까닭을 적는다. */
export const PersonalHint = ({ missing, link }: { missing: boolean } & Pick<ViewProps, 'link'>) =>
  missing && (
    <p className="note">
      공개 저장소에 두지 않는 정보라 비어 있습니다. <a className="live" {...link({ tab: 'security' })}>보안실</a>의 ‘개인 현황’에 넣으면 보입니다.
    </p>
  )

/** 개인 현황을 JSON으로 통째로 넣고, 꺼내고, 지운다. */
export function PersonalCard({ state, update, announce, ask, live }: Pick<ViewProps, 'state' | 'update' | 'announce' | 'ask' | 'live'>) {
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  const saved = Object.keys(state.personal ?? {}).length ? state.personal! : undefined

  function save() {
    let value: unknown
    try {
      value = JSON.parse(text)
    } catch {
      return setError('JSON 형식이 아닙니다. 받은 글을 처음부터 끝까지 붙여넣어 주세요.')
    }
    if (!isRecord(value)) return setError('{ } 로 감싼 JSON을 넣어 주세요.')
    const bad = badFields(value)
    if (bad.length) return setError(`읽지 못한 칸이 있어 저장하지 않았습니다: ${bad.join(', ')}`)
    const apply = () => {
      if (!update('personal', value)) return
      setText('')
      announce('개인 현황을 저장했습니다.')
    }
    setError('')
    if (saved) ask('지금 저장된 개인 현황을 붙여넣은 내용으로 모두 바꿀까요?', apply)
    else apply()
  }
  const copy = async () => ((await copyPlain(JSON.stringify(saved, null, 1))) ? announce('개인 현황을 복사했습니다.') : announce('복사하지 못했습니다. 브라우저의 클립보드 권한을 확인해 주세요', true))

  return (
    <section aria-labelledby="personal-title">
      <div className="head">
        <h2 id="personal-title">개인 현황</h2>
        <p>근무 주기, 개인 일정, 지원금, 이직 공고, 키 만료일처럼 공개 저장소에 두지 않는 정보입니다. 비밀번호와 키 값은 넣지 마세요.</p>
      </div>
      <div className="card stack">
        <p>
          <span className={saved ? 'badge on' : 'badge'}>{saved ? `저장됨 · ${PERSONAL_FIELDS.filter((f) => saved[f] !== undefined).length}칸` : '비어 있음'}</span>
        </p>
        <p className="note">
          {live.on ? '실시간 연결 중이라 서버 DB에도 저장되고, 실시간 연결을 켠 다른 기기에서도 보입니다.' : '지금은 이 기기에만 저장됩니다. 개요에서 실시간 연결을 켜면 서버 DB와 다른 기기에도 맞춥니다.'} 로그아웃해도 이 기기에는 남습니다.
        </p>
        <label>
          개인 현황 JSON
          <textarea rows={5} value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} autoComplete="off" aria-describedby="personal-error" />
        </label>
        <p id="personal-error" className="error" role="alert">{error}</p>
        <div className="form-actions">
          <button type="button" className="primary" disabled={!text.trim()} onClick={save}>저장</button>
          {saved && <button type="button" onClick={() => void copy()}>지금 내용 복사</button>}
          {saved && (
            <button type="button" onClick={() => ask(`개인 현황을 지울까요?${live.on ? ' 서버와 다른 기기에서도 지워집니다.' : ''}`, () => update('personal', {}) && announce('개인 현황을 지웠습니다.'))}>
              지우기
            </button>
          )}
        </div>
      </div>
    </section>
  )
}
