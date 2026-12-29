import { useEffect, useEffectEvent, useRef, type ReactNode } from 'react'
import { focusSoon } from '../focus'
import Icon from '../Icon'
import { useBackClose } from '../navigation'

/** 관제판의 ‘AI 쪽지함’ 버튼 */
export const MAIL_BUTTON = 'c3-mail'

/**
 * v2.27.1 `#/wall` 아래쪽에 열리는 어두운 AI 쪽지함. 닫기 버튼·바깥 탭·Escape·뒤로가기로 닫는다.
 * 4AI 바와 3칸을 계속 보고 넘길 수 있게 모달(Modal)로 두지 않는다. 열려 있는 동안 벽은 그 위쪽 자리만 쓴다(styles.css).
 */
export default function WallMail({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  const back = () => {
    onClose()
    focusSoon(MAIL_BUTTON)
  }
  useBackClose(back)
  const onTap = useEffectEvent((e: MouseEvent) => {
    if (!(e.target as Element).closest(`.wall-mail, #${MAIL_BUTTON}`)) onClose()
  })
  useEffect(() => {
    box.current!.closest('.wall')?.scrollTo?.(0, 0) // 4AI 바가 온전히 보이게 맨 위에서 시작한다.
    box.current!.focus()
    const listener = (e: MouseEvent) => onTap(e)
    document.addEventListener('click', listener, true) // 누른 버튼이 화면에서 사라지기 전에 안쪽인지 본다.
    return () => document.removeEventListener('click', listener, true)
  }, [])

  return (
    <div ref={box} className="wall-mail" role="dialog" aria-labelledby="wall-mail-title" tabIndex={-1}>
      <div className="wall-mail-head">
        <h2 id="wall-mail-title">AI 쪽지함</h2>
        <button type="button" onClick={back} aria-label="AI 쪽지함 닫기">
          <Icon name="close" />
        </button>
      </div>
      {children}
    </div>
  )
}
