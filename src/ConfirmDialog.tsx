import { useLayoutEffect, useRef } from 'react'
import { useBackClose } from './navigation'

/** confirm() 대신 쓰는 확인창. 초점 가두기와 되돌리기는 브라우저의 모달 <dialog>가 맡는다. */
export default function ConfirmDialog({ text, onConfirm, onClose }: { text: string; onConfirm: () => void; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useBackClose(onClose)

  useLayoutEffect(() => {
    const element = dialog.current!
    element.showModal()
    return () => element.close() // DOM에서 빠지기 전에 닫아야 초점이 원래 버튼으로 돌아간다.
  }, [])

  return (
    // 안드로이드 Chrome은 뒤로가기로 popstate 없이 dialog를 직접 닫으므로 close 이벤트도 받는다.
    <dialog ref={dialog} aria-modal="true" aria-labelledby="confirm-text" onClose={(e) => !e.currentTarget.open && onClose()}>
      <p id="confirm-text">{text}</p>
      <div className="form-actions">
        <button type="button" onClick={onClose}>취소</button>
        <button
          type="button"
          className="danger"
          onClick={() => {
            onClose()
            onConfirm()
          }}
        >
          확인
        </button>
      </div>
    </dialog>
  )
}
