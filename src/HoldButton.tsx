import { useEffect, useEffectEvent, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'

export const HOLD_MS = 800
export const HOLD_HINT = '0.8초 길게 누르면 실행됩니다'

const isPress = (e: KeyboardEvent) => e.key === 'Enter' || e.key === ' '

/**
 * v2.27.1 0.8초 길게 눌러야 onHold가 한 번 실행되는 버튼(`#/wall`의 오터치 방지). 먼저 떼거나 벗어나면 onShort만 부른다.
 * click에는 아무것도 걸지 않아 손을 뗄 때 다시 실행되지 않는다. 키보드는 Enter나 Space를 누르고 있으면 된다.
 */
export default function HoldButton({ label, className, disabled = false, onHold, onShort, children }: { label: string; className: string; disabled?: boolean; onHold: () => void; onShort: () => void; children: ReactNode }) {
  /** 누르기 시작했을 때의 이름. 누르는 사이 ‘OFF 전환’이 ‘ON 전환’으로 바뀌면 실행하지 않는다. */
  const [pressed, setPressed] = useState<string>()
  const holding = !disabled && pressed === label
  const fire = useEffectEvent(() => {
    setPressed(undefined)
    onHold()
  })
  useEffect(() => {
    if (!holding) return
    const timer = setTimeout(() => fire(), HOLD_MS)
    return () => clearTimeout(timer)
  }, [holding])

  function press() {
    if (!disabled) setPressed(label)
  }
  function release() {
    setPressed(undefined)
    if (holding) onShort()
  }
  function onPointerDown(e: PointerEvent) {
    if (e.button) return
    const touched = e.target as Element
    if (touched.hasPointerCapture?.(e.pointerId)) touched.releasePointerCapture(e.pointerId) // 터치는 누른 자리에 붙잡혀, 풀지 않으면 손가락이 벗어나도 pointerleave가 오지 않는다.
    press()
  }

  return (
    <button
      type="button"
      className={`hold ${className}${holding ? ' holding' : ''}`}
      aria-label={label}
      aria-disabled={disabled}
      onPointerDown={onPointerDown}
      onPointerUp={release}
      onPointerLeave={release}
      onPointerCancel={release}
      onKeyDown={(e) => isPress(e) && !e.repeat && press()}
      onKeyUp={(e) => isPress(e) && release()}
      onBlur={release}
    >
      {children}
      <span className="hold-bar" aria-hidden="true" />
    </button>
  )
}
