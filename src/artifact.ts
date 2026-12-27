// 결과물(영상·이미지·문서·링크)의 모양과 안전한 주소 검사. 서버(functions/api)와 화면이 함께 쓴다.
import { cleanText, isRecord } from './logic'
import { streamUrl } from './media'

export const ARTIFACT_KINDS = ['video', 'image', 'pdf', 'doc', 'link'] as const
export type ArtifactKind = (typeof ARTIFACT_KINDS)[number]
/** 지시나 보고에 붙는 결과물 하나. url은 같은 사이트 경로(`/…`)나 https 주소만 된다. */
export interface Artifact {
  title: string
  kind: ArtifactKind
  url: string
  mime?: string
  sizeBytes?: number
  thumbUrl?: string
}
export const MAX_ARTIFACTS = 8
const KINDS = new Set<string>(ARTIFACT_KINDS)
/** 같은 사이트 안의 경로를 풀어 볼 때만 쓰는 가짜 기준 주소. 실제로 요청하지 않는다. */
const BASE = 'https://hq.invalid'

/** 같은 사이트 안의 경로나 https 주소만 받는다. javascript:, data:, http:, `//다른 주소`는 버린다. */
export function safeUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const url = value.trim()
  if (!url || url.length > 2000) return null
  if (url.startsWith('/')) {
    if (url.startsWith('//') || url.startsWith('/\\')) return null
    if (!URL.canParse(url, BASE)) return null
    const parsed = new URL(url, BASE)
    return parsed.origin === BASE && !parsed.username && !parsed.password ? url : null
  }
  if (!/^https:\/\//i.test(url) || !URL.canParse(url)) return null
  const parsed = new URL(url)
  return parsed.protocol === 'https:' && !parsed.username && !parsed.password ? url : null
}

export function cleanArtifact(value: unknown): Artifact | null {
  if (!isRecord(value)) return null
  const url = safeUrl(value.url)
  const title = cleanText(value.title, 120)
  const kind = typeof value.kind === 'string' && KINDS.has(value.kind) ? (value.kind as ArtifactKind) : null
  if (!url || !title || !kind) return null
  const mime = cleanText(value.mime, 80)
  const size = typeof value.sizeBytes === 'number' && Number.isFinite(value.sizeBytes) && value.sizeBytes >= 0 ? Math.floor(value.sizeBytes) : undefined
  const thumb = safeUrl(value.thumbUrl)
  return { title, kind, url, ...(mime && { mime }), ...(size !== undefined && { sizeBytes: size }), ...(thumb && { thumbUrl: thumb }) }
}

/** 저장된 결과물 목록에서 형식이 맞는 것만 남긴다. 목록이 아니면 빈 목록이다. */
export const cleanArtifacts = (value: unknown): Artifact[] =>
  (Array.isArray(value) ? value : [])
    .slice(0, MAX_ARTIFACTS)
    .map(cleanArtifact)
    .filter((a): a is Artifact => a !== null)

const DRIVE_FILE = /^https:\/\/drive\.google\.com\/file\/d\/([\w-]+)/
const DRIVE_OPEN = /^https:\/\/drive\.google\.com\/(?:open|uc)\?(?:[^#]*&)?id=([\w-]+)/
const DOCS = /^https:\/\/docs\.google\.com\/(document|spreadsheets|presentation|forms)\/d\/([\w-]+)/

/** 앱 안에서 미리 볼 수 있는 주소. Google Drive·Docs 파일은 공식 미리보기 주소로 바꾼다. */
export function embedUrl({ url }: Pick<Artifact, 'url'>): string | null {
  const drive = DRIVE_FILE.exec(url)?.[1] ?? DRIVE_OPEN.exec(url)?.[1]
  if (drive) return `https://drive.google.com/file/d/${drive}/preview`
  const docs = DOCS.exec(url)
  if (docs) return `https://docs.google.com/${docs[1]}/d/${docs[2]}/preview`
  if (url.startsWith('/')) return url
  return null
}

/**
 * 앱 안에서 재생할 같은 사이트 스트림 주소. 허용 목록(src/media.ts)에 있는 영상이면
 * Google Drive 주소로 저장된 옛 결과물도 이 주소로 재생한다. 허용 목록 밖이면 null.
 */
export const videoStream = ({ url }: Pick<Artifact, 'url'>): string | null => streamUrl(url)

/** <video>로 바로 재생할 수 있는 주소인지. 허용 목록의 Drive 영상은 같은 사이트 스트림 주소로 재생한다. */
export function isDirectVideo({ url, mime }: Pick<Artifact, 'url' | 'mime'>): boolean {
  if (streamUrl(url)) return true
  const drive = /^https:\/\/drive\.google\.com\/(?:file\/d\/|(?:open|uc)\?)/.test(url)
  if (drive) return false
  if (embedUrl({ url }) && !url.startsWith('/')) return false
  return Boolean(mime?.startsWith('video/')) || /\.(mp4|webm|m3u8|mov)(\?|#|$)/i.test(url)
}

export const kindLabel = (kind: ArtifactKind) => ({ video: '영상', image: '이미지', pdf: 'PDF', doc: '문서', link: '링크' })[kind]
