import type { FormEvent } from 'react'
import type { ViewProps } from '../App'
import { ACCOUNTS, isDate, isHttps, type AccountCheck, type AccountId } from '../accounts'
import { APPS_CHECKED, MORE_APPS } from '../data'
import { focusSoon } from '../focus'
import { cleanText, kstDate } from '../logic'
import { External } from './Projects'
import { Left } from './Unit'

const CHECKS = [['mfa', '2단계 인증 켜짐'], ['apps', '연결된 앱 확인']] as const

/** 계정마다 직접 확인한 날과 키 만료일을 적는다. */
export function AccountChecks({ state, update, now }: Pick<ViewProps, 'state' | 'update' | 'now'>) {
  const accounts = state.accounts ?? {}
  const set = (id: AccountId, key: keyof AccountCheck, date?: string) => update('accounts', { ...accounts, [id]: { ...accounts[id], [key]: date } })
  return (
    <>
      <div className="head">
        <h2 id="accounts-title">계정 점검표</h2>
        <p>각 서비스에서 직접 확인한 뒤 표시합니다. 이 앱은 계정에 연결하지 않고, 적은 내용은 이 브라우저에만 남습니다.</p>
      </div>
      <div className="apps">
        {ACCOUNTS.map(({ id, name }) => {
          const saved = accounts[id] ?? {}
          return (
            <article key={id} className="card stack account" aria-label={`${name} 계정`}>
              <h3>{name}</h3>
              {CHECKS.map(([key, label]) => (
                <label key={key} className="check">
                  <input type="checkbox" checked={!!saved[key]} onChange={(e) => set(id, key, e.target.checked ? kstDate(now) : undefined)} />
                  <span>
                    {label} {saved[key] && <small><time>{saved[key]}</time> 확인</small>}
                  </span>
                </label>
              ))}
              <label>
                <span>키 만료일 {saved.key && <Left at={saved.key} now={now} />}</span>
                <input type="date" max="2099-12-31" value={saved.key ?? ''} onChange={({ target }) => set(id, 'key', isDate(target.value) ? target.value : undefined)} />
              </label>
            </article>
          )
        })}
      </div>
    </>
  )
}

/** 아래 대시보드에 없는 앱. 직접 추가한 앱에는 지시 버튼을 두지 않는다. 지시로 남기면 이름이 서버로 갈 수 있다. */
export function MoreApps({ state, update, ask, announce, instruct }: Pick<ViewProps, 'state' | 'update' | 'ask' | 'announce' | 'instruct'>) {
  const own = state.ownApps ?? []
  function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const data = new FormData(form)
    const name = cleanText(data.get('name'), 60)
    const url = cleanText(data.get('url'), 300)
    if (!name || (url && !isHttps(url))) return
    if (!update('ownApps', [...own, { id: crypto.randomUUID(), name, ...(url && { url }) }])) return
    form.reset()
    announce(`‘${name}’ 앱을 추가했습니다.`)
  }
  return (
    <section aria-labelledby="more-apps-title">
      <div className="head">
        <h2 id="more-apps-title">관리자 앱 목록</h2>
        <p>
          아래 대시보드에 없는 앱입니다. <time dateTime={APPS_CHECKED}>{APPS_CHECKED}</time>에 공개인 저장소만 미리 적었고, 비공개 앱은 직접 추가합니다.
        </p>
      </div>
      <ul className="orders more-apps" aria-label="관리자 앱">
        {MORE_APPS.map(({ name, note, repo }) => (
          <li key={name}>
            <div>
              <b>{name}</b> <span className="badge">공개</span>
              {note && <small>{note}</small>}
            </div>
            <External href={repo} label={`${name} GitHub`}>GitHub</External>
            <button type="button" aria-label={`${name} 지시`} aria-haspopup="dialog" onClick={() => instruct({ name, division: 'security' })}>
              지시
            </button>
          </li>
        ))}
        {own.map(({ id, name, url }) => (
          <li key={id}>
            <div>
              <b>{name}</b> <span className="badge">직접 추가</span>
            </div>
            {url && <External href={url} label={name}>열기</External>}
            <button
              type="button"
              aria-label={`${name} 삭제`}
              onClick={() =>
                ask(`‘${name}’ 앱을 목록에서 지울까요?`, () => {
                  if (update('ownApps', own.filter((a) => a.id !== id))) announce(`‘${name}’ 앱을 지웠습니다.`)
                  focusSoon('own-app-name')
                })
              }
            >
              삭제
            </button>
          </li>
        ))}
      </ul>
      <form className="card contest-form own-app" onSubmit={add} aria-label="앱 직접 추가">
        <label>
          앱 이름
          <input id="own-app-name" name="name" required maxLength={60} pattern=".*\S.*" title="공백이 아닌 글자를 넣어 주세요" autoComplete="off" aria-describedby="own-app-hint" />
        </label>
        <label>
          주소(선택)
          <input name="url" type="url" maxLength={300} pattern="https://.+" title="https://로 시작하는 주소를 넣어 주세요" placeholder="https://" autoComplete="off" />
        </label>
        <button type="submit">추가</button>
        <small id="own-app-hint">이 브라우저에만 저장하고, 서버로 보내거나 JSON 파일로 내보내지 않습니다. 비밀번호나 키는 적지 마세요.</small>
      </form>
    </section>
  )
}
