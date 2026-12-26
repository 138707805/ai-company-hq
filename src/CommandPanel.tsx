import { Fragment, useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { TASK_AIS, aiName, type TaskAi } from './agents'
import type { ViewProps } from './App'
import { addCommand, assign, assignee, copyText, divisionName, linkCommand, removeCommand, screenCommand, toggleCommand, toolOf, type Command, type ScreenCommand, type Target } from './commands'
import { isRemoteId, matchCommands, remoteCommands, statusOf } from './commandStatus'
import { focusSoon } from './focus'
import Icon from './Icon'
import { assistOf, type Assist, type Reply } from './kv'
import { kstMinute, toggle } from './logic'
import { DISPATCH_TITLE } from './dispatch'
import Modal from './Modal'
import { loadState } from './storage'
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

interface Props {
  log: Command[]
  save: (log: Command[]) => boolean
  run: (command: ScreenCommand) => void
  ask: ViewProps['ask']
  /** [지시]로 열었으면 그 대상 */
  target?: Target
  acting?: boolean
  /** KV에 연결됐을 때만 있다. */
  send?: (body: object) => Promise<Reply>
  /** 서버의 명령 기록을 읽는다. 토큰을 넣고 KV에 연결했을 때만 있다. */
  load?: () => Promise<Reply>
  link: ViewProps['link']
  onClose: () => void
}

function StatusBadge({ status }: { status: string }) {
  const { label, tone } = statusOf(status)
  return <span className={`badge ${tone}`} role="img" aria-label={`처리 상태: ${label}`}>{label}</span>
}

export default function CommandPanel({ log, save, run, ask, target, acting, send, load, link, onClose }: Props) {
  const prefix = target ? (target.text ?? `[${target.name}] `) : ''
  const [text, setText] = useState(prefix)
  const [message, setMessage] = useState<{ text: string; error?: boolean; assist?: Assist } | null>(null)
  const [listening, setListening] = useState(false)
  const [ai, setAi] = useState<TaskAi[]>([])
  const [scope, setScope] = useState<'open' | 'all'>('open')
  const [remote, setRemote] = useState(() => remoteCommands([]))
  const turn = useRef(0)
  const queued = [...remote.values()].filter((r) => r.status === 'queued').length
  const input = useRef<HTMLInputElement>(null)
  const { SpeechRecognition, webkitSpeechRecognition } = window as SpeechWindow
  const Speech = SpeechRecognition ?? webkitSpeechRecognition
  const table = link({ tab: 'org' })
  const chosen = scope === 'all' ? log : log.filter((c) => !c.done)

  const command = target ? null : screenCommand(text) // 대상을 정하고 연 창에서는 모두 업무 지시로 본다.
  const { division, tool } = assign(text)
  const { matched, rest } = matchCommands(log, load ? remote : remoteCommands([]))
  const rows = [...log.map((c) => ({ at: c.at, c, r: matched.get(c.id) })), ...rest.map((r) => ({ at: r.at, c: undefined, r }))].sort((a, b) => Date.parse(a.at) - Date.parse(b.at)).toReversed()

  useLayoutEffect(() => {
    input.current!.focus()
    input.current!.setSelectionRange(prefix.length, prefix.length)
  }, [])

  /** 서버의 처리 상태를 다시 읽는다. 실패하면 보던 상태를 그대로 두고, 늦게 온 예전 답은 버린다. */
  async function refresh() {
    if (!load) return
    const mine = ++turn.current
    const { data } = await load()
    if (Array.isArray(data?.commands) && mine === turn.current) setRemote(remoteCommands(data.commands))
  }
  const onOpen = useEffectEvent(refresh)
  useEffect(() => void onOpen(), [])

  async function execute(said: string) {
    if (!said.trim() || (!target?.text && said.trim() === prefix.trim())) return // 미리 채운 글은 그대로 보내도 뜻이 통한다.
    const command = target ? null : screenCommand(said)
    if (command) return run(command)
    const next = addCommand(log, said, Date.now(), target, ai)
    const added = next.at(-1)!
    const saved = save(next)
    const result = saved ? `업무 지시로 저장했어요 · ${assignee(added)}` : '브라우저에 저장하지 못했어요. 새로고침하면 사라지니 먼저 복사해 두세요.'
    setText(target?.text ? '' : prefix) // 같은 글이 두 번 저장되지 않게 한다.
    setMessage({ text: result, error: !saved })
    if (!send) return
    const { data, error } = await send({ action: 'instruct', projectId: added.projectId, name: target?.name, text: added.text, division: added.division, tool: added.tool })
    setMessage({ text: `${result} · ${error ? `KV에는 기록하지 못했어요. ${error}` : 'KV에도 기록했어요'}`, error: !saved || Boolean(error), assist: assistOf(data) })
    if (!data) return
    if (saved && data.id && isRemoteId(data.id)) {
      const { commands = [] } = loadState().state // 기다리는 동안 지우거나 다른 기기에서 받은 지시를 되돌리지 않게 저장된 것을 다시 읽는다.
      if (commands.some((c) => c.id === added.id)) save(linkCommand(commands, added.id, data.id))
    }
    refresh()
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
      said = prefix + results.map((r) => r[0].transcript).join('')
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
          <Icon name="close" />
        </button>
      </div>

      {Speech ? (
        <div className="mic">
          <button
            type="button"
            onClick={() => {
              setMessage(null)
              if (!listening) setText(prefix)
              setListening(!listening)
            }}
          >
            <Icon name={listening ? 'stop' : 'mic'} />
            {listening ? '중지' : '말하기'}
          </button>
          <small>음성은 브라우저 제조사의 서버에서 글자로 바뀔 수 있어요.</small>
        </div>
      ) : (
        <p className="mic">이 브라우저는 음성인식을 지원하지 않아요. 아래에 입력해 주세요</p>
      )}

      {acting && <p className="acting-note">권한대행 모드 ON. 돈·전화·외부 발송·계정 삭제·소속 승인 제출은 보류됩니다</p>}
      {target && (
        <p className="target">
          대상 <b>{`${target.name} · ${assignee(target)}`}</b>
        </p>
      )}
      <form className="command-form" onSubmit={submit}>
        <label htmlFor="command-input">화면 명령 또는 업무 지시</label>
        <input id="command-input" ref={input} value={text} onChange={(e) => setText(e.target.value)} maxLength={300} autoComplete="off" enterKeyHint="go" placeholder="예: 프로젝트 열어, 승인 대기, 다크모드" aria-describedby="command-assign" />
        <button type="submit" className="primary">실행</button>
      </form>
      <p id="command-assign" className="assign">
        {!target && text.trim() && (command ? '화면 명령입니다. 바로 실행합니다' : `담당: ${divisionName(division)} · 도구: ${tool ?? '비서실이 정합니다'}`)}
      </p>
      <p className="assign-basis">
        분류 기준:{' '}
        <a
          className="live"
          href={table.href}
          onClick={(e) => {
            table.onClick(e)
            onClose()
          }}
        >
          {DISPATCH_TITLE}
        </a>
      </p>
      <fieldset className="command-ai">
        <legend>맡길 AI</legend>
        {TASK_AIS.map((a) => (
          <label key={a.id} className="check">
            <input type="checkbox" checked={ai.includes(a.id)} onChange={() => setAi(toggle(ai, a.id) as TaskAi[])} />
            <span>{a.name}</span>
          </label>
        ))}
        <p className="note">고르지 않으면 총괄 비서실이 맡고, 여럿을 고르면 결과를 나란히 받아요. AI가 직접 가져가는 것은 개요의 실시간 현황에서 연결했을 때뿐이에요. Gemini는 공개 자료 조사만 맡고, 거기서 ‘Gemini에 보내기’를 눌러야 구글로 가요.</p>
      </fieldset>
      <p className={message?.error ? 'command-status error' : 'command-status'} role="status">
        {listening ? (
          <>
            <i className="dot" /> 듣고 있어요
          </>
        ) : (
          message?.text
        )}
        {!listening && message?.assist && (
          <span className="assist">
            {message.assist.text}
            <small>{message.assist.by}</small>
          </span>
        )}
      </p>

      <section aria-labelledby="command-log">
        <h3 id="command-log" tabIndex={-1}>
          업무 지시 <span>{rows.length}</span>
        </h3>
        <p className="note">{send ? 'KV에 연결돼 있어 새 업무 지시는 서버의 명령 기록에도 남아요. ' : ''}{load ? '15분 이내 자동 수거 · 대기/진행/완료 상태가 여기에 반영됩니다' : '정적 웹앱이라 이 앱에 남긴 업무 지시는 ‘복사’ 버튼으로 비서 채팅에 붙여넣으면 실행돼요'}</p>
        {load && <p className="note">대기 {queued}건 · 피클이 15분 넘게 멈추면 개요의 ‘서버 자동 대행 1회 실행’으로 무료 AI의 초안 메모를 받을 수 있어요</p>}
        <div className="copy">
          <Chips label="복사 범위" value={scope} onChange={(v) => setScope(v ?? 'open')} options={[['open', '미완료'], ['all', '전체']]} />
          <button type="button" onClick={copy} disabled={!chosen.length}>비서 채팅용 복사</button>
          {load && <button type="button" onClick={refresh}>상태 새로고침</button>}
        </div>
        <ul className="command-log">
          {rows.map(({ at, c, r }) => (
            <li key={c?.id ?? r?.id}>
              {c ? (
                <>
                  <label className="check">
                    <input type="checkbox" checked={c.done} aria-label={`‘${c.text}’ 완료`} onChange={() => save(toggleCommand(log, c.id))} />
                    <span>{c.text}</span>
                  </label>
                  <button type="button" aria-label={`‘${c.text}’ 삭제`} onClick={() => remove(c)}>삭제</button>
                </>
              ) : (
                <span className="remote">{r.text}</span>
              )}
              <p>
                <time dateTime={at}>{kstMinute(Date.parse(at))} KST</time> {r && <StatusBadge status={r.status} />}{' '}
                {c ? (
                  <>
                    <span className="badge">{divisionName(c.division)}</span>{' '}
                    {c.ai?.map((id) => <Fragment key={id}><span className="badge">{aiName(id)}</span> </Fragment>)}
                    {(c.tool ?? toolOf(c.division)) && <span className="badge">{c.tool ?? toolOf(c.division)}</span>}
                  </>
                ) : (
                  <span className="badge">서버 기록</span>
                )}
              </p>
              {r?.note && <p className="remote-note" title={r.note}>{r.note}</p>}
            </li>
          ))}
        </ul>
        {!rows.length && <p className="empty">아직 남긴 업무 지시가 없어요.</p>}
      </section>
    </Modal>
  )
}
