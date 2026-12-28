// 서버의 명령 기록(GET /api/commands)에 있는 처리 상태를 이 브라우저의 업무 지시와 잇는다.
import { cleanArtifacts, type Artifact } from './artifact'
import type { Command } from './commands'
import { cleanNote, cleanText, isRecord } from './logic'

export interface RemoteCommand {
  id: string
  at: string
  text: string
  /** 서버가 준 값 그대로. 화면에는 statusOf로 바꿔 보여 준다. */
  status: string
  note: string
  /** 결과물(영상·이미지·문서·링크). 있으면 앱 안에서 바로 미리 본다. */
  artifacts?: Artifact[]
  /** 맡길 AI. 정하지 않은 지시에는 없다. */
  ai?: string[]
  /** 맡은 부의 id. 정하지 못한 지시에는 없다. */
  division?: string
  /** 배정한 도구. 없으면 배정표의 기본 도구를 쓴다. */
  tool?: string
  /** 프로젝트 이름. 상세 창에 적는다. */
  name?: string
  /** 상태가 마지막으로 바뀐 시각(ISO). 상태를 바꾼 적이 없는 지시에는 없다. */
  updatedAt?: string
  /** v2.26.1 긴급 명령(priority: urgent). 대기열 맨 앞에 두고 ‘긴급’ 배지를 붙인다. */
  priority?: 'urgent'
}

const STATUS: Record<string, { label: string; tone: string }> = {
  queued: { label: '대기', tone: 'wait' },
  running: { label: '진행 중', tone: 'review' },
  done: { label: '완료', tone: 'on' },
  blocked: { label: '보류', tone: 'warn' },
}
/** 모르는 값은 대기로 보되, 취소된 지시를 그냥 대기로 읽지 않게 원래 값을 괄호로 붙인다. */
export const statusOf = (status: string) => (Object.hasOwn(STATUS, status) ? STATUS[status] : { ...STATUS.queued, label: status ? `대기(${status})` : '대기' })

/** 저장하는 쪽과 저장된 것을 검사하는 쪽이 함께 쓴다. */
export const isRemoteId = (v: unknown): v is string => typeof v === 'string' && v.length <= 80

/** 응답의 commands에서 지시만 골라 id로 찾게 한다. id, 글, 시각이 없는 것은 버린다. */
export const remoteCommands = (list: unknown) =>
  new Map<string, RemoteCommand>(
    (Array.isArray(list) ? list : []).flatMap((c) => {
      if (!isRecord(c) || c.action !== 'instruct' || !c.id || !isRemoteId(c.id) || typeof c.at !== 'string' || Number.isNaN(Date.parse(c.at))) return []
      const [text, division] = [cleanText(c.text, 2000), cleanText(c.division, 40)]
      const artifacts = cleanArtifacts(c.artifacts)
      const ai = Array.isArray(c.ai) ? c.ai.filter((x): x is string => typeof x === 'string').slice(0, 3) : []
      const updatedAt = cleanText(c.updatedAt, 40)
      const tool = cleanText(c.tool, 120)
      const name = cleanText(c.name, 120)
      const priority = c.priority === 'urgent' ? ('urgent' as const) : undefined
      return text ? [[c.id, { id: c.id, at: c.at, text, status: cleanText(c.status, 40), note: cleanNote(c.note), ...(division && { division }), ...(tool && { tool }), ...(name && { name }), ...(ai.length && { ai }), ...(artifacts.length && { artifacts }), ...(priority && { priority }), ...(updatedAt && !Number.isNaN(Date.parse(updatedAt)) && { updatedAt }) }] as const] : []
    }),
  )

const NEAR = 60_000
/** 지시마다 서버의 항목을 하나씩 잇는다. rest는 이 브라우저에 없는 지시다. */
export function matchCommands(log: Command[], remote: Map<string, RemoteCommand>) {
  const left = new Map(remote)
  const matched = new Map<string, RemoteCommand>()
  const claim = (c: Command, r?: RemoteCommand) => {
    if (r && left.delete(r.id)) matched.set(c.id, r)
  }
  for (const c of log) if (c.remoteId) claim(c, left.get(c.remoteId))
  // 2.8까지 남긴 지시에는 remoteId가 없어, 같은 글 가운데 시각이 가장 가까운 것을 찾는다.
  for (const c of log) {
    if (c.remoteId) continue
    const text = cleanText(c.text, 2000)
    const gap = (r: RemoteCommand) => Math.abs(Date.parse(r.at) - Date.parse(c.at))
    claim(c, [...left.values()].filter((r) => r.text === text && gap(r) <= NEAR).sort((a, b) => gap(a) - gap(b))[0])
  }
  return { matched, rest: [...left.values()] }
}
