// 24시간 무인 폴백 엔진의 모양과 순수 로직. 서버(functions/api/failover.ts) · 알람 Worker(worker/index.ts) · 앱(/wall.html)이 함께 쓴다.
// 피클의 신호가 기준 시간 넘게 끊기면 0원 AI로 미읽음 쪽지를 요약·분류하고, 대기 지시 초안과 마감 경보를 만들어 KV와 쪽지(/api/relay)에 남긴다.
import type { LeadId } from './agents'
import { isLead } from './agents'
import { isRecord } from './logic'

/** KV 한 칸에 마지막 점검·부재 구간·지난 실행·처리한 id를 둔다. */
export const FAILOVER_KEY = 'hq:failover'
/** 피클의 마지막 신호로부터 이만큼 지나면 무인 폴백이 깨어난다. 5분 알람을 더해도 25분 안이라, 한 번 거절돼도 30분 안에 듀엣을 깨운다. */
export const FAILOVER_AFTER_MS = 20 * 60_000
/** 알람 Worker가 깨어나는 주기(분). worker/index.ts의 nextWake와 같은 폭이다. */
export const FAILOVER_EVERY_MINUTES = 5
/** 확인 시각(checkedAt)을 KV에 다시 적는 최소 간격. 아무 일이 없을 때 KV 쓰기를 아낀다. */
export const FAILOVER_CHECK_RECORD_MS = 30 * 60_000
/** 피클 부재가 이어지는 동안 마감·대기 경보를 다시 요약하는 간격. */
export const FAILOVER_RADAR_EVERY_MS = 6 * 3_600_000
/** 한 번에 요약할 미읽음 쪽지 수. 0원 AI 체인이 한 응답에 3줄까지만 남기므로 쪽지 하나당 한 번씩 묻는다. */
export const FAILOVER_RELAY_BATCH = 3
/** 상태 KV에 남기는 지난 실행 기록 수. */
export const FAILOVER_RUNS_KEEP = 5
/** 처리한 쪽지·지시 id를 기억하는 상한. */
export const FAILOVER_HANDLED_MAX = 100

export const FAILOVER_PROVIDERS = ['workers-ai', 'groq', 'openrouter', 'gemini', 'rule', 'none'] as const
export type FailoverProvider = (typeof FAILOVER_PROVIDERS)[number]
/** auto는 실제 피클 부재, force-test는 대표 토큰으로 강제로 돌린 시험 실행이다. */
export const FAILOVER_TRIGGERS = ['auto', 'force-test'] as const
export type FailoverTrigger = (typeof FAILOVER_TRIGGERS)[number]

/** 실제로 남긴 결과 수. 거짓 완료 금지: AI 호출이 실패해 아무것도 저장되지 않았으면 0 그대로다. */
export interface FailoverProcessed {
  /** 요약·분류해 쪽지로 남긴 미읽음 쪽지 수 */
  relay: number
  /** 자율 판단(초안)을 남긴 대기 지시 수 */
  commands: number
  /** 마감·대기 경보를 요약해 남긴 횟수 */
  radar: number
  /** 인수인계 경보를 남긴 횟수 */
  alert: number
  /** 클로드 듀엣의 예약을 실행시킨 횟수 */
  wake: number
}

export interface FailoverRun {
  at: string
  trigger: FailoverTrigger
  /** 실제 결과를 남기고 오류 없이 끝났는지. 실패하거나 아무것도 남기지 못하면 false. */
  ok: boolean
  /** 요약을 만든 0원 AI(주요 호출). 규칙만 썼으면 rule, 부르지 않았으면 none. */
  by: FailoverProvider
  model?: string
  /** 이때 지금 총괄 */
  acting: LeadId
  ms: number
  processed: FailoverProcessed
  /** 실패한 단계. 예: ai_failed, triage_failed, alert_failed */
  error?: string
  /** 이 실행이 쪽지로 남긴 메시지 id */
  messageIds?: string[]
}

/** 피클이 끊긴 구간(에피소드). 피클이 돌아오면 닫힌다. */
export interface FailoverEpisode {
  startedAt: string
  /** 인수인계 경보를 남긴 시각. 남기지 못했으면 null 그대로 둔다. */
  alertedAt: string | null
  /** 마감·대기 경보를 마지막으로 요약한 시각 */
  radarAt: string | null
  /** 강제 시험(force-test)으로 연 구간이면 true. 실제 부재로 세지 않는다. */
  forced?: boolean
}

export interface FailoverState {
  checkedAt: string | null
  episode: FailoverEpisode | null
  last: FailoverRun | null
  runs: FailoverRun[]
  handledRelay: string[]
  handledCommands: string[]
}

export const emptyFailoverState = (): FailoverState => ({ checkedAt: null, episode: null, last: null, runs: [], handledRelay: [], handledCommands: [] })

const stampOrNull = (v: unknown) => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? v : null)

function cleanCounts(v: unknown): FailoverProcessed {
  const r = isRecord(v) ? v : {}
  const n = (x: unknown) => (typeof x === 'number' && Number.isInteger(x) && x >= 0 && x <= 100 ? x : 0)
  return { relay: n(r.relay), commands: n(r.commands), radar: n(r.radar), alert: n(r.alert), wake: n(r.wake) }
}

