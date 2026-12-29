import { useEffect, useEffectEvent, useRef, useState, type ChangeEvent, type MouseEvent, type ReactNode } from 'react'
import { version } from '../package.json'
import CommandPanel, { type Posts } from './CommandPanel'
import { divisionName, type ScreenCommand, type Target } from './commands'
import ConfirmDialog from './ConfirmDialog'
import { STATUS_LABEL, modeOf, type ModeId, type Project, type Status } from './data'
import { focusSoon } from './focus'
import { hashOf, type Route, type TabId } from './history'
import { api, linkAfter, login, logout as endSession, session, SIGNED_OUT, signedIn, UNAUTHORIZED, type Kv, type Reply } from './kv'
import { decided, kstDate, mergeProjects, toggle, toggleContest, type Decision } from './logic'
import Icon, { Logo } from './Icon'
import MoreSheet from './MoreSheet'
import { useRoute } from './navigation'
import type { AgendaItem } from './ops'
import { isOpen, judged, qaItems, requested, statusAfter, type QaEntry, type QaItem, type Verdict } from './qa'
import { autoAdvanced } from './relay'
import { DEFAULTS, clearState, exportJson, loadState, parseImport, saveKey, KEYS, type Key, type State } from './storage'
import { useLive, wantsLive, type LiveControl } from './useLive'
import { actingBadgeOf, openActingPanel } from './views/Acting'
import Benefits from './views/Benefits'
import Career from './views/Career'
import Charter from './views/Charter'
import Chat from './views/Chat'
import Contests from './views/Contests'
import Costs from './views/Costs'
import Intel from './views/Intel'
import Legal from './views/Legal'
import Media from './views/Media'
import Org from './views/Org'
import OrgDiagnosis from './views/OrgDiagnosis'
import Overview from './views/Overview'
import Projects from './views/Projects'
import Proposals from './views/Proposals'
import Qa from './views/Qa'
import Schedule from './views/Schedule'
import Security from './views/Security'
import { UnitNav } from './views/Unit'
import Wall from './views/Wall'
import { WALL_IDLE_MS, rememberWall, wallModeOn } from './wallMode'

/** bar가 있는 네 개만 좁은 화면의 탭바에 그 이름으로 나오고, 나머지는 업무 칩(WORK)이나 더보기 시트(MORE)로 간다. 아이콘은 id와 이름이 같다. */
const TABS: { id: TabId; bar?: string; label: string; View: (props: ViewProps) => ReactNode }[] = [
  { id: 'chat', bar: '채팅', label: '비서실 채팅', View: Chat },
  { id: 'overview', bar: '상황판', label: '상황판', View: Overview },
  { id: 'org', label: '조직도', View: Org },
  { id: 'projects', bar: '업무', label: '프로젝트', View: Projects },
  { id: 'contests', label: '공모전', View: Contests },
  { id: 'schedule', bar: '일정', label: '일정', View: Schedule },
  { id: 'costs', label: '비용', View: Costs },
  { id: 'intel', label: '정보부', View: Intel },
  { id: 'media', label: '영상·미디어부', View: Media },
  { id: 'career', label: '커리어', View: Career },
  { id: 'benefits', label: '실익관리부', View: Benefits },
  { id: 'security', label: '보안실', View: Security },
  { id: 'qa', bar: '검수', label: '검수실', View: Qa },
  { id: 'legal', label: '법무실', View: Legal },
  { id: 'diagnosis', label: '조직진단', View: OrgDiagnosis },
  { id: 'proposals', label: '제안·개선함', View: Proposals },
  { id: 'charter', label: '헌법·SOP', View: Charter },
]
const labelOf = (id: TabId) => TABS.find((t) => t.id === id)!.label
const WORK: TabId[] = ['projects', 'contests', 'media', 'career']
const MORE: TabId[] = ['org', 'diagnosis', 'proposals', 'security', 'legal', 'intel', 'costs', 'benefits', 'charter']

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
  /** 앱 안에서 이동하는 <a>의 속성. `#/wall`에서는 새 창으로 연다(target·rel). */
  link: (to: Route) => { href: string; target?: string; rel?: string; onClick: (e: MouseEvent) => void }
  /** 프로젝트를 바로 승인하거나 보류한다. */
  decide: (project: Project, action: Decision) => void
  /** 일정의 완료 표시를 뒤집고, 완료했고 KV에 연결돼 있으면 거기에도 남긴다. */
  check: (item: AgendaItem) => void
  /** 검수실 큐에 넣는다. 이미 있으면 판정을 지우고 처음부터 다시 검수한다. */
  requestQa: (item: QaItem) => void
  /** 검수를 통과시키거나 반려하고, 연결된 프로젝트의 상태를 맞춘다. */
  judgeQa: (item: QaEntry, verdict: Verdict, reason?: string) => void
  /** 대상이 정해진 명령창을 연다. */
  instruct: (target: Target) => void
  /** 대상을 정하지 않은 명령창을 연다. */
  openCommand: () => void
  /** 운영 모드를 바꾸고, KV에 연결돼 있으면 거기에도 남긴다. */
  setMode: (id: ModeId) => void
  kv: Kv
  setKv: (change: Partial<Kv>) => void
  /** CEO 토큰으로 로그인한다. 비워 부르면 이 브라우저의 로그인 쿠키를 다시 확인한다. 실패하면 사유를 준다. */
  connect: (token: string) => Promise<string | undefined>
  /** 로그인 쿠키를 지우고 연결을 끊는다. 실패하면 사유를 준다. */
  logout: () => Promise<string | undefined>
  live: LiveControl
}

