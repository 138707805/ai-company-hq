import type { FormEvent } from 'react'
import type { ViewProps } from '../App'
import { ACCOUNTS, isDate, ownApp, parseApps, type AccountCheck, type AccountId } from '../accounts'
import { MORE_APPS } from '../data'
import { focusSoon } from '../focus'
import { kstDate } from '../logic'
import { CARRIED } from '../ops'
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

/** 아래 대시보드에 없는 앱과 관리자 페이지. 직접 추가한 앱에는 지시 버튼을 두지 않는다. 지시로 남기면 이름이 KV와 AI에게 갈 수 있다. */
export function MoreApps({ state, update, ask, announce, instruct, now }: Pick<ViewProps, 'state' | 'update' | 'ask' | 'announce' | 'instruct' | 'now'>) {
  const own = state.ownApps ?? []
  function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const data = new FormData(form)
    const app = ownApp(data.get('name'), data.get('url'), data.get('admin'))
    if (!app || !update('ownApps', [...own, app])) return
    form.reset()
    announce(`‘${app.name}’ 앱을 추가했습니다.`)
  }
  function addAll(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const apps = parseApps(String(new FormData(form).get('list')))
    const bad = apps.indexOf(null)
    if (bad >= 0) return announce(`${bad + 1}번째 줄을 읽지 못해 아무것도 넣지 않았습니다. ‘이름 | 앱 주소 | 관리자 주소’로 적고, 주소는 https://로 시작해야 합니다.`, true)
    const fresh = apps.flatMap((a, i) => (a && ![...own, ...apps.slice(0, i)].some((b) => b?.name === a.name) ? [a] : []))
    if (fresh.length && !update('ownApps', [...own, ...fresh])) return
    form.reset()
    announce(`앱 ${fresh.length}개를 넣었습니다.${fresh.length < apps.length ? ` 이름이 이미 있는 ${apps.length - fresh.length}개는 건너뛰었습니다.` : ''}`)
  }
  const lock = (id: string, locked?: string) => update('ownApps', own.map((a) => (a.id === id ? { ...a, locked } : a)))
  return (
    <section aria-labelledby="more-apps-title">
      <div className="head">
        <h2 id="more-apps-title">관리자 앱 목록</h2>
        <p>
          아래 대시보드에 없는 앱과 관리자 사이트입니다. <time dateTime={CARRIED}>{CARRIED}</time>에 공개인 저장소만 미리 적었습니다. 비공개 앱과 관리자 주소는 이 화면의 코드가 공개라 적어 두지 않으니 직접 추가합니다.
        </p>
      </div>
      <ul className="orders more-apps" aria-label="관리자 앱">
        {MORE_APPS.map(({ name, note, repo }) => (
          <li key={name}>
            <div>
              <b>{name}</b> <span className="badge">공개</span> <span className="badge">보안 미확인</span>
              {note && <small>{note}</small>}
            </div>
            <External href={repo} label={`${name} GitHub`}>GitHub</External>
            <button type="button" aria-label={`${name} 지시`} aria-haspopup="dialog" onClick={() => instruct({ name, division: 'security' })}>
              지시
            </button>
          </li>
        ))}
        {own.map(({ id, name, url, admin, locked }) => (
          <li key={id}>
            <div>
              <b>{name}</b> <span className="badge">직접 추가</span> <span className={locked ? 'badge on' : 'badge'}>{locked ? '로그인 잠금 확인' : '보안 미확인'}</span>
              {admin && (
                <label className="check">
                  <input type="checkbox" checked={!!locked} aria-label={`${name} 로그인 잠금 확인`} onChange={(e) => lock(id, e.target.checked ? kstDate(now) : undefined)} />
                  <span>로그인 없이는 관리자 화면이 안 열림 {locked && <small><time>{locked}</time> 확인</small>}</span>
                </label>
              )}
            </div>
            {url && <External href={url} label={name}>열기</External>}
            {admin && <External href={admin} label={`${name} 관리자`}>관리자</External>}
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
      <div className="card own-app">
        <form className="contest-form" onSubmit={add} aria-label="앱 직접 추가">
          <label>
            앱 이름
            <input id="own-app-name" name="name" required maxLength={60} pattern=".*\S.*" title="공백이 아닌 글자를 넣어 주세요" autoComplete="off" aria-describedby="own-app-hint" />
          </label>
          <label>
            주소(선택)
            <input name="url" type="url" maxLength={300} pattern="https://.+" title="https://로 시작하는 주소를 넣어 주세요" placeholder="https://" autoComplete="off" />
          </label>
          <label>
            관리자 주소(선택)
            <input name="admin" type="url" maxLength={300} pattern="https://.+" title="https://로 시작하는 주소를 넣어 주세요" placeholder="https://" autoComplete="off" />
          </label>
          <button type="submit">추가</button>
        </form>
        <details>
          <summary>여러 개 한꺼번에 넣기</summary>
          <form className="contest-form" onSubmit={addAll} aria-label="앱 여러 개 추가">
            <label>
              한 줄에 하나씩
              <textarea name="list" required rows={5} placeholder="이름 | 앱 주소 | 관리자 주소" autoComplete="off" />
            </label>
            <button type="submit">모두 추가</button>
          </form>
        </details>
        <small id="own-app-hint">내보낸 JSON 파일에 넣지 않고 AI에게도 보내지 않습니다. 개요에서 실시간 연결을 켜면 서버 DB에도 저장해, CEO 토큰을 넣은 기기에서만 함께 보입니다. 비밀번호나 키는 적지 마세요.</small>
      </div>
    </section>
  )
}
