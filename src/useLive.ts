import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { aiName, type LeadId, type AssistantId } from './agents'
import type { ViewProps } from './App'
import type { LiveAutonomy } from './autonomy'
import type { Probe, Probes } from './diagnose'
import { api } from './kv'
import { agentKey, compare, exchange, flatten, helper, loadSync, merge, pending, isPinned, pinActing, portion, readActing, type Change, type Items, type LiveActing, type LiveAgent, type LiveCheck, type LiveEvent } from './live'
import { isRecord } from './logic'
import { SYNC, loadState, type Key, type State } from './storage'

const EVERY = 30_000
/**
 * 실시간 연결은 로그인한 세션이면 기본 ON이다. 사용자가 직접 ‘연결 끊기’로 OFF를 눌렀을 때만 `'0'`을 남겨 새로고침·재진입에도 OFF를 지킨다.
 * (예전에는 켰던 기기만 `'1'`을 남겨 다시 열면 켜졌다. 이제 기본값이 ON이라 `'0'`만 본다.)
 */
export const LIVE_PREF = 'ceo-hq.live.v1'
const wantsLive = () => {
  try {
    return localStorage.getItem(LIVE_PREF) !== '0'
  } catch {
    return true
  }
}
const rememberLive = (on: boolean) => {
  try {
    if (on) localStorage.setItem(LIVE_PREF, '1')
    else localStorage.setItem(LIVE_PREF, '0')
  } catch {
    // 저장하지 못해도 이번 화면의 연결은 그대로 쓴다.
  }
}
export { wantsLive }

/** 새로고침·재진입 직후 헤더와 조직도가 ‘총괄 미확인’ / ‘실시간 연결을 켜면 확인합니다’로 깜빡이지 않게, 마지막으로 확인한 총괄을 이 기기에만 기억한다. */
const DUTY_PREF = 'ceo-hq.duty.v1'
export { DUTY_PREF }
function cachedDuty(): LiveActing | null {
  try {
    const raw = localStorage.getItem(DUTY_PREF)
    const parsed: unknown = raw ? JSON.parse(raw) : null
    return isRecord(parsed) ? readActing(parsed) : null
  } catch {
    return null
  }
}
function rememberDuty(duty: LiveActing | null) {
  try {
    if (duty) localStorage.setItem(DUTY_PREF, JSON.stringify(duty))
  } catch {
    // 저장하지 못해도 이번 화면의 표시는 그대로 쓴다.
  }
}
function forgetDuty() {
  try {
    localStorage.removeItem(DUTY_PREF)
  } catch {
    // 지우지 못해도 연결 상태는 그대로 쓴다.
  }
}

interface Live {
  on: boolean
  /** 서버에서 마지막으로 받은 시각(ISO). 받은 적이 없으면 없다. */
  at?: string
  error?: string
  /** 서버와 이 브라우저에서 서로 다르게 고친 항목 수. 대표가 고를 때까지 연결을 멈춘다. */
  clash?: number
  events: LiveEvent[]
  agents: LiveAgent[]
  checks: LiveCheck[]
  /** 서버가 신호로 정한 지금 총괄. 받은 적이 없으면 null */
  duty: LiveActing | null
  /** v2.26.0 서버가 실어 준 3색 자율 판단 정책과 최근 기록. 없으면 null */
  autonomy: LiveAutonomy | null
}
export interface LiveControl extends Live {
  probes: Probes
  /** quiet면 ‘실시간 연결을 켰습니다’를 알리지 않는다. 새로고침·재진입 자동 복구 때 쓴다. */
  start: (token: string, quiet?: boolean) => void
  /** 사용자가 끄면 OFF를 기억한다(`'0'`). keep이면 이번만 멈추고 기억은 살린다(로그아웃·초기화). */
  stop: (keep?: boolean) => void
  /** 다르게 고친 항목을 어느 쪽에 맞출지 고르고 다시 연결한다. */
  settle: (side: 'server' | 'mine') => void
  /** AI의 연결 코드(서열 3종)나 MCP 키(aside·dots)를 만들거나 끊는다. 만들었으면 코드를, 실패했으면 null을 준다. */
  setAgent: (ai: AssistantId, on: boolean) => Promise<string | null>
  /** 총괄을 한 AI로 고정하거나(ai) 자동 복귀로 되돌린다(null). 서버의 답에서 바뀐 것을 확인했을 때만 true다. */
  pin: (ai: LeadId | null) => Promise<boolean>
  /** GPT 검수나 Gemini 조사를 맡기고 바로 새로 읽는다. */
  call: (path: 'review' | 'research', body: { id: string; text?: string }) => Promise<void>
  /** 30초를 기다리지 않고 지금 한 번 맞춘다. */
  refresh: () => Promise<void>
  /** 서버를 한 번 더 읽고 KV를 확인한다. 아무것도 쓰지 않고, 받은 항목도 넣지 않는다. */
  diagnose: () => Promise<Probes>
}
const OFF: Live = { on: false, events: [], agents: [], checks: [], duty: null, autonomy: null }

