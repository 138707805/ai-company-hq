// 앱 안에서 바로 재생하는 영상 가운데, 같은 사이트 서버(`/api/artifact/media`)가 대신 흘려보내는 파일의 허용 목록.
// 화면(src/artifact.ts·Artifacts.tsx)과 서버(functions/api/artifact/media.ts)가 함께 쓴다.
// 모바일에서 Google Drive 미리보기 틀(iframe)이 "이 콘텐츠는 차단되어 있습니다"로 막히는 문제를 없애려고,
// 허용한 영상만 네이티브 <video>가 읽을 수 있는 같은 사이트 주소로 내준다. Drive 파일 id는 그대로 두고 읽는 곳만 바꾼다.

export interface StreamMedia {
  /** 허용 목록의 열쇠. 지금은 Google Drive 파일 id와 같다. */
  id: string
  /** 원본이 있는 Google Drive 파일 id */
  driveId: string
  title: string
  mime: string
  sizeBytes: number
  /** 첫 프레임 포스터(같은 사이트 경로) */
  poster: string
}

export const MEDIA: Record<string, StreamMedia> = {
  '1Kpqw_uZEaUKfhzuoUqdLf0znS4sN1xp8': {
    id: '1Kpqw_uZEaUKfhzuoUqdLf0znS4sN1xp8',
    driveId: '1Kpqw_uZEaUKfhzuoUqdLf0znS4sN1xp8',
    title: '북한 미사일 최신 현황 브리프 (영상)',
    mime: 'video/mp4',
    sizeBytes: 7846345,
    poster: '/media/nk-missile-brief-20261227-poster.jpg',
  },
}

/** 같은 사이트 스트리밍 주소. */
export const MEDIA_PATH = '/api/artifact/media'

const DRIVE_FILE = /^https:\/\/drive\.google\.com\/file\/d\/([\w-]+)/
const DRIVE_OPEN = /^https:\/\/drive\.google\.com\/(?:open|uc)\?(?:[^#]*&)?id=([\w-]+)/

/** Drive 파일 주소에서 파일 id를 꺼낸다. Drive 주소가 아니면 null. */
export function driveFileId(url: string): string | null {
  return DRIVE_FILE.exec(url)?.[1] ?? DRIVE_OPEN.exec(url)?.[1] ?? null
}

/** 허용 목록에 있는 파일 id인지 확인한다. 프로토타입 이름(`__proto__` 등)은 받지 않는다. */
export const mediaById = (id: string | null | undefined): StreamMedia | null => (id && Object.hasOwn(MEDIA, id) ? MEDIA[id] : null)

/** 같은 사이트 스트리밍 주소에서 파일 id를 꺼낸다. */
export function streamId(url: string): string | null {
  if (!url.startsWith(`${MEDIA_PATH}?`)) return null
  try {
    return new URL(url, 'https://hq.invalid').searchParams.get('id')
  } catch {
    return null
  }
}

/**
 * 앱 안에서 재생할 스트림 주소. 허용 목록의 Drive 영상이거나 이미 같은 사이트 스트림 주소이면 돌려주고, 아니면 null.
 * 기존 KV에 Google Drive 주소로 저장된 결과물(`hq:commands`의 artifacts)도 그대로 이 주소로 바뀌어 재생된다.
 */
export function streamUrl(url: string): string | null {
  const id = driveFileId(url) ?? streamId(url)
  return mediaById(id) ? `${MEDIA_PATH}?id=${encodeURIComponent(id!)}` : null
}

/** 스트림 영상의 첫 프레임 포스터. 허용 목록에 없으면 undefined. */
export function posterOf(url: string): string | undefined {
  const id = driveFileId(url) ?? streamId(url)
  return mediaById(id)?.poster
}

/** 결과물 제목과 원본 주소로 스트림 미리보기의 설명을 찾는다. */
export const isStreamVideo = (url: string) => streamUrl(url) !== null
