import { Fragment, useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type Dispatch, type FormEvent, type ReactNode, type SetStateAction } from 'react'
import { version } from '../package.json'
import { TASK_AIS, aiName, type TaskAi } from './agents'
import type { ViewProps } from './App'
import Artifacts from './Artifacts'
import CommandDetail, { type DetailCommand } from './CommandDetail'
import { addCommand, assign, assignee, assigneeName, copyText, linkCommand, removeCommand, screenCommand, toggleCommand, toolOf, type Command, type ScreenCommand, type Target } from './commands'
import { isRemoteId, matchCommands, remoteCommands, statusOf, type RemoteCommand } from './commandStatus'
import { PROJECTS } from './data'
import { focusSoon } from './focus'
import Icon from './Icon'
import { BUSY, OFFLINE, UNAUTHORIZED, assistOf, signedIn, type Assist, type Reply } from './kv'
import { isRecord, kstMinute, toggle } from './logic'
import { micProblem } from './mic'
import { nextPickup, pickupLabel } from './pickup'
import type { LiveControl } from './useLive'
import { DISPATCH_TITLE } from './dispatch'
import { LOGIN_NOTE, LoginForm, LoginState } from './Login'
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

/** 지시 id마다 지금 보내는 중인 전송이나 실패한 전송. error가 없으면 보내는 중이고, 성공하면 지운다. name은 다시 보낼 때 쓸 대상 이름이다. */
export type Posts = Record<string, { name?: string; error?: string } | undefined>

interface Props extends Pick<ViewProps, 'kv' | 'now' | 'connect' | 'logout'> {
  log: Command[]
  save: (log: Command[]) => boolean
  run: (command: ScreenCommand) => void
  ask: ViewProps['ask']
  /** [지시]로 열었으면 그 대상 */
  target?: Target
  acting?: boolean
  /** v2.26.1 다음 수거 예상 표시와 긴급 안내에 쓰는 실시간 연결 상태 */
  live?: LiveControl
  posts: Posts
  setPosts: Dispatch<SetStateAction<Posts>>
  /** 서버의 명령 기록에 올린다. 연결했거나, 연결했다가 끊겨 다시 보낼 때만 부른다. */
  send: (body: object) => Promise<Reply>
  /** 서버의 명령 기록을 읽는다. 로그인해 KV에 연결했을 때만 있다. */
  load?: () => Promise<Reply>
  link: ViewProps['link']
  /** 상세 창의 ‘비서실 채팅으로 이어가기’로 화면을 옮길 때 쓴다. */
  navigate?: ViewProps['navigate']
  onClose: () => void
}

function StatusBadge({ status }: { status: string }) {
  const { label, tone } = statusOf(status)
  return <span className={`badge ${tone}`} role="img" aria-label={`처리 상태: ${label}`}>{label}</span>
}

/** Cloudflare KV는 같은 키에 1초에 한 번만 쓸 수 있고, 지시는 모두 한 키에 쌓인다. 여러 건을 보낼 때 이만큼 띄운다. */
const WRITE_GAP = 1100
const LOCAL_ONLY = '폰에만 저장됨 (서버 미전송)'
/** 서버의 처리 상태를 모르는 지시가 어디까지 갔는지 */
function SendBadge({ sending, sent, on }: { sending: boolean; sent: boolean; on: boolean }) {
  if (sending) return <span className="badge">서버로 보내는 중</span>
  if (!sent) return <span className="badge warn">{LOCAL_ONLY}</span>
  return <span className="badge wait">{on ? '서버 전송됨 · KV 대기' : '서버 전송됨 · 연결하면 상태 표시'}</span>
}

