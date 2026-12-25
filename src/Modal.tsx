import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { useBackClose } from './navigation'

/** 뒤로가기와 Escape로 닫히는 모달. 초점 가두기와 되돌리기는 브라우저의 <dialog>가 맡는다. */
export default function Modal({ labelledBy, className, onClose, children }: { labelledBy: string; className?: string; onClose: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useBackClose(onClose)

  useLayoutEffect(() => {
    const element = dialog.current!
    element.showModal()
    return () => element.close() // DOM에서 빠지기 전에 닫아야 초점이 원래 버튼으로 돌아간다.
  }, [])

  return (
    // 안드로이드 Chrome은 뒤로가기로 popstate 없이 dialog를 직접 닫으므로 close 이벤트도 받는다.
    <dialog ref={dialog} className={className} aria-modal="true" aria-labelledby={labelledBy} onClose={(e) => !e.currentTarget.open && onClose()}>
      {children}
    </dialog>
  )
}
