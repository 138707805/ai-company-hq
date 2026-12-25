import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import type { ViewProps } from './App'
import { addCommand, copyText, divisionName, removeCommand, screenCommand, toggleCommand, type Command, type ScreenCommand } from './commands'
import { focusSoon } from './focus'
import Icon from './Icon'
import { kstMinute } from './logic'
import Modal from './Modal'
import { Chips } from './views/Projects'

// TypeScript의 DOM 타입에는 생성자가 없어 쓰는 만큼만 적는다.
interface Recognition {
  lang: string
  interimResults: boolean
  continuous: boolean
  onresult: ((e: { results: ArrayLike<{ isFinal: boolean; 0: { transcript: string; confidence?: number } }> }) => void) | null
  onerror: ((e: { error: string }) => void) | null
  onend: (() => void) | null
  start(): void
  abort(): void
}
type SpeechWindow = { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition }

const DENIED = '마이크 권한이 꺼져 있어요. 브라우저 설정에서 허용하거나 아래에 입력해 주세요.'
const SPEECH_ERRORS: Record<string, string> = {
  'not-allowed': DENIED,
  'service-not-allowed': DENIED,
  'no-speech': '말소리가 들리지 않았어요. 다시 눌러 말해 주세요.',
  'audio-capture': '마이크를 찾지 못했어요. 연결을 확인하거나 아래에 입력해 주세요.',
  network: '브라우저의 음성인식에 연결하지 못했어요. 아래에 입력해 주세요.',
}
const MIC = 'M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM6 11a6 6 0 0 0 12 0M12 17v4M9 21h6'
const STOP = 'M7 7h10v10H7z'
const CLOSE = 'M6 6l12 12M18 6L6 18'

interface Props {
  log: Command[]
  save: (log: Command[]) => boolean
  run: (command: ScreenCommand) => void
  ask: ViewProps['ask']
  onClose: () => void
}