/** 걸린 시간을 함께 잰다. */
async function timed<T extends { error?: string }>(ask: Promise<T>): Promise<[T, Probe]> {
  const started = performance.now()
  const reply = await ask
  return [reply, { ok: !reply.error, ms: Math.round(performance.now() - started), error: reply.error }]
}

interface Props extends Pick<ViewProps, 'state' | 'update' | 'announce'> {
  token: string
  setToken: (token: string) => void
  /** 서버가 401을 주면 로그인 표시를 푼다. */
  expire: () => void
  /** 지금 내용을 JSON 파일로 내려받는다. */
  backup: () => void
}

/** 연결한 동안 화면이 보일 때만 30초마다, 그리고 항목을 고칠 때마다 서버와 맞춘다. */
export function useLive({ state, token, setToken, expire, update, announce, backup }: Props): LiveControl {
  // 새로고침 직후 첫 화면부터 마지막으로 확인한 총괄을 보여 줘 ‘총괄 미확인’ 깜빡임을 없앤다.
  const [live, setLive] = useState<Live>(() => ({ ...OFF, duty: cachedDuty() }))
  const [called, setCalled] = useState(0)
  const [probes, setProbes] = useState<Probes>({})
  const busy = useRef<Promise<unknown> | null>(null)
  /** 총괄을 바꿀 때마다 는다. 바꾸기 전에 물어본 늦은 답이 바뀐 총괄을 되돌려 보이지 않게 한다. */
  const pins = useRef(0)
  const choice = useRef<'server' | 'mine' | null>(null)
  /** 자동 복구(새로고침·재진입)로 켠 것이면 첫 응답이 와도 ‘실시간 연결을 켰습니다’를 알리지 않는다. */
  const quietStart = useRef(false)
  const halt = (error: string) => {
    setLive((l) => ({ ...l, on: false, error }))
    announce(error, true) // 다른 화면에 있어도 알린다.
  }

  const receive = useEffectEvent(({ rev, base }: { rev: number; base: Items }, sent: Change[], pinned: number, { data, error, denied }: Awaited<ReturnType<typeof exchange>>) => {
    if (!live.on) return // 기다리는 동안 끊었다.
    if (denied) expire()
    if (error && denied && live.at) return halt(error)
    if (!data) return setLive((l) => ({ ...l, error, on: Boolean(l.at) })) // 한 번이라도 연결됐으면 다음 차례에 다시 받는다.
    if (data.rev < rev) {
      localStorage.removeItem(SYNC) // 서버 DB를 새로 만들었다. 다음 차례에 이 브라우저의 것을 모두 다시 올린다.
      return setLive((l) => ({ ...l, at: data.at, error: undefined }))
    }
    const { state: now } = loadState()
    const { apply, clash } = compare(base, sent, flatten(now), data.items)
    const side = choice.current
    choice.current = null
    if (clash.length && !side) {
      setLive((l) => ({ ...l, on: false, error: undefined, clash: clash.length }))
      return announce(`서버와 다르게 고친 항목이 ${clash.length}건 있어 실시간 연결을 멈췄습니다. 개요에서 어느 쪽에 맞출지 골라 주세요.`, true)
    }
    let next: Partial<State>
    try {
      next = merge(now, side === 'server' ? [...apply, ...clash] : apply)
    } catch {
      return halt('서버 자료의 형식이 이 화면과 맞지 않습니다. 새로고침한 뒤 다시 연결해 주세요')
    }
    for (const [key, value] of data.items) value === null ? delete base[key] : (base[key] = value)
    // 상태를 먼저 저장한다. 맞춘 내용만 저장되면 없는 항목을 지운 것으로 보고 서버에서도 지운다.
    const saved = (Object.keys(next) as Key[]).every((key) => update(key, next[key]))
    try {
      if (!saved) throw new Error('full')
      localStorage.setItem(SYNC, JSON.stringify({ rev: data.rev, base }))
    } catch {
      return halt('브라우저에 저장하지 못해 실시간 연결을 멈췄습니다. 저장 공간이나 비공개 모드를 확인해 주세요')
    }
    if (!live.at) {
      if (!quietStart.current) announce('실시간 연결을 켰습니다.')
      quietStart.current = false
    }
    const duty = pinned === pins.current ? data.duty : live.duty
    rememberDuty(duty)
    setLive({ on: true, at: data.at, events: data.events, agents: data.agents, checks: data.checks, duty, autonomy: data.autonomy ?? null })
  })

  const sync = useEffectEvent(async () => {
    if (busy.current || document.hidden) return
    // 다른 탭이 방금 저장한 것을 이 탭의 늦은 상태로 되돌리지 않게, 맞춘 내용 다음에 저장된 상태를 읽는다.
    let last = loadSync()
    const { state: now, corrupted } = loadState()
    if (corrupted.length) last = loadSync() // 맞추는 키가 손상됐으면 loadState가 비웠다. 읽지 못한 항목을 지운 것으로 보내지 않고 서버에서 다시 받는다.
    const sent = portion(pending(last.base, flatten(now)))
    const pinned = pins.current
    const asked = timed(exchange(token, last.rev, sent))
    busy.current = asked
    const [reply, probe] = await asked
    busy.current = null
    setProbes((p) => ({ ...p, live: probe }))
    receive(last, sent, pinned, reply)
  })

  useEffect(() => {
    if (!live.on) return
    const run = () => void sync()
    run()
    const timer = setInterval(run, EVERY)
    document.addEventListener('visibilitychange', run)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', run)
    }
  }, [live.on, called])

  // 고친 것은 1초 뒤에 올린다. 한 번에 다 못 올렸거나 올리는 동안 또 고쳤으면 이어서 올린다.
  useEffect(() => {
    if (!live.on || !live.at || !pending(loadSync().base, flatten(state)).length) return
    const timer = setTimeout(() => void sync(), 1000)
    return () => clearTimeout(timer)
  }, [live.on, live.at, state])

  return {
    ...live,
    probes,
    start: (next, quiet = false) => {
      choice.current = null
      quietStart.current = quiet
      setProbes({})
      setToken(next)
      rememberLive(true)
      setLive({ ...OFF, on: true, duty: cachedDuty() })
    },
    stop: (keep) => {
      if (!keep) rememberLive(false)
      quietStart.current = false
      forgetDuty()
      setLive(OFF)
    },
    settle: (side) => {
      if (side === 'server') backup()
      choice.current = side
      setLive((l) => ({ ...l, on: true, clash: undefined }))
    },
    setAgent: async (ai, on) => {
      const { data, error } = await agentKey(token, ai, on)
      if (error) announce(error, true)
      if (!data) return null
      setLive((l) => ({ ...l, agents: [...l.agents.filter((a) => a.id !== ai), ...(on ? [{ id: ai, seen: null }] : [])] }))
      return on ? String(data.code) : ''
    },
    pin: async (ai) => {
      const { data, error } = await pinActing(token, ai)
      pins.current++
      const duty = data && readActing(data)
      if (duty) {
        rememberDuty(duty) // 새로고침해도 바뀐 총괄을 첫 화면부터 보여 준다.
        setLive((l) => ({ ...l, duty }))
      }
      if (!duty || !isPinned(duty, ai)) {
        announce(error ?? '서버가 총괄을 바꿨다고 확인해 주지 않았습니다. 지금 총괄을 다시 읽습니다.', true)
        setCalled((n) => n + 1) // 답만 늦고 서버에서는 바뀌었을 수 있다.
        return false
      }
      announce(ai ? `총괄을 ${aiName(ai)}${ai === 'claude' ? '으로' : '로'} 고정했습니다. 풀 때까지 신호가 끊겨도 바뀌지 않습니다.` : '고정을 풀었습니다. 신호가 있는 가장 높은 순위가 총괄을 맡습니다.')
      return true
    },
    call: async (path, body) => {
      const { error } = await helper(token, path, body)
      if (error) announce(error, true)
      setCalled((n) => n + 1)
    },
    refresh: async () => {
      await busy.current // 이미 받는 중이면 누르기 전의 답일 수 있어, 끝난 뒤에 한 번 더 받는다.
      if (live.on) await sync()
    },
    diagnose: async () => {
      const [[{ data }, liveProbe], [state, kvProbe]] = await Promise.all([timed(exchange(token, loadSync().rev, [])), timed(api('state', token))])
      const updatedAt = state.data?.updatedAt
      const result: Probes = { live: liveProbe, kv: { ...kvProbe, ...(typeof updatedAt === 'string' && { updatedAt }) } }
      setProbes(result)
      // 항목(items)은 다음 차례의 폴링이 받는다. 여기서는 읽기만 하는 값만 새로 고친다.
      if (data) {
        if (data.duty) rememberDuty(data.duty)
        setLive((l) => (l.on && l.at ? { ...l, at: data.at, error: undefined, events: data.events, agents: data.agents, checks: data.checks, duty: data.duty, autonomy: data.autonomy ?? null } : l))
      }
      return result
    },
  }
}
