import { useEffect, useRef, useState, type ChangeEvent, type ReactNode } from 'react'
import { version } from '../package.json'
import ConfirmDialog from './ConfirmDialog'
import { hashOf, type TabId } from './history'
import { kstDate } from './logic'
import { useTab } from './navigation'
import { DEFAULTS, clearState, exportJson, loadState, parseImport, saveKey, KEYS, type Key, type State } from './storage'
import Charter from './views/Charter'
import Contests from './views/Contests'
import Overview from './views/Overview'
import Projects from './views/Projects'
import Video from './views/Video'

const TABS: { id: TabId; icon: string; label: string; View: (props: ViewProps) => ReactNode }[] = [
  { id: 'overview', icon: 'M9 3h6v5H9zM3 16h6v5H3zM15 16h6v5h-6zM12 8v4M6 16v-4h12v4', label: '개요', View: Overview },
  { id: 'projects', icon: 'M4 4h4v16H4zM10 4h4v10h-4zM16 4h4v13h-4z', label: '프로젝트', View: Projects },
  { id: 'contests', icon: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4', label: '공모전', View: Contests },
  { id: 'video', icon: 'M3 5h18v14H3zM10 9l5 3-5 3z', label: '영상제작', View: Video },
  { id: 'charter', icon: 'M6 3h9l4 4v14H6zM15 3v4h4M9 12h7M9 16h7', label: '헌법·SOP', View: Charter },
]

export interface ViewProps {
  state: State
  update: <K extends Key>(key: K, value: State[K]) => void
  announce: (text: string) => void
  /** 확인창을 띄우고 ‘확인’을 누르면 action을 부른다. */
  ask: (text: string, action: () => void) => void
  now: number
}

const systemTheme = () => (window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')

const Icon = ({ d }: { d: string }) => (
  <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={d} />
  </svg>
)
const ICONS = {
  sun: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4',
  moon: 'M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5Z',
  download: 'M12 3v12M7 10l5 5 5-5M4 20h16',
  upload: 'M12 15V3M7 8l5-5 5 5M4 20h16',
}

export default function App() {
  const [initial] = useState(loadState)
  const [state, setState] = useState(initial.state)
  const [tab, navigate] = useTab()
  const { View } = TABS.find((t) => t.id === tab)!
  const [now, setNow] = useState(Date.now)
  const [notice, setNotice] = useState<{ text: string; error?: boolean } | null>(() =>
    initial.corrupted.length ? { text: `저장 데이터 일부가 손상되어 기본값으로 열었습니다: ${initial.corrupted.join(', ')}`, error: true } : null,
  )
  const [question, setQuestion] = useState<{ text: string; action: () => void } | null>(null)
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
    const timer = setTimeout(() => setNotice(null), 5000)
    return () => clearTimeout(timer)
  }, [notice])

  const update: ViewProps['update'] = (key, value) => {
    setState((s) => ({ ...s, [key]: value }))
    if (!saveKey(key, value)) setNotice({ text: '브라우저에 저장하지 못했습니다. 저장 공간이나 비공개 모드를 확인하세요.', error: true })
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
        setState(next)
        const saved = KEYS.map((key) => saveKey(key, next[key])).every(Boolean)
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
        </div>
        <nav aria-label="주요 화면">
          {TABS.map((t) => (
            <a
              key={t.id}
              href={hashOf(t.id)}
              aria-current={t.id === tab ? 'page' : undefined}
              onClick={(e) => {
                if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return // 새 탭·창으로 열기는 브라우저에 맡긴다.
                e.preventDefault()
                navigate(t.id)
              }}
            >
              <Icon d={t.icon} />
              {t.label}
            </a>
          ))}
        </nav>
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
        <View state={state} update={update} now={now} announce={(text) => setNotice({ text })} ask={ask} />
      </main>

      <footer>
        <p>모든 변경 내용은 이 브라우저에만 저장됩니다. 서버로 보내지 않습니다.</p>
        <button type="button" className="danger" onClick={resetAll}>
          전체 데이터 초기화
        </button>
        <span>v{version}</span>
      </footer>

      <div className="notice" role={notice?.error ? 'alert' : 'status'}>
        {notice && (
          <p className={notice.error ? 'error' : undefined}>
            {notice.text}
            <button type="button" onClick={() => setNotice(null)} aria-label="알림 닫기">
              ✕
            </button>
          </p>
        )}
      </div>

      {question && <ConfirmDialog text={question.text} onConfirm={question.action} onClose={() => setQuestion(null)} />}
    </>
  )
}
