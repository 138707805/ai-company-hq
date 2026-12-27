import { useState } from 'react'
import { cleanArtifacts, embedUrl, isDirectVideo, kindLabel, type Artifact } from './artifact'
import Icon from './Icon'
import Modal from './Modal'

const sizeText = (bytes: number) => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : bytes >= 1024 ? `${Math.round(bytes / 1024)} KB` : `${bytes} B`)

/** 결과물 하나를 앱 안의 창에서 미리 본다. 영상·이미지는 바로, PDF·문서는 미리보기 틀로 보여 준다. */
function ArtifactViewer({ artifact: a, onClose }: { artifact: Artifact; onClose: () => void }) {
  const embed = embedUrl(a)
  const video = a.kind === 'video'
  const direct = video && isDirectVideo(a)
  const frame = a.kind !== 'link' && embed !== null && !direct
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
          <video controls playsInline preload="metadata" src={a.url} poster={a.thumbUrl?.startsWith('/') ? a.thumbUrl : undefined} />
        ) : a.kind === 'image' ? (
          <img src={a.url} alt={a.title} />
        ) : frame ? (
          <div className="artifact-frame">
            <iframe src={embed} title={`${a.title} 미리보기`} allow={video ? 'autoplay; encrypted-media; fullscreen' : 'fullscreen'} allowFullScreen />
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
  return (
    <div className="artifacts" role="group" aria-label={label}>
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
      {open && <ArtifactViewer artifact={open} onClose={() => setOpen(null)} />}
    </div>
  )
}