/** 연결 상태와, 창을 닫지 않고 로그인하고 로그아웃하는 칸 */
function ServerLink({ kv, now, connect, logout, onChange, children }: Pick<Props, 'kv' | 'now' | 'connect' | 'logout'> & { onChange: (text: string, error?: boolean) => void; children: ReactNode }) {
  const [open, setOpen] = useState(false)

  async function reconnect() {
    const failed = await connect('')
    onChange(failed ?? '서버에 다시 연결했어요', Boolean(failed))
  }

  return (
    <div id="command-link" className="command-link" role="group" aria-label="서버 연결" tabIndex={-1}>
      <span className={kv.connected ? 'badge on' : 'badge warn'}>{kv.connected ? '서버 연결됨 · 새 지시 바로 전송' : LOCAL_ONLY}</span>
      {signedIn(kv) ? (
        <LoginState kv={kv} now={now} logout={logout} onLogout={() => onChange('로그아웃했어요. 새 지시는 폰에만 저장돼요')}>
          {!kv.connected && <button type="button" onClick={reconnect}>다시 연결</button>}
        </LoginState>
      ) : (
        <>
          <button
            type="button"
            aria-expanded={open}
            onClick={() => {
              setOpen(!open)
              if (!open) focusSoon('command-token')
            }}
          >
            {open ? '접기' : '로그인'}
          </button>
          {open ? (
            <LoginForm
              id="command-token"
              label="서버 로그인"
              connect={connect}
              onLogin={() => {
                setOpen(false)
                onChange('서버에 연결했어요. 새 지시는 바로 서버로 보내요')
              }}
            />
          ) : (
            <p className="note">{LOGIN_NOTE}</p>
          )}
        </>
      )}
      {children}
    </div>
  )
}

