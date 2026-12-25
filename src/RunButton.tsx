import { createContext, useContext, useState } from 'react'
import { runnable, type Command } from './commands'
import { focusSoon } from './focus'
import type { Reply } from './kv'
import { External } from './views/Projects'

/** 지시를 Claude 작업으로 시작한다. KV에 연결되지 않았거나 피클 총괄 모드면 null이다. */
export const RunContext = createContext<((command: Command) => Promise<Reply>) | null>(null)

export const RunNote = () =>
  useContext(RunContext) && <p className="note">‘클로드로 실행’을 누르면 지시 내용을 Anthropic에 보내 Claude 작업을 시작해요. Claude 구독 사용량을 쓰고, 결과는 PR로 올라와요</p>

export default function RunButton({ command }: { command: Command }) {
  const start = useContext(RunContext)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const { text, run, done } = command
  const id = `run-${command.id}`
  const label = busy ? '시작하는 중' : '클로드로 실행'

  async function click() {
    if (!start || busy) return
    setBusy(true)
    setError(undefined)
    const { error } = await start(command)
    setBusy(false)
    setError(error)
    // 누른 버튼이 링크로 바뀌면 초점이 사라지므로 이어 준다. 그사이 다른 곳으로 옮겼으면 그대로 둔다.
    if (!error && document.getElementById(id)?.contains(document.activeElement)) focusSoon(id)
  }

  const open = start && !done && runnable(command)
  if (!run && !open && !error) return null
  return (
    <div className="run" id={id} tabIndex={-1}>
      {run ? (
        <External href={run} label={`‘${text}’ Claude 작업 열기`}>Claude 작업 열기</External>
      ) : (
        open && (
          <button type="button" onClick={click} aria-disabled={busy} aria-label={`‘${text}’ ${label}`}>
            {label}
          </button>
        )
      )}
      {error && <span role="alert" className="error">{error}</span>}
    </div>
  )
}