/** KV에서 읽은 실행 기록 한 건을 믿을 수 있는 모양만 남긴다. 깨진 값이면 null. */
export function cleanFailoverRun(raw: unknown): FailoverRun | null {
  if (!isRecord(raw)) return null
  const at = stampOrNull(raw.at)
  const acting = raw.acting
  const trigger = raw.trigger === 'force-test' ? 'force-test' : 'auto'
  const by = (FAILOVER_PROVIDERS as readonly string[]).includes(String(raw.by)) ? (raw.by as FailoverProvider) : 'none'
  if (!at || !isLead(acting)) return null
  const ids = Array.isArray(raw.messageIds) ? raw.messageIds.filter((x): x is string => typeof x === 'string' && x.length > 0 && x.length <= 80).slice(0, 5) : []
  return {
    at,
    trigger,
    ok: raw.ok === true,
    by,
    ...(typeof raw.model === 'string' && raw.model ? { model: raw.model.slice(0, 80) } : {}),
    acting,
    ms: typeof raw.ms === 'number' && Number.isFinite(raw.ms) && raw.ms >= 0 ? Math.min(600_000, Math.round(raw.ms)) : 0,
    processed: cleanCounts(raw.processed),
    ...(typeof raw.error === 'string' && raw.error ? { error: raw.error.slice(0, 60) } : {}),
    ...(ids.length ? { messageIds: ids } : {}),
  }
}

function cleanEpisode(raw: unknown): FailoverEpisode | null {
  if (!isRecord(raw)) return null
  const startedAt = stampOrNull(raw.startedAt)
  if (!startedAt) return null
  return {
    startedAt,
    alertedAt: stampOrNull(raw.alertedAt),
    radarAt: stampOrNull(raw.radarAt),
    ...(raw.forced === true ? { forced: true } : {}),
  }
}

const idList = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.length > 0 && x.length <= 120).slice(-FAILOVER_HANDLED_MAX) : [])

/** KV의 hq:failover 값을 믿을 수 있는 상태로 정리한다. 없거나 깨졌으면 빈 상태. */
export function cleanFailoverState(raw: unknown): FailoverState {
  if (!isRecord(raw)) return emptyFailoverState()
  const runs = (Array.isArray(raw.runs) ? raw.runs : [])
    .map(cleanFailoverRun)
    .filter((r): r is FailoverRun => r !== null)
    .slice(-FAILOVER_RUNS_KEEP)
  const last = cleanFailoverRun(raw.last) ?? runs.at(-1) ?? null
  return {
    checkedAt: stampOrNull(raw.checkedAt),
    episode: cleanEpisode(raw.episode),
    last,
    runs,
    handledRelay: idList(raw.handledRelay),
    handledCommands: idList(raw.handledCommands),
  }
}

/** GET /api/handover와 화면에 싣는 무인 폴백 상태. 비밀값·원문 쪽지는 담지 않는다. */
export interface FailoverStatus {
  engine: 'unattended-failover'
  /** 피클 신호가 이만큼(분) 끊기면 깨어난다 */
  thresholdMinutes: number
  /** Worker가 깨어나 확인하는 주기(분) */
  checkEveryMinutes: number
  /** 피클 부재로 무인 폴백이 가동 중인 구간인지(강제 시험은 세지 않는다) */
  active: boolean
  episodeStartedAt: string | null
  handoffAlertAt: string | null
  /** Worker가 마지막으로 깨어나 상태를 확인한 시각. 아직 없으면 null */
  checkedAt: string | null
  /** 마지막 실제 처리 실행. 처리한 것이 없으면 null 그대로 둔다(거짓 완료 금지). */
  last: FailoverRun | null
  /** 최근 실행 기록(최신순 아님, 오래된 것 → 새 것) */
  recentRuns: FailoverRun[]
}

export function failoverStatusOf(state: FailoverState): FailoverStatus {
  return {
    engine: 'unattended-failover',
    thresholdMinutes: FAILOVER_AFTER_MS / 60_000,
    checkEveryMinutes: FAILOVER_EVERY_MINUTES,
    active: Boolean(state.episode && !state.episode.forced),
    episodeStartedAt: state.episode?.startedAt ?? null,
    handoffAlertAt: state.episode?.alertedAt ?? null,
    checkedAt: state.checkedAt,
    last: state.last,
    recentRuns: state.runs.slice(-3),
  }
}

/** /wall.html 상태 줄에 붙는 한 조각. 예: '무인엔진 OK · 07:10', '무인엔진 시험 OK · 07:10', '무인엔진 오류 · 07:10', '무인엔진 대기' */
export function failoverLabel(status: FailoverStatus | null | undefined, hhmm: (iso: string) => string): string {
  const last = status?.last
  if (!last) return '무인엔진 대기'
  const time = hhmm(last.at)
  if (!last.ok) return `무인엔진 오류 · ${time}`
  return `무인엔진 ${last.trigger === 'force-test' ? '시험 OK' : 'OK'} · ${time}`
}
