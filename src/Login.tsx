import { useState, type FormEvent, type ReactNode } from 'react'
import type { ViewProps } from './App'
import { loginLabel } from './kv'

export const LOGIN_NOTE = '한 번 로그인하면 이 브라우저에서 30일 동안 유지돼요. 토큰은 저장하지 않아요'

interface FormProps extends Pick<ViewProps, 'connect'> {
  /** 입력칸의 id */
  id: string
  label: string
  submit?: string
  onLogin: () => void
}
/** CEO 토큰으로 로그인하는 폼. 토큰은 입력칸에서 바로 넘긴다. state나 value 속성에 두면 DOM(outerHTML)에도 남는다. */
export function LoginForm({ id, label, submit = '로그인', connect, onLogin }: FormProps) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const field = event.currentTarget.elements.namedItem('token') as HTMLInputElement
    setBusy(true)
    setError(undefined)
    const failed = await connect(field.value.trim())
    setBusy(false)
    setError(failed)
    if (failed) return field.focus()
    field.value = ''
    onLogin()
  }

  return (
    <form className="login" aria-label={label} onSubmit={send}>
      <label htmlFor={id}>CEO 토큰</label>
      <input id={id} name="token" type="password" autoComplete="off" required aria-describedby={`${id}-hint`} />
      <button type="submit" className="primary" aria-disabled={busy}>{busy ? '로그인 중' : submit}</button>
      <p id={`${id}-hint`} className="note">{LOGIN_NOTE}</p>
      {error && <p className="error" role="alert">{error}</p>}
    </form>
  )
}

/** 로그인한 상태와 로그아웃 버튼 */
export function LoginState({ kv, now, logout, onLogout, children }: Pick<ViewProps, 'kv' | 'now' | 'logout'> & { onLogout: () => void; children?: ReactNode }) {
  const [error, setError] = useState<string>()
  return (
    <div className="login-state">
      <span className="badge on">{loginLabel(kv.expiresAt, now)}</span>
      {children}
      <button
        type="button"
        onClick={async () => {
          const failed = await logout()
          setError(failed)
          if (!failed) onLogout()
        }}
      >
        로그아웃
      </button>
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  )
}
