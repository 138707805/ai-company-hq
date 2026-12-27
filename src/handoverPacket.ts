// 4각 교대근무 자동 인수인계 패킷. 피클 → 클로드 듀엣 → 뮤즈 → GPT 닷츠가 교대할 때 같은 공유 장부를 본다.
// 서버(GET /api/handover, MCP hq_get_handover)와 앱의 ‘인수인계 패킷’ 미리보기가 이 함수 하나를 함께 쓴다.
// 개인 현황(personal)과 비밀값은 만들지 않는다. 넘기는 기록은 명령·운영 모드·인수인계 메모뿐이다.
import { RANKS, type LeadId } from './agents'
import { MODES, isMode, modeOf, type ModeId } from './data'
import { cleanNote, cleanText, isRecord, kstMinute } from './logic'

/** 절대 금지선. 4순위까지 모든 교대 AI가 지키는 공통 경계다. */
export const FORBIDDEN = [
  '0원 모드 — 유료 API·크레딧·결제 금지',
  '전화 — 모든 전화 발신은 CEO 선승인',
  '외부 최종 발송 — 메일·문자·게시글·제출은 CEO 선승인',
  '소속기관 승인 — 승인이 필요한 제출은 CEO 선승인 없이 금지',
  '삭제 — 계정·데이터·파일 삭제 금지',
] as const

export const PACKET_KEY = 'hq:handover'
export const PACKET_VERSION = 1
const IN_PROGRESS_MAX = 20
export const RECENT_MAX = 5
const TEXT_MAX = 400
const NOTE_MAX = 500

export interface PacketCommand {
  id: string
  at: string
  text: string
  status: 'queued' | 'running' | 'done' | 'blocked' | 'cancelled' | 'rejected'
  division?: string
  tool?: string
  ai?: string[]
  note?: string
  updatedAt?: string
}

export interface HandoverPacket {
  kind: 'handover-packet'
  version: number
  at: string
  kst: string
  /** 4각 교대근무 서열. 1순위 피클 → 2순위 클로드 듀엣 → 3순위 뮤즈 → 4순위 GPT 닷츠. 어사이드는 서열 밖. */
  rank: { rank: number; id: LeadId; name: string; channel: 'code' | 'mcp' }[]
  mode: ModeId
  /** 지금 총괄(실시간 신호로 정해진 값이 있을 때만) */
  acting: { ai: LeadId; name: string; auto: boolean } | null
  /** 현재 진행 중 명령(대기·진행) */
  inProgress: PacketCommand[]
  /** 최근 완료 명령 */
  recentDone: PacketCommand[]
  /** 최근 보류 명령 */
  recentBlocked: PacketCommand[]
  /** 절대 금지선 */
  forbidden: string[]
  /** 앞의 AI가 남긴 인수인계 메모(D1 handoff:now) */
  handoff: { ai: string; at: string; text: string } | null
  /** 공유 장부에 따로 적어 둔 메모(hq:handover) */
  note: string | null
  /** 교대 시 먼저 볼 일 한 줄 */
  firstStep: string
}

const STATUSES = ['queued', 'running', 'done', 'blocked', 'cancelled', 'rejected'] as const

/** KV 명령 기록에서 인수인계에 쓸 안전한 칸만 추린다. */
export function packetCommand(raw: unknown): PacketCommand | null {
  if (!isRecord(raw) || raw.action !== 'instruct') return null
  const id = cleanText(raw.id, 200)
  const text = cleanText(raw.text, TEXT_MAX)
  if (!id || !text) return null
  const status = typeof raw.status === 'string' && (STATUSES as readonly string[]).includes(raw.status) ? (raw.status as PacketCommand['status']) : 'queued'
  const note = cleanNote(raw.note).slice(0, NOTE_MAX)
  const updatedAt = cleanText(raw.updatedAt, 40)
  const division = cleanText(raw.division, 40)
  const tool = cleanText(raw.tool, 200)
  const ai = Array.isArray(raw.ai) ? raw.ai.filter((x): x is string => typeof x === 'string' && x.length <= 40).slice(0, 3) : []
  const at = cleanText(raw.at, 40)
  return {
    id,
    at,
    text,
    status,
    ...(division && { division }),
    ...(tool && { tool }),
    ...(ai.length && { ai }),
    ...(note && { note }),
    ...(updatedAt && { updatedAt }),
  }
}

const stamp = (c: PacketCommand) => Date.parse(c.updatedAt ?? c.at) || 0

/** KV 명령 목록·운영 모드·인수인계 메모로 공유 패킷을 만든다. */
export function buildHandoverPacket({
  commands,
  mode,
  acting,
  handoff,
  note,
  now,
  version = PACKET_VERSION,
}: {
  commands: unknown
  mode?: ModeId
  acting?: { ai: LeadId; name: string; auto: boolean } | null
  handoff?: { ai: string; at: string; text: string } | null
  note?: string | null
  now: number
  version?: number
}): HandoverPacket {
  const list = (Array.isArray(commands) ? commands : [])
    .slice(-200)
    .map(packetCommand)
    .filter((c): c is PacketCommand => c !== null)
  const byNewest = [...list].sort((a, b) => stamp(b) - stamp(a))
  const inProgress = byNewest.filter((c) => c.status === 'queued' || c.status === 'running').slice(0, IN_PROGRESS_MAX)
  const recentDone = byNewest.filter((c) => c.status === 'done').slice(0, RECENT_MAX)
  const recentBlocked = byNewest.filter((c) => c.status === 'blocked').slice(0, RECENT_MAX)
  const cleanMode = isMode(mode) ? mode : MODES[0].id
  const cleanHandoff = handoff && isRecord(handoff) && typeof handoff.text === 'string' && handoff.text.trim() ? { ai: cleanText(handoff.ai, 40), at: cleanText(handoff.at, 40), text: cleanText(handoff.text, 2000) } : null
  const cleanNote = typeof note === 'string' ? cleanText(note, NOTE_MAX) : ''
  const firstStep =
    inProgress.length > 0
      ? `진행 중 명령 ${inProgress.length}건 중 가장 오래 기다린 ‘${cleanText(inProgress.at(-1)!.text, 60)}’부터 이어갑니다.`
      : recentBlocked.length > 0
        ? `진행 중 명령은 없고 보류 ${recentBlocked.length}건이 대표 승인을 기다립니다. 승인 없이 실행하지 않습니다.`
        : '진행 중 명령이 없습니다. 최근 보고를 확인하고 다음 지시를 기다립니다.'
  return {
    kind: 'handover-packet',
    version,
    at: new Date(now).toISOString(),
    kst: kstMinute(now),
    rank: RANKS.map((a) => ({ rank: a.rank, id: a.id, name: a.name, channel: a.id === 'dots' ? ('mcp' as const) : ('code' as const) })),
    mode: cleanMode,
    acting: acting ? { ai: acting.ai, name: acting.name, auto: acting.auto } : null,
    inProgress,
    recentDone,
    recentBlocked,
    forbidden: [...FORBIDDEN],
    handoff: cleanHandoff,
    note: cleanNote || null,
    firstStep,
  }
}

/** 화면에 보여 줄 운영 모드 이름 */
export const packetModeName = (id: ModeId) => modeOf(id).name