const systemTheme = () => (window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')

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
  const [more, setMore] = useState(false)
  const [kv, setKvState] = useState(SIGNED_OUT)
  const [newer, setNewer] = useState<string>() // 서버에 이 화면과 다른 버전이 배포돼 있으면 그 버전
  const [posts, setPosts] = useState<Posts>({}) // 명령창을 닫았다 열어도 보내는 중인 지시를 또 보내지 않게 여기에 둔다.
  const fileInput = useRef<HTMLInputElement>(null)
  const main = useRef<HTMLElement>(null)
  const settings = useRef<HTMLDetailsElement>(null)
  const theme = state.theme ?? systemTheme()
  const waiting = qaItems(state.qa).filter(isOpen).length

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

  const autoRelay = useEffectEvent(() => {
    const relay = autoAdvanced(state)
    if (relay && update('relay', relay)) announce('조건을 모두 채운 지시를 CEO 결재로 자동으로 넘겼습니다.')
  })
  useEffect(() => autoRelay(), [state])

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

  // v2.27.1 벽 모드: `#/wall`에 들어가면 켜지고, 그 뒤 다른 화면으로 벗어나 30초 동안 입력이 없으면 `#/wall`로 돌아간다.
  // `?wall=0`은 그 주소로 창을 열었을 때만 끈다. 새 창을 못 여는 배경화면 앱이 링크를 벽 창에서 바로 열어도 돌아올 수 있어야 한다.
  const [wallMode, setWallMode] = useState(() => !route.wallOff && wallModeOn())
  const strayed = wallMode && !route.wall
  useEffect(() => {
    if (route.wallOff) rememberWall(false)
  }, [])
  useEffect(() => {
    if (!route.wall) return
    rememberWall(true)
    setWallMode(true)
  }, [route.wall])
  function toWall() {
    setMore(false)
    setCommanding(null)
    setQuestion(null)
    navigate({ tab: 'chat', wall: true })
  }
  const onIdle = useEffectEvent(toWall)
  useEffect(() => {
    if (!strayed) return
    let timer: number
    const wait = () => {
      clearTimeout(timer)
      timer = window.setTimeout(() => onIdle(), WALL_IDLE_MS)
    }
    wait()
    const inputs = ['pointerdown', 'pointermove', 'wheel', 'keydown', 'input'] // input은 키를 누르지 않는 음성·한글 입력
    for (const type of inputs) addEventListener(type, wait, { capture: true, passive: true })
    return () => {
      clearTimeout(timer)
      for (const type of inputs) removeEventListener(type, wait, { capture: true })
    }
  }, [strayed])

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

  // 로그아웃한 뒤에 늦게 온 답이 연결을 되살리지 않게, 로그인하지 않았으면 연결로 치지 않는다.
  const setKv: ViewProps['setKv'] = (change) =>
    setKvState((k) => {
      const next = { ...k, ...change }
      return { ...next, connected: next.connected && Boolean(next.session) }
    })
  async function record(body: object): Promise<Reply> {
    const reply = await api('command', kv.token, body)
    setKv(linkAfter(reply.error))
    return reply
  }
  async function loadCommands() {
    const reply = await api('commands?limit=100', kv.token)
    if (reply.error === UNAUTHORIZED) setKv(SIGNED_OUT)
    return reply
  }
  const connect: ViewProps['connect'] = async (typed) => {
    const { data, error } = await (typed ? login(typed) : session())
    if (!data) return error
    if (data.version && data.version !== version) setNewer(data.version)
    if (data.authenticated) setKv({ connected: true, token: '', session: true, expiresAt: data.expiresAt })
    else if (kv.session) setKv(SIGNED_OUT) // 앱을 열 때의 확인이 늦게 와도 그사이에 한 로그인을 풀지 않는다.
    return data.authenticated ? undefined : UNAUTHORIZED
  }
  const logout: ViewProps['logout'] = async () => {
    const { error } = await endSession()
    if (error) return `로그아웃하지 못했습니다. ${error}` // 쿠키는 서버만 지울 수 있어 로그인한 상태로 둔다.
    setKv(SIGNED_OUT)
    live.stop(true) // 로그아웃은 연결만 멈춘다. 이 기기에서 실시간 연결을 켜 뒀으면 다음 로그인 때 다시 켠다.
    return undefined
  }
  const restore = useEffectEvent(() => void (kv.connected || connect('')))
  useEffect(() => {
    const onOnline = () => restore() // 오프라인에서 연 화면은 연결되면 다시 확인한다.
    onOnline()
    addEventListener('online', onOnline)
    return () => removeEventListener('online', onOnline)
  }, [])
  /** 화면에서 이미 바꾼 일을 KV에도 남긴다. 실패했을 때만 알린다. */
  function report(body: object, notice: { text: string; held?: Project }) {
    if (!kv.connected) return
    record(body).then(({ error }) => error && setNotice({ ...notice, text: `${notice.text} · KV에는 기록하지 못했습니다. ${error}`, error: true }))
  }

  const announce: ViewProps['announce'] = (text, error) => setNotice({ text, error })
  const live = useLive({ state, token: kv.token, setToken: (token) => setKv({ token }), expire: () => setKv(SIGNED_OUT), update, announce, backup: exportFile })

  // 로그인 세션(30일 쿠키)이 살아 있고 사용자가 직접 OFF로 꺼 두지 않았으면, 새로 열어도 실시간 연결을 스스로 켠다.
  // 자동 복구일 때는 ‘실시간 연결을 켰습니다’를 알리지 않고(quiet) 바로 /api/live를 한 번 부른다.
  const wakeLive = useEffectEvent(() => {
    if (signedIn(kv) && wantsLive() && !live.on) live.start('', true)
  })
  useEffect(() => wakeLive(), [kv.connected, kv.session])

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
    if (contestId ? update('contests', toggleContest(contests, contestId)) : update('schedule', toggle(schedule, id))) setNotice(notice)
    if (!done) report({ action: 'check', itemId: id, name }, notice)
  }
  /** 검수 판정이나 재검수에 맞춰 연결된 프로젝트의 상태를 바꾼다. */
  const moveProject = (id: string, status: Status) => update('projects', { ...state.projects, [id]: { ...state.projects[id], status } })
  const requestQa: ViewProps['requestQa'] = (item) => {
    const { id: itemId, name, division } = item
    const last = qaItems(state.qa).find((i) => i.id === itemId)
    const project = last?.from && mergeProjects(state.projects).find((p) => p.id === last.linkedProject)
    const notice = { text: last ? `‘${name}’ 항목을 처음부터 다시 검수합니다.` : `‘${name}’ 검수를 요청했습니다. 검수실 큐에 더했습니다.` }
    if (update('qa', requested(state.qa, item))) setNotice(notice)
    // 판정한 뒤에 대표가 따로 바꾼 상태는 건드리지 않는다.
    if (project && project.status === statusAfter(last.verdict!, last.from!)) moveProject(project.id, last.from!)
    report({ action: 'qa_request', itemId, name, division }, notice)
  }
  const judgeQa: ViewProps['judgeQa'] = (item, verdict, reason = '') => {
    const { id: itemId, name, division, linkedProject } = item
    const project = mergeProjects(state.projects).find((p) => p.id === linkedProject)
    const to = project && statusAfter(verdict, project.status)
    const moved = project && to !== project.status
    const notice = { text: verdict === 'pass' ? `‘${name}’ 검수 통과 → CEO 결재(승인 대기)` : `‘${name}’ 반려: ${reason}` }
    if (update('qa', judged(state.qa, item, verdict, Date.now(), reason, moved ? project.status : undefined))) setNotice(notice)
    if (moved) moveProject(project.id, to!)
    report({ action: 'qa', itemId, name, division, verdict, reason }, notice)
  }
  /** 보류 전 상태로 되돌린다. KV에는 검수·승인 대기에서 나온 것이므로 승인으로 남긴다. */
  function undoHold(held: Project) {
    setStatus({ ...held, status: 'review' }, held.status, 'approve', { text: `‘${held.name}’ 보류를 되돌렸습니다 → ${STATUS_LABEL[held.status]}` })
    focusSoon(`project-${held.id}`)
  }

  function runCommand(command: ScreenCommand) {
    setCommanding(null)
    if ('theme' in command) {
      if (update('theme', command.theme)) setNotice({ text: `${command.theme === 'dark' ? '다크' : '라이트'} 모드로 바꿨습니다.` })
      return
    }
    const { go } = command
    navigate(go)
    const names = [labelOf(go.tab), go.status && STATUS_LABEL[go.status], go.division && divisionName(go.division)]
    setNotice({ text: `‘${names.filter(Boolean).join(' · ')}’ 화면을 열었습니다.` })
  }

  function openSettings() {
    setMore(false)
    settings.current!.open = true
    settings.current!.scrollIntoView?.({ block: 'nearest' }) // 이미 펴져 있으면 toggle이 일어나지 않는다.
    focusSoon('settings')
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
      ask(`지금 저장된 데이터를 파일 내용으로 모두 바꿀까요?${live.on ? ' 실시간 연결 중이라 서버와 다른 기기의 지시·승인·검수·일정도 함께 바뀝니다.' : ''}`, () => {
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
    ask('이 브라우저에 저장된 모든 변경 내용을 지울까요? 되돌릴 수 없으니 필요하면 먼저 내보내세요. 계정 점검표, 직접 추가한 앱, 개인 현황은 내보낸 파일에 들어가지 않습니다.', async () => {
      const cleared = clearState()
      setState(DEFAULTS)
      live.stop(true)
      setNotice(cleared ? { text: '모든 데이터를 초기화했습니다.' } : { text: '브라우저 저장소를 지우지 못했습니다.', error: true })
      const failed = kv.session && (await logout())
      if (failed) announce(failed, true)
    })
  }

  const shown = notice ?? (newer && !route.wall ? { text: `새 버전 v${newer}가 있어요`, error: false, held: undefined } : null)
  const noticeBar = (
    <div className="notice" role={shown?.error ? 'alert' : 'status'}>
      {shown && (
        <p className={shown.error ? 'error' : undefined}>
          <span>{shown.text}</span>
          {shown.held && (
            <button type="button" className="undo" onClick={() => undoHold(shown.held!)}>
              되돌리기
            </button>
          )}
          {!notice && <button type="button" className="undo" onClick={() => location.reload()}>새로고침</button>}
          <button type="button" onClick={() => (notice ? setNotice(null) : setNewer(undefined))} aria-label="알림 닫기">
            <Icon name="close" />
          </button>
        </p>
      )}
    </div>
  )
  const actingBadge = actingBadgeOf(state.acting, live.duty)

  const views: ViewProps = {
    state,
    update,
    now,
    announce,
    ask,
    route,
    navigate,
    link,
    decide,
    check,
    requestQa,
    judgeQa,
    instruct: (target) => setCommanding({ target }),
    openCommand: () => setCommanding({}),
    setMode,
    kv,
    setKv,
    connect,
    logout,
    live,
  }
  // `#/wall`: 크롬(헤더·탭바·푸터)을 모두 숨기고 AMOLED 검정 3칸 관제 화면만 그린다. 승인·저장 실패 같은 알림은 여기서도 보인다.
  if (route.wall)
    return (
      <>
        <Wall {...views} />
        {noticeBar}
      </>
    )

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
          <Logo />
          <h1>
            <strong>범용 비서실</strong>
          </h1>
          <a
            className={`badge mode-now acting-badge tone-${actingBadge.tone}`}
            href={hashOf('overview')}
            aria-label={`${actingBadge.detail}. 권한대행 현황 열기`}
            data-tone={actingBadge.tone}
            onClick={(e) => {
              link({ tab: 'overview' }).onClick(e)
              openActingPanel()
            }}
          >
            {actingBadge.label}
          </a>
          <span className="badge" role="img" aria-label={`앱 버전 v${version}`} data-testid="app-version">v{version}</span>
        </div>
        <button type="button" className="theme" onClick={() => update('theme', theme === 'dark' ? 'light' : 'dark')} aria-label={theme === 'dark' ? '라이트 모드로 바꾸기' : '다크 모드로 바꾸기'}>
          <Icon name={theme === 'dark' ? 'sun' : 'moon'} />
        </button>
        <button type="button" className="command-open" aria-label="명령창 열기" aria-haspopup="dialog" aria-keyshortcuts="Control+K Meta+K" onClick={() => setCommanding({})}>
          <Icon name="command" />
          <span>명령창 열기</span>
          <kbd aria-hidden="true">Ctrl/⌘ K</kbd>
        </button>
        {/* 좁은 화면에만 나오는 것은 hidden으로 두고, 그 너비의 CSS가 보이게 한다. */}
        <nav aria-label="주요 화면">
          {TABS.map((t) => (
            <a
              key={t.id}
              {...link({ tab: t.id })}
              className={t.bar ? (t.id === 'projects' && WORK.includes(tab) ? 'here' : undefined) : 'more'}
              aria-current={t.id === tab ? 'page' : undefined}
            >
              <Icon name={t.id} />
              {t.bar && t.bar !== t.label ? (
                <>
                  <span className="narrow" hidden>{t.bar}</span>
                  <span className="wide">{t.label}</span>
                </>
              ) : (
                t.label
              )}
              {t.id === 'qa' && waiting > 0 && (
                <span className="count" hidden>
                  <span aria-hidden="true">{waiting}</span> <span className="sr">대기 {waiting}건</span>
                </span>
              )}
            </a>
          ))}
          <button type="button" hidden aria-label="더보기" aria-haspopup="dialog" aria-expanded={more} aria-current={MORE.includes(tab) || undefined} onClick={() => setMore(true)}>
            <Icon name="more" />
            더보기
          </button>
        </nav>
      </header>

      <main id="main" ref={main} tabIndex={-1} className={tab === 'chat' ? 'chat-main' : undefined}>
        {WORK.includes(tab) && (
          <ul className="work" aria-label="업무 화면 전환" hidden>
            {WORK.map((id) => (
              <li key={id}>
                <a {...link({ tab: id })} aria-current={id === tab ? 'page' : undefined}>
                  {id === 'media' ? '미디어' : labelOf(id)}
                </a>
              </li>
            ))}
          </ul>
        )}
        {tab !== 'chat' && tab !== 'overview' && tab !== 'org' && <UnitNav route={route} link={link} />}
        <View {...views} />
      </main>

      <footer>
        {/* 화면을 옮기면 다시 접고, 펴면 탭바에 가리지 않게 끌어올린다. */}
        <details key={tab} ref={settings} onToggle={(e) => e.currentTarget.open && e.currentTarget.scrollIntoView?.({ block: 'nearest' })}>
          <summary id="settings">
            저장 안내·설정 <span>v{version}</span>
          </summary>
          <p>변경 내용은 이 브라우저에 저장합니다. 상황판에서 실시간 연결을 켜면 지시·승인·검수·일정·법무 체크·릴레이 단계를 서버 DB에도 저장해 다른 기기와 맞추고, 연결한 AI가 맡은 지시를 읽고 결과를 보고합니다. 앱을 열 때는 로그인 상태와 새 버전을 확인하고, 로그인했으면 상황판의 보고, 진행 중 지시, AI 쪽지와 알림 상태도 불러옵니다. 로그인해 KV에 연결했을 때만 동기화·결재·지시·검수·일정 완료·운영 모드를 이 사이트의 서버에도 남깁니다. 스마트폰 알림은 상황판과 보안실에서 켜고 끕니다.</p>
          <div className="form-actions">
            <button type="button" onClick={exportFile}>JSON 내보내기</button>
            <button type="button" onClick={() => fileInput.current?.click()}>JSON 가져오기</button>
            <input ref={fileInput} type="file" accept=".json,application/json" hidden onChange={importFile} data-testid="import" />
            <button type="button" onClick={resetAll}>전체 데이터 초기화</button>
          </div>
        </details>
      </footer>

      {strayed && (
        <button type="button" className="to-wall" onClick={toWall}>
          벽으로
        </button>
      )}
      {noticeBar}

      {more && <MoreSheet items={MORE.map((id) => ({ id, label: labelOf(id) }))} tab={tab} link={link} onSettings={openSettings} onClose={() => setMore(false)} />}
      {commanding && (
        <CommandPanel
          log={state.commands ?? []}
          save={(log) => update('commands', log)}
          run={runCommand}
          ask={ask}
          target={commanding.target}
          acting={state.acting}
          kv={kv}
          now={now}
          connect={connect}
          logout={logout}
          live={live}
          posts={posts}
          setPosts={setPosts}
          send={(body) => record(state.mode === 'duet' ? { ...body, mode: 'assist' } : body)}
          load={kv.connected ? loadCommands : undefined}
          link={link}
          navigate={navigate}
          onClose={() => setCommanding(null)}
        />
      )}
      {question && <ConfirmDialog text={question.text} onConfirm={question.action} onClose={() => setQuestion(null)} />}
    </>
  )
}
