import { useEffect, useEffectEvent, useRef, useState, type ChangeEvent, type MouseEvent, type ReactNode } from 'react'
import { version } from '../package.json'
import CommandPanel from './CommandPanel'
import { RunContext } from './RunButton'
import { divisionName, isRunLink, type Command, type ScreenCommand, type Target } from './commands'
import ConfirmDialog from './ConfirmDialog'
import { STATUS_LABEL, modeOf, type ModeId, type Project, type Status } from './data'
import { focusSoon } from './focus'
import { hashOf, type Route, type TabId } from './history'
import { api, OFFLINE, type Kv, type Reply } from './kv'
import { decided, kstDate, toggle, type Decision } from './logic'
import Icon from './Icon'
import { useRoute } from './navigation'
import type { AgendaItem } from './ops'
import { DEFAULTS, clearState, exportJson, loadState, parseImport, saveKey, KEYS, type Key, type State } from './storage'
import Career from './views/Career'
import Charter from './views/Charter'
import Contests from './views/Contests'
import Costs from './views/Costs'
import Intel from './views/Intel'
import Media from './views/Media'
import Overview from './views/Overview'
import Projects from './views/Projects'
import Schedule from './views/Schedule'
import Security from './views/Security'
import { UnitNav } from './views/Unit'

/** 아이콘이 있는 여섯 개만 좁은 화면의 탭바에 나오고, 나머지는 ‘본부 이동’으로 간다. short는 탭바에서 쓰는 이름이다. */
const TABS: { id: TabId; icon?: string; label: string; short?: string; View: (props: ViewProps) => ReactNode }[] = [
  { id: 'overview', icon: 'M9 3h6v5H9zM3 16h6v5H3zM15 16h6v5h-6zM12 8v4M6 16v-4h12v4', label: '개요', View: Overview },
  { id: 'projects', icon: 'M4 4h4v16H4zM10 4h4v10h-4zM16 4h4v13h-4z', label: '프로젝트', View: Projects },
  { id: 'contests', icon: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4', label: '공모전', View: Contests },
  { id: 'schedule', icon: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M12 7v5l3 2', label: '일정', View: Schedule },
  { id: 'costs', label: '비용', View: Costs },
  { id: 'intel', label: '정보센터', View: Intel },
  { id: 'media', label: '영상·미디어', View: Media },
  { id: 'career', label: '커리어', View: Career },
  { id: 'security', icon: 'M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6zM9 12l2 2 4-4', label: '보안센터', short: '보안', View: Security },
  { id: 'charter', icon: 'M6 3h9l4 4v14H6zM15 3v4h4M9 12h7M9 16h7', label: '헌법·SOP', View: Charter },
]

export interface ViewProps {
  state: State
  /** 브라우저에 저장하지 못했으면 알림을 띄우고 false. */
  update: <K extends Key>(key: K, value: State[K]) => boolean
  announce: (text: string, error?: boolean) => void
  /** 확인창을 띄우고 ‘확인’을 누르면 action을 부른다. */
  ask: (text: string, action: () => void) => void
  now: number
  route: Route
  navigate: (to: Route) => void
  /** 앱 안에서 이동하는 <a>의 속성 */
  link: (to: Route) => { href: string; onClick: (e: MouseEvent) => void }
  /** 프로젝트를 바로 승인하거나 보류한다. */
  decide: (project: Project, action: Decision) => void
  /** 일정의 완료 표시를 뒤집고, 완료했고 KV에 연결돼 있으면 거기에도 남긴다. */
  check: (item: AgendaItem) => void
  /** 대상이 정해진 명령창을 연다. */
  instruct: (target: Target) => void
  /** 운영 모드를 바꾸고, KV에 연결돼 있으면 거기에도 남긴다. */
  setMode: (id: ModeId) => void
  kv: Kv
  setKv: (change: Partial<Kv>) => void
}

const systemTheme = () => (window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')

const ICONS = {
  sun: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4',
  moon: 'M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5Z',
  download: 'M12 3v12M7 10l5 5 5-5M4 20h16',
  upload: 'M12 15V3M7 8l5-5 5 5M4 20h16',
  command: 'M4 5h16v14H4zM8 10l3 2.5L8 15M13 15h3',
}

export default function App() {
  const [initial] = useState(loadState)
  const [state, setState] = useState(initial.state)
  const [route, navigate] = useRoute()
  const { tab } = route
  const { View } = TABS.find((t) => t.id === tab)!
  const [now, setNow] = useState(Date.now)
  const [notice, setNotice] = useState<{ text: string; error?: boolean; held?: Project } | null>(() =>
    initial.corrupted.length ? { text: `저장 데이터 일부가 손상되어 기본값으로 열었습니다: ${initial.corrupted.join(', ')}`, error: true } : null,
  )
  const [question, setQuestion] = useState<{ text: string; action: () => void } | null>(null)
  const [commanding, setCommanding] = useState<{ target?: Target } | null>(null)
  const [kv, setKvState] = useState<Kv>({ connected: false, token: '' })
  const fileInput = useRef<HTMLInputElement>(null)
  const main = useRef<HTMLElement>(null)
  const theme = state.theme ?? systemTheme()

  useEffect(() => {
    // 다른 탭에서 바꾼 내용을 이 탭의 오래된 상태로 덮어쓰지 않게 한다.
    const onStorage = () => setState(loadState().state)
    const timer = setInterval(() => setNow(Date.now()), 30_000)
    addEventListener('storage', onStorage)
    return () => {
      clearInterval(timer)
      removeEventListener('storage', onStorage)
    }
  }, [])

  useEffect(() => {
    document.documentElement.dataset.theme = state.theme ?? ''
  }, [state.theme])

  useEffect(() => {
    if (!notice || notice.error) return
    const timer = setTimeout(() => setNotice(null), notice.held ? 10_000 : 5000) // 되돌릴 시간을 더 준다.
    return () => clearTimeout(timer)
  }, [notice])

  const onShortcut = useEffectEvent((e: KeyboardEvent) => {
    // 한글 입력 상태에서는 key가 ‘ㅏ’일 수 있어 자판 위치도 본다.
    if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || (e.key !== 'k' && e.code !== 'KeyK')) return
    e.preventDefault()
    if (question) return
    setCommanding((now) => now ?? {})
    focusSoon('command-input')
  })
  useEffect(() => {
    const listener = (e: KeyboardEvent) => onShortcut(e)
    addEventListener('keydown', listener)
    return () => removeEventListener('keydown', listener)
  }, [])

  const update: ViewProps['update'] = (key, value) => {
    setState((s) => ({ ...s, [key]: value }))
    const saved = saveKey(key, value)
    if (!saved) setNotice({ text: '브라우저에 저장하지 못했습니다. 저장 공간이나 비공개 모드를 확인하세요.', error: true })
    return saved
  }

  const link: ViewProps['link'] = (to) => ({
    href: hashOf(to.tab, to),
    onClick: (e) => {
      if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return // 새 탭·창으로 열기는 브라우저에 맡긴다.
      e.preventDefault()
      navigate(to)
      if (main.current?.contains(e.currentTarget)) focusSoon('main') // 본문 안의 링크는 화면과 함께 사라진다.
    },
  })

  const setKv: ViewProps['setKv'] = (change) => setKvState((k) => ({ ...k, ...change }))
  async function record(body: object): Promise<Reply> {
    const reply = await api('command', kv.token, body)
    if (reply.error === OFFLINE) setKv({ connected: false })
    return reply
  }
  /** 화면에서 이미 바꾼 일을 KV에도 남긴다. 실패했을 때만 알린다. */
  function report(body: object, notice: { text: string; held?: Project }) {
    if (!kv.connected) return
    record(body).then(({ error }) => error && setNotice({ ...notice, text: `${notice.text} · KV에는 기록하지 못했습니다. ${error}`, error: true }))
  }

  function setStatus(p: Project, to: Status, action: Decision, notice: { text: string; held?: Project }) {
    if (update('projects', { ...state.projects, [p.id]: { ...state.projects[p.id], status: to } })) setNotice(notice)
    report({ action, projectId: p.id, name: p.name, division: p.division, from: p.status, to }, notice)
  }
  const setMode: ViewProps['setMode'] = (mode) => {
    const notice = { text: `운영 모드를 ‘${modeOf(mode).name}’로 바꿨습니다.` }
    if (update('mode', mode)) setNotice(notice)
    report({ action: 'mode', mode }, notice)
  }
  const decide: ViewProps['decide'] = (p, action) => {
    const to = decided(action, p.progress)
    setStatus(p, to, action, { text: `‘${p.name}’ ${action === 'approve' ? '승인' : '보류'} → ${STATUS_LABEL[to]}`, held: to !== p.status && action === 'hold' ? p : undefined })
  }
  const check: ViewProps['check'] = ({ id, name, contestId, done }) => {
    const { contests, schedule = [] } = state
    const notice = { text: `‘${name}’ 일정을 ${done ? '다시 열었습니다' : '완료로 표시했습니다'}.` }
    if (contestId ? update('contests', { ...contests, done: toggle(contests.done, contestId) }) : update('schedule', toggle(schedule, id))) setNotice(notice)
    if (!done) report({ action: 'check', itemId: id, name }, notice)
  }
  /** 보류 전 상태로 되돌린다. KV에는 검수·승인 대기에서 나온 것이므로 승인으로 남긴다. */
  function undoHold(held: Project) {
    setStatus({ ...held, status: 'review' }, held.status, 'approve', { text: `‘${held.name}’ 보류를 되돌렸습니다 → ${STATUS_LABEL[held.status]}` })
    focusSoon(`project-${held.id}`)
  }

  const latest = useRef(state)
  useEffect(() => {
    latest.current = state
  })
  /** 지시 한 건을 Claude 작업으로 시작하고, 받은 링크를 그 지시에 붙인다. */
  async function start({ id, text, projectId }: Command): Promise<Reply> {
    const reply = await api('run', kv.token, { id, text, projectId })
    if (reply.error === OFFLINE) setKv({ connected: false })
    if (reply.error) setNotice({ text: reply.error, error: true }) // 답을 기다리는 동안 명령창을 닫았어도 알린다.
    const run = reply.data?.url
    // 기다리는 동안 지시가 늘거나 지워질 수 있으므로 지금 목록에 붙인다.
    if (isRunLink(run)) update('commands', (latest.current.commands ?? []).map((c) => (c.id === id ? { ...c, run } : c)))
    return reply
  }

  function runCommand(command: ScreenCommand) {
    setCommanding(null)
    if ('theme' in command) {
      if (update('theme', command.theme)) setNotice({ text: `${command.theme === 'dark' ? '다크' : '라이트'} 모드로 바꿨습니다.` })
      return
    }
    const { go } = command
    navigate(go)
    const names = [TABS.find((t) => t.id === go.tab)!.label, go.status && STATUS_LABEL[go.status], go.division && divisionName(go.division)]
    setNotice({ text: `‘${names.filter(Boolean).join(' · ')}’ 화면을 열었습니다.` })
  }

  const ask: ViewProps['ask'] = (text, action) => setQuestion({ text, action })

  function exportFile() {
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob([exportJson(state, Date.now())], { type: 'application/json' }))
    link.download = `ceo-hq-${kstDate(Date.now())}.json`
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 10_000) // Safari는 클릭 직후 해제하면 내려받기가 끊길 수 있다.
    setNotice({ text: 'JSON 파일로 내보냈습니다.' })
  }

  async function importFile(event: ChangeEvent<HTMLInputElement>) {
    const input = event.target
    const file = input.files?.[0]
    if (!file) return
    try {
      const next = parseImport(await file.text())
      ask('지금 저장된 데이터를 파일 내용으로 모두 바꿀까요?', () => {
        setState((s) => ({ ...s, ...next }))
        const saved = KEYS.filter((key) => key in next).map((key) => saveKey(key, next[key])).every(Boolean)
        setNotice(saved ? { text: 'JSON 파일을 가져왔습니다.' } : { text: '화면에는 반영했지만 브라우저에 저장하지 못했습니다.', error: true })
      })
    } catch (error) {
      setNotice({ text: `가져오지 못했습니다. ${(error as Error).message}`, error: true })
    } finally {
      input.value = '' // 같은 파일을 다시 골라도 change가 일어나게 한다.
    }
  }

  function resetAll() {
    ask('이 브라우저에 저장된 모든 변경 내용을 지울까요? 되돌릴 수 없으니 필요하면 먼저 내보내세요.', () => {
      const cleared = clearState()
      setState(DEFAULTS)
      setKv({ connected: false, token: '' })
      setNotice(cleared ? { text: '모든 데이터를 초기화했습니다.' } : { text: '브라우저 저장소를 지우지 못했습니다.', error: true })
    })
  }

  return (
    <>
      <a
        className="skip"
        href="#main"
        onClick={(e) => {
          e.preventDefault() // 해시는 탭 이동에 쓰므로 초점만 옮긴다.
          main.current?.focus()
        }}
      >
        본문으로 건너뛰기
      </a>
      <header className="top">
        <div className="brand">
          <img src="/favicon.svg" alt="" width="36" height="36" />
          <h1>
            <span>범용 AI 컴퍼니</span> <span className="sr">—</span> <strong>CEO HQ</strong>
          </h1>
          <p className={`badge mode-now ${state.mode === 'duet' ? 'wait' : ''}`}>
            <span className="sr">운영 모드</span> {modeOf(state.mode).short}
          </p>
        </div>
        <nav aria-label="주요 화면">
          {TABS.map((t) => (
            <a
              key={t.id}
              {...link({ tab: t.id })}
              className={t.icon ? undefined : 'more'}
              aria-current={t.id === tab ? 'page' : undefined}
              aria-label={t.short && t.label}
            >
              {t.icon && <Icon d={t.icon} />}
              {t.short ? (
                <span>
                  {t.short}
                  <span className="wide">{t.label.slice(t.short.length)}</span>
                </span>
              ) : (
                t.label
              )}
            </a>
          ))}
        </nav>
        <button type="button" className="command-open" aria-haspopup="dialog" aria-keyshortcuts="Control+K Meta+K" onClick={() => setCommanding({})}>
          <Icon d={ICONS.command} />
          명령창 열기
          <kbd aria-hidden="true">Ctrl/⌘ K</kbd>
        </button>
        <div className="actions">
          <button type="button" onClick={() => update('theme', theme === 'dark' ? 'light' : 'dark')} aria-label={theme === 'dark' ? '라이트 모드로 바꾸기' : '다크 모드로 바꾸기'}>
            <Icon d={theme === 'dark' ? ICONS.sun : ICONS.moon} />
          </button>
          <button type="button" onClick={exportFile} aria-label="JSON 내보내기">
            <Icon d={ICONS.download} />
            <span className="wide">내보내기</span>
          </button>
          <button type="button" onClick={() => fileInput.current?.click()} aria-label="JSON 가져오기">
            <Icon d={ICONS.upload} />
            <span className="wide">가져오기</span>
          </button>
          <input ref={fileInput} type="file" accept=".json,application/json" hidden onChange={importFile} data-testid="import" />
        </div>
      </header>

      <main id="main" ref={main} tabIndex={-1}>
        {tab !== 'overview' && <UnitNav route={route} link={link} />}
        <View
          state={state}
          update={update}
          now={now}
          announce={(text, error) => setNotice({ text, error })}
          ask={ask}
          route={route}
          navigate={navigate}
          link={link}
          decide={decide}
          check={check}
          instruct={(target) => setCommanding({ target })}
          setMode={setMode}
          kv={kv}
          setKv={setKv}
        />
      </main>

      <footer>
        <p>변경 내용은 이 브라우저에 저장합니다. 보안센터에서 KV에 연결했을 때만 동기화·결재·지시·일정 완료·운영 모드를 이 사이트의 서버에도 남깁니다.</p>
        <button type="button" className="danger" onClick={resetAll}>
          전체 데이터 초기화
        </button>
        <span>v{version}</span>
      </footer>

      <div className="notice" role={notice?.error ? 'alert' : 'status'}>
        {notice && (
          <p className={notice.error ? 'error' : undefined}>
            <span>{notice.text}</span>
            {notice.held && (
              <button type="button" className="undo" onClick={() => undoHold(notice.held!)}>
                되돌리기
              </button>
            )}
            <button type="button" onClick={() => setNotice(null)} aria-label="알림 닫기">
              ✕
            </button>
          </p>
        )}
      </div>

      {commanding && (
        <RunContext value={kv.connected && modeOf(state.mode).id !== 'lead' ? start : null}>
          <CommandPanel
            log={state.commands ?? []}
            save={(log) => update('commands', log)}
            run={runCommand}
            ask={ask}
            target={commanding.target}
            acting={state.acting}
            send={kv.connected ? (body) => record(state.mode === 'duet' ? { ...body, mode: 'assist' } : body) : undefined}
            onClose={() => setCommanding(null)}
          />
        </RunContext>
      )}
      {question && <ConfirmDialog text={question.text} onConfirm={question.action} onClose={() => setQuestion(null)} />}
    </>
  )
}