export default function CommandPanel({ log, save, run, ask, onClose }: Props) {
  const [text, setText] = useState('')
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null)
  const [listening, setListening] = useState(false)
  const [scope, setScope] = useState<'open' | 'all'>('open')
  const input = useRef<HTMLInputElement>(null)
  const { SpeechRecognition, webkitSpeechRecognition } = window as SpeechWindow
  const Speech = SpeechRecognition ?? webkitSpeechRecognition
  const chosen = scope === 'all' ? log : log.filter((c) => !c.done)

  useLayoutEffect(() => input.current!.focus(), [])

  function execute(said: string) {
    if (!said.trim()) return
    const command = screenCommand(said)
    if (command) return run(command)
    const next = addCommand(log, said, Date.now())
    const saved = save(next)
    setText('')
    setMessage(
      saved
        ? { text: `업무 지시로 저장했어요 · ${divisionName(next.at(-1)!.division)}` }
        : { text: '브라우저에 저장하지 못했어요. 새로고침하면 사라지니 먼저 복사해 두세요.', error: true },
    )
  }

  const onFinal = useEffectEvent((said: string) => {
    setListening(false)
    execute(said)
  })

  useEffect(() => {
    if (!listening || !Speech) return
    const recognition = new Speech()
    recognition.lang = 'ko-KR'
    recognition.interimResults = true
    recognition.continuous = false
    let said = ''
    let final = false
    const finish = () => {
      recognition.onresult = recognition.onend = null // 최종 결과가 겹쳐 와도 한 번만 실행한다.
      onFinal(said)
    }
    recognition.onresult = (e) => {
      const results = Array.from(e.results)
      const last = results.at(-1)!
      said = results.map((r) => r[0].transcript).join('')
      final = last.isFinal
      setText(said)
      // 안드로이드 Chrome은 중간 결과도 confidence가 0인 최종 결과로 보내므로, 그때는 인식이 끝난 뒤 실행한다.
      if (final && last[0].confidence !== 0) finish()
    }
    recognition.onerror = (e) => setMessage({ text: SPEECH_ERRORS[e.error] ?? '음성을 알아듣지 못했어요. 다시 누르거나 아래에 입력해 주세요.', error: true })
    recognition.onend = () => (final ? finish() : setListening(false))
    recognition.start()
    // 중지를 누르거나 명령창을 닫으면 마이크를 바로 놓는다. 그때까지 들은 글자는 입력칸에 남는다.
    return () => {
      recognition.onresult = recognition.onerror = recognition.onend = null
      recognition.abort()
    }
  }, [listening])

  function submit(event: FormEvent) {
    event.preventDefault()
    setListening(false)
    execute(text)
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(copyText(chosen))
      setMessage({ text: `복사됨: 업무 지시 ${chosen.length}건. 비서 채팅에 붙여넣으세요.` })
    } catch {
      setMessage({ text: '복사하지 못했어요. 브라우저의 클립보드 권한을 확인해 주세요.', error: true })
    }
  }

  const remove = (c: Command) =>
    ask(`‘${c.text}’ 지시를 삭제할까요?`, () => {
      save(removeCommand(log, c.id))
      setMessage({ text: '지시를 삭제했어요.' })
      focusSoon('command-log')
    })

  return (
    <Modal className="command" labelledBy="command-title" onClose={onClose}>
      <div className="command-head">
        <h2 id="command-title">CEO 명령창</h2>
        <button type="button" onClick={onClose} aria-label="명령창 닫기">
          <Icon d={CLOSE} />
        </button>
      </div>

      {Speech ? (
        <div className="mic">
          <button
            type="button"
            onClick={() => {
              setMessage(null)
              if (!listening) setText('')
              setListening(!listening)
            }}
          >
            <Icon d={listening ? STOP : MIC} />
            {listening ? '중지' : '말하기'}
          </button>
          <small>음성은 브라우저 제조사의 서버에서 글자로 바뀔 수 있어요.</small>
        </div>
      ) : (
        <p className="mic">이 브라우저는 음성인식을 지원하지 않아요. 아래에 입력해 주세요</p>
      )}

      <form className="command-form" onSubmit={submit}>
        <label htmlFor="command-input">화면 명령 또는 업무 지시</label>
        <input id="command-input" ref={input} value={text} onChange={(e) => setText(e.target.value)} maxLength={300} autoComplete="off" enterKeyHint="go" placeholder="예: 프로젝트 열어, 승인 대기, 다크모드" />
        <button type="submit" className="primary">실행</button>
      </form>
      <p className={message?.error ? 'command-status error' : 'command-status'} role="status">
        {listening ? (
          <>
            <i className="dot" /> 듣고 있어요
          </>
        ) : (
          message?.text
        )}
      </p>

      <section aria-labelledby="command-log">
        <h3 id="command-log" tabIndex={-1}>
          업무 지시 <span>{log.length}</span>
        </h3>
        <p className="note">정적 웹앱이라 이 앱에 남긴 업무 지시는 ‘복사’ 버튼으로 비서 채팅에 붙여넣으면 실행돼요</p>
        <div className="copy">
          <Chips label="복사 범위" value={scope} onChange={(v) => setScope(v ?? 'open')} options={[['open', '미완료'], ['all', '전체']]} />
          <button type="button" onClick={copy} disabled={!chosen.length}>비서 채팅용 복사</button>
        </div>
        <ul className="command-log">
          {log.toReversed().map((c) => (
            <li key={c.id}>
              <label className="check">
                <input type="checkbox" checked={c.done} aria-label={`‘${c.text}’ 완료`} onChange={() => save(toggleCommand(log, c.id))} />
                <span>{c.text}</span>
              </label>
              <button type="button" aria-label={`‘${c.text}’ 삭제`} onClick={() => remove(c)}>삭제</button>
              <p>
                <time dateTime={c.at}>{kstMinute(Date.parse(c.at))} KST</time> <span className="badge">{divisionName(c.division)}</span>
              </p>
            </li>
          ))}
        </ul>
        {!log.length && <p className="empty">아직 남긴 업무 지시가 없어요.</p>}
      </section>
    </Modal>
  )
}