export default function CommandPanel({ log, save, run, ask, target, acting, kv, now, connect, logout, live, posts, setPosts, send, load, link, navigate, onClose }: Props) {
  const prefix = target ? (target.text ?? `[${target.name}] `) : ''
  const [text, setText] = useState(prefix)
  const [urgentOn, setUrgentOn] = useState(false)
  const [message, setMessage] = useState<{ text: string; error?: boolean; assist?: Assist } | null>(null)
  const [problem, setProblem] = useState('') // 마이크 안내. 폰에서도 바로 보이게 버튼 아래에 따로 둔다.
  const [detail, setDetail] = useState<DetailCommand | null>(null)
  const [listening, setListening] = useState(false)
  const [ai, setAi] = useState<TaskAi[]>([])
  const [scope, setScope] = useState<'open' | 'all'>('open')
  const [remote, setRemote] = useState<Map<string, RemoteCommand>>() // 서버의 답을 한 번도 받지 못했으면 없다.
  const turn = useRef(0)
  const attempt = useRef(0) // 늦게 끝난 마이크 확인이 다음 안내를 덮지 않게 한다.
  const input = useRef<HTMLInputElement>(null)
  const { SpeechRecognition, webkitSpeechRecognition } = window as SpeechWindow
  const Speech = SpeechRecognition ?? webkitSpeechRecognition
  const table = link({ tab: 'org' })
  const chosen = scope === 'all' ? log : log.filter((c) => !c.done)

  const command = target ? null : screenCommand(text) // 대상을 정하고 연 창에서는 모두 업무 지시로 본다.
  const { division, tool } = assign(text)
  const hot = (row: { c?: Command; r?: RemoteCommand }) =>
    Boolean((row.c?.priority === 'urgent' && !row.c.done) || (row.r?.priority === 'urgent' && !['done', 'cancelled', 'rejected'].includes(row.r.status)))
  const known = (load && remote) || remoteCommands([])
  const queued = [...known.values()].filter((r) => r.status === 'queued').length
  const { matched, rest } = matchCommands(log, known)
  const sending = ({ id }: Command) => Boolean(posts[id] && !posts[id].error)
  // 2.8까지 보낸 지시는 서버의 목록을 봐야 알 수 있어 첫 답을 기다린다. 끝낸 지시는 AI가 다시 하지 않게 뺀다.
  const unsent = load && remote ? log.filter((c) => !c.remoteId && !c.done && !matched.has(c.id) && !sending(c)).sort((a, b) => Date.parse(a.at) - Date.parse(b.at)) : []
  const rows = [...log.map((c) => ({ at: c.at, c, r: matched.get(c.id) })), ...rest.map((r) => ({ at: r.at, c: undefined, r }))]
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
    .toReversed()
    // v2.26.1 긴급(미완료) 지시를 대기열 맨 앞에 둔다.
    .sort((a, b) => Number(hot(b)) - Number(hot(a)))

  /** 이 항목의 상세 창에 넘길 값. 서버 기록이 있으면 그대로, 폰에만 있는 지시면 접수만 보여 준다. */
  function detailOf(c: Command | undefined, r: RemoteCommand | undefined): DetailCommand {
    if (r) return { ...r, division: r.division ?? c?.division ?? undefined, ai: r.ai ?? c?.ai, tool: r.tool ?? c?.tool }
    return { id: c!.id, at: c!.at, text: c!.text, status: c!.done ? 'done' : 'queued', note: '', ...(c!.division && { division: c!.division }), ...(c!.ai && { ai: c!.ai }), ...(c!.tool && { tool: c!.tool }) }
  }

  useLayoutEffect(() => {
    input.current!.focus()
    input.current!.setSelectionRange(prefix.length, prefix.length)
  }, [])

  /** 서버의 처리 상태를 다시 읽는다. 실패하면 보던 상태를 그대로 두고, 늦게 온 예전 답은 버린다. */
  async function refresh() {
    if (!load) return
    const mine = ++turn.current
    const { data } = await load()
    if (mine !== turn.current) return
    if (Array.isArray(data?.commands)) setRemote(remoteCommands(data.commands))
    else setRemote((seen) => seen ?? remoteCommands([]))
  }
  const onLoad = useEffectEvent(refresh)
  const loadable = Boolean(load)
  useEffect(() => void onLoad(), [loadable]) // 열 때와, 창 안에서 연결했을 때
  // 창을 열어 둔 동안에도 서버가 바꾼 상태와 결과물을 45초마다, 그리고 화면에 돌아올 때 맞춘다.
  useEffect(() => {
    if (!loadable) return
    const run = () => {
      if (!document.hidden) void onLoad()
    }
    const timer = setInterval(run, 45_000)
    document.addEventListener('visibilitychange', run)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', run)
    }
  }, [loadable])

  /** 지시 하나를 서버의 명령 기록에 올리고, 받은 id를 그 지시에 적는다. */
  async function post(c: Command, name = posts[c.id]?.name ?? PROJECTS.find((p) => p.id === c.projectId)?.name) {
    const track = (state: Posts[string]) => setPosts((all) => ({ ...all, [c.id]: state }))
    track({ name })
    const reply = await send({ action: 'instruct', projectId: c.projectId, name, text: c.text, division: c.division, tool: c.tool, ...(c.ai && { ai: c.ai }), ...(c.priority === 'urgent' && { priority: 'urgent' }) })
    if (reply.data?.id && isRemoteId(reply.data.id)) {
      const { commands = [] } = loadState().state // 기다리는 동안 지우거나 다른 기기에서 받은 지시를 되돌리지 않게 저장된 것을 다시 읽는다.
      if (commands.some((x) => x.id === c.id)) save(linkCommand(commands, c.id, reply.data.id))
    }
    track(reply.error ? { name, error: reply.error } : undefined)
    return reply
  }

  async function resend(c: Command) {
    setMessage({ text: '서버로 다시 보내는 중이에요' })
    focusSoon(`command-${c.id}`) // 누른 버튼은 보내는 동안 사라진다.
    const { data, error } = await post(c)
    setMessage(error ? { text: `다시 보내지 못했어요. ${error}`, error: true } : { text: '서버로 다시 보냈어요', assist: assistOf(data) })
    if (data) refresh()
  }

  async function sendUnsent() {
    setPosts((all) => ({ ...all, ...Object.fromEntries(unsent.map((c) => [c.id, { name: all[c.id]?.name }])) })) // 차례를 기다리는 것도 또 보내지 않게 먼저 표시한다.
    setMessage({ text: `미전송 지시 ${unsent.length}건을 서버로 보내는 중이에요` })
    focusSoon('command-log')
    const errors: string[] = []
    let sent = 0
    let left = 0
    for (const { id } of unsent) {
      const halted = [OFFLINE, UNAUTHORIZED, BUSY].includes(errors.at(-1) ?? '') // 나머지도 같은 까닭으로 막힌다.
      if (!halted && sent + errors.length) await new Promise((resolve) => setTimeout(resolve, WRITE_GAP))
      const c = loadState().state.commands?.find((x) => x.id === id)
      if (halted || !c || c.done || c.remoteId) {
        if (halted) left++
        setPosts((all) => ({ ...all, [id]: undefined }))
        continue
      }
      const { error } = await post(c)
      if (error) errors.push(error)
      else sent++
    }
    setMessage({ text: [`서버로 보냈어요 · 성공 ${sent}건·실패 ${errors.length}건`, ...new Set(errors), left && `남은 ${left}건은 보내지 않았어요`].filter(Boolean).join(' · '), error: errors.length > 0 })
    if (sent) refresh()
  }

  async function execute(said: string) {
    attempt.current++
    setProblem('')
    if (!said.trim() || (!target?.text && said.trim() === prefix.trim())) return // 미리 채운 글은 그대로 보내도 뜻이 통한다.
    const command = target ? null : screenCommand(said)
    if (command) return run(command)
    const next = addCommand(log, said, Date.now(), target, ai, urgentOn ? 'urgent' : undefined)
    const added = next.at(-1)!
    const saved = save(next)
    const result = saved ? `업무 지시로 저장했어요 · ${assignee(added)}` : '브라우저에 저장하지 못했어요. 새로고침하면 사라지니 먼저 복사해 두세요.'
    setText(target?.text ? '' : prefix) // 같은 글이 두 번 저장되지 않게 한다.
    if (saved && urgentOn) setUrgentOn(false)
    setMessage({ text: result, error: !saved })
    if (!load) return
    const { data, error } = await post(added, target?.name)
    const triage = data?.priority === 'urgent' && isRecord(data.triage) ? ` · 1차 분류 ${String(data.triage.label ?? '')} (${String(data.triage.reason ?? '')})` : ''
    setMessage({ text: `${result} · ${error ? `KV에는 기록하지 못했어요. ${error}` : 'KV에도 기록했어요'}${triage}`, error: !saved || Boolean(error), assist: assistOf(data) })
    if (data) refresh()
  }

  async function explain(error: string) {
    const mine = ++attempt.current
    setProblem('마이크를 확인하고 있어요. 권한 창이 뜨면 허용해 주세요.')
    const text = await micProblem(error)
    if (mine === attempt.current) setProblem(text)
  }
  const onProblem = useEffectEvent((error: string) => void explain(error))

  const onFinal = useEffectEvent((said: string) => {
    setListening(false)
    execute(said)
  })

  useEffect(() => {
    if (!listening || !Speech) return
    let recognition: Recognition
    try {
      recognition = new Speech()
    } catch {
      setListening(false)
      return onProblem('start')
    }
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
    recognition.onerror = (e) => onProblem(e.error)
    recognition.onend = () => (final ? finish() : setListening(false))
    try {
      recognition.start()
    } catch {
      setListening(false)
      onProblem('start')
    }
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
        <span className="badge" role="img" aria-label={`앱 버전 v${version}`}>v{version}</span>
        <button type="button" onClick={onClose} aria-label="명령창 닫기">
          <Icon name="close" />
        </button>
      </div>
      <div className="command-body">
        <ServerLink
          kv={kv}
          now={now}
          connect={connect}
          logout={logout}
          onChange={(text, error) => {
            setMessage({ text, error })
            focusSoon('command-link') // 누른 버튼은 화면에서 사라진다.
          }}
        >
          {unsent.length > 0 && (
            <>
              <button type="button" className="primary" onClick={sendUnsent}>미전송 지시 서버로 보내기</button>
              <p className="note">미전송 {unsent.length}건을 오래된 순으로 보내요. 완료한 지시는 빼요</p>
            </>
          )}
        </ServerLink>

        {Speech ? (
          <div className="mic">
            <button
              type="button"
              onClick={() => {
                attempt.current++
                setProblem('')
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
        {problem && (
          <p className="command-status error" role="alert">
            {problem}
          </p>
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
          <button type="button" className={urgentOn ? 'urgent-toggle on' : 'urgent-toggle'} aria-pressed={urgentOn} title="긴급 명령 · 즉시 1차 접수·분류" onClick={() => setUrgentOn(!urgentOn)}>
            긴급
          </button>
        </form>
        <p id="command-assign" className="assign">
          {!target && text.trim() && (command ? '화면 명령입니다. 바로 실행합니다' : `담당: ${assigneeName(division, text)} · 도구: ${tool ?? '비서실이 정합니다'}`)}
        </p>
        {urgentOn && (
          <p className="urgent-note" role="note">
            피클 본체 수거는 15분 주기 · 긴급은 즉시 1차 접수·상단 우선 정렬됩니다.
          </p>
        )}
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
          <p className="note">고르지 않으면 총괄 비서실이 맡고, 여럿을 고르면 결과를 나란히 받아요. AI가 직접 가져가는 것은 개요의 실시간 현황에서 연결했을 때뿐이에요. 어사이드·GPT 닷츠는 MCP로 연결한 뒤에 가져가며, 연결 전에는 ‘연동 준비됨 (미연결)’이에요. Gemini는 공개 자료 조사만 맡고, 거기서 ‘Gemini에 보내기’를 눌러야 구글로 가요.</p>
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
          <p className="note">{load ? 'KV에 연결돼 있어 새 업무 지시는 서버의 명령 기록에도 남아요. 15분 이내 자동 수거 · 대기/진행/완료 상태가 여기에 반영됩니다' : '로그인하면 서버로 보낼 수 있고, 급하면 ‘비서 채팅용 복사’로 붙여넣어도 돼요'}</p>
          {load && <p className="note">대기 {queued}건 · 피클이 15분 넘게 멈추면 개요의 ‘서버 자동 대행 1회 실행’으로 무료 AI의 초안 메모를 받을 수 있어요</p>}
          {live && <p className="note command-eta">{pickupLabel(nextPickup(now, live.agents.find((a) => a.id === 'pickle')?.seen))}</p>}
          <div className="copy">
            <Chips label="복사 범위" value={scope} onChange={(v) => setScope(v ?? 'open')} options={[['open', '미완료'], ['all', '전체']]} />
            <button type="button" onClick={copy} disabled={!chosen.length}>비서 채팅용 복사</button>
            {load && <button type="button" onClick={refresh}>상태 새로고침</button>}
            <a
              className="live"
              {...link({ tab: 'chat' })}
              onClick={(e) => {
                link({ tab: 'chat' }).onClick(e)
                onClose()
              }}
            >
              비서실 채팅으로 이어가기
            </a>
          </div>
          <ul className="command-log">
            {rows.map(({ at, c, r }) => (
              <li
                key={c?.id ?? r?.id}
                id={c && `command-${c.id}`}
                tabIndex={c && -1}
                className="command-item"
                onClick={(e) => {
                  // 체크박스·삭제·재전송·결과물처럼 자기 일이 있는 버튼은 그대로 두고, 나머지를 누르면 상세를 연다.
                  if ((e.target as HTMLElement).closest('button, input, label, a')) return
                  setDetail(detailOf(c, r))
                }}
              >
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
                  <time dateTime={at}>{kstMinute(Date.parse(at))} KST</time> {(r?.priority === 'urgent' || c?.priority === 'urgent') && <span className="badge urgent">긴급</span>} {r && <StatusBadge status={r.status} />}
                  {c && !r && <SendBadge sending={sending(c)} sent={Boolean(c.remoteId)} on={loadable} />}{' '}
                  {c ? (
                    <>
                      <span className="badge">{assigneeName(c.division, c.text)}</span>{' '}
                      {c.ai?.map((id) => <Fragment key={id}><span className="badge">{aiName(id)}</span> </Fragment>)}
                      {(c.tool ?? toolOf(c.division)) && <span className="badge">{c.tool ?? toolOf(c.division)}</span>}
                    </>
                  ) : (
                    <span className="badge">서버 기록</span>
                  )}
                  <button type="button" className="detail-open" aria-label={`‘${c?.text ?? r?.text}’ 전체 전문 보기`} onClick={() => setDetail(detailOf(c, r))}>전체 전문 보기</button>
                </p>
                {c && !r && posts[c.id]?.error && (
                  <p className="send-error">
                    <span>서버로 보내지 못했어요. {posts[c.id]?.error}</span>
                    {signedIn(kv) && <button type="button" aria-label={`‘${c.text}’ 재전송`} onClick={() => resend(c)}>재전송</button>}
                  </p>
                )}
                {r?.note && <p className="remote-note" title={r.note}>{r.note}</p>}
                {r && <Artifacts artifacts={r.artifacts} />}
              </li>
            ))}
          </ul>
          {!rows.length && <p className="empty">아직 남긴 업무 지시가 없어요.</p>}
        </section>
      </div>
      {detail && (
        <CommandDetail
          key={detail.id + detail.status}
          item={detail}
          onClose={() => setDetail(null)}
          onChat={
            navigate
              ? () => {
                  setDetail(null)
                  onClose()
                  navigate({ tab: 'chat' })
                }
              : undefined
          }
        />
      )}
    </Modal>
  )
}
