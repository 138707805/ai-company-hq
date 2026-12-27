import { useState } from 'react'
import { cleanArtifacts, embedUrl, isDirectVideo, kindLabel, videoStream, type Artifact } from './artifact'
import Icon from './Icon'
import { posterOf } from './media'
import Modal from './Modal'

const sizeText = (bytes: number) => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : bytes >= 1024 ? `${Math.round(bytes / 1024)} KB` : `${bytes} B`)

/**
 * 결과물 하나를 앱 안의 창에서 미리 본다.
 * 영상은 Drive 미리보기 틀(iframe) 대신 네이티브 <video>로 재생한다. 허용 목록에 있는 영상은 같은 사이트 스트림
 * 주소(`/api/artifact/media?id=…`)를 써서 모바일에서도 차단되지 않고 시크(Range)가 된다.
 * 이미지는 확대 창, PDF·문서는 Google Drive·Docs 미리보기 틀로 보여 준다.
 */
function ArtifactViewer({ artifact: a, onClose }: { artifact: Artifact; onClose: () => void }) {
  const embed = embedUrl(a)
  const video = a.kind === 'video'
  const stream = video ? videoStream(a) : null
  const direct = video && (stream !== null || isDirectVideo(a))
  const frame = a.kind !== 'link' && a.kind !== 'video' && embed !== null
  const poster = a.thumbUrl?.startsWith('/') ? a.thumbUrl : posterOf(a.url)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  return (
    <Modal labelledBy="artifact-title" className="artifact-view" onClose={onClose} light>
      <div className="artifact-head">
        <h2 id="artifact-title">{a.title}</h2>
        <span className="badge">{kindLabel(a.kind)}</span>
        <button type="button" onClick={onClose} aria-label="결과물 닫기">
          <Icon name="close" />
        </button>
      </div>
      <div className="artifact-body">
        {direct ? (
          <div className={failed ? 'artifact-video failed' : 'artifact-video'}>
            <video
              key={`${stream ?? a.url}-${attempt}`}
              controls
              playsInline
              preload="metadata"
              src={stream ?? a.url}
              poster={poster}
              onError={() => setFailed(true)}
              onLoadedMetadata={() => setFailed(false)}
              data-stream={stream ? 'same-origin' : undefined}
            />
            {failed && (
              <p className="note" role="status">
                영상을 불러오지 못했어요. 새 창에서 열거나 다시 시도해 주세요.{' '}
                <button
                  type="button"
                  onClick={() => {
                    setFailed(false)
                    setAttempt(attempt + 1)
                  }}
                >
                  다시 시도
                </button>
              </p>
            )}
          </div>
        ) : a.kind === 'image' ? (
          <img src={a.url} alt={a.title} />
        ) : frame ? (
          <div className="artifact-frame">
            <iframe src={embed} title={`${a.title} 미리보기`} allow="fullscreen" allowFullScreen />
          </div>
        ) : (
          <p className="note">{video ? '이 영상은 앱 안에서 바로 재생할 수 없어요. 새 창에서 열어 주세요.' : '앱 안 미리보기를 지원하지 않는 주소예요. 새 창에서 열어 주세요.'}</p>
        )}
      </div>
      <div className="form-actions artifact-actions">
        <a className="live" href={a.url} target="_blank" rel="noopener noreferrer">
          새 창 열기
        </a>
        {a.sizeBytes !== undefined && <small>{sizeText(a.sizeBytes)}</small>}
      </div>
    </Modal>
  )
}

/** 지시·보고에 붙은 결과물 목록. 항목을 누르면 앱을 떠나지 않고 미리 본다. */
export default function Artifacts({ artifacts, label = '결과물' }: { artifacts?: Artifact[]; label?: string }) {
  const list = cleanArtifacts(artifacts)
  const [open, setOpen] = useState<Artifact | null>(null)
  if (!list.length) return null
  // 결과물 버튼이 들어 있는 카드(지시·보고 항목)를 누르면 열리는 상세 창이 겹쳐 열리지 않게 여기서 멈춘다.
  const stop = (e: { stopPropagation(): void }) => e.stopPropagation()
  return (
    <div className="artifacts" role="group" aria-label={label} onClick={stop}>
      <span className="artifacts-label">{label}</span>
      <ul>
        {list.map((a, i) => (
          <li key={`${a.url}-${i}`}>
            <button type="button" className="artifact" onClick={() => setOpen(a)} aria-label={`${kindLabel(a.kind)} 결과물 열기: ${a.title}`}>
              <span className="badge">{kindLabel(a.kind)}</span> <span className="artifact-title">{a.title}</span>
            </button>
          </li>
        ))}
      </ul>
      {open && <ArtifactViewer key={open.url} artifact={open} onClose={() => setOpen(null)} />}
    </div>
  )
}
