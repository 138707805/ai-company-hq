import { useEffect, useEffectEvent, useState, type ReactNode } from 'react'

/** v2.27.3 두 번 탭(더블탭) 실행 창. 첫 탭 뒤 이 안에 두 번째 탭이 들어오면 한 번 실행한다. */
export const TAP_WINDOW_MS = 1200
export const TAP_HINT = '한 번 더 누르면 실행됩니다'

/**
 * v2.27.3 두 번 탭(더블탭)으로만 onTap을 한 번 실행하는 버튼(`/wall`의 오터치 방지).
 * 첫 탭: `armed`(테두리·배경 밝게, ‘한 번 더’) + 하단 안내. TAP_WINDOW_MS 안 두 번째 탭: 즉시 실행하고 풀린다. 지나면 스스로 풀린다.
 * click 하나로 동작하므로 터치·마우스·키보드(Enter/Space) 모두 즉시 똑같이 동작하고, 길게 누르기(롱프레스)에 기대지 않는다.
 */
export default function TapTwiceButton({
  label,
  className,
  disabled = false,
  onTap,
  onFirstTap,
  children,
}: {
  label: string
  className: string
  disabled?: boolean
  onTap: () => void
  /** 첫 탭에 무장했을 때 한 번 부른다(하단 안내). */
  onFirstTap?: () => void
  children: ReactNode
}) {
  /** 무장했을 때의 이름. 무장한 사이 ‘OFF 전환’이 ‘ON 전환’으로 바뀌면 실행하지 않는다. */
  const [armed, setArmed] = useState<string>()
  const isArmed = !disabled && armed === label
  const fire = useEffectEvent(() => {
    setArmed(undefined)
    onTap()
  })
  const expire = useEffectEvent(() => setArmed(undefined))
  useEffect(() => {
    if (!isArmed) return
    const timer = window.setTimeout(() => expire(), TAP_WINDOW_MS)
    return () => window.clearTimeout(timer)
  }, [isArmed])
  useEffect(() => {
    if (disabled) setArmed(undefined)
  }, [disabled])

  function tap() {
    if (disabled) return
    if (armed === label) {
      fire()
      return
    }
    setArmed(label)
    onFirstTap?.()
  }

  return (
    <button
      type="button"
      className={`tap-twice ${className}${isArmed ? ' armed' : ''}`}
      aria-label={label}
      aria-disabled={disabled}
      data-armed={isArmed || undefined}
      onClick={tap}
    >
      {isArmed ? (
        <span className="tap-again" aria-hidden="true">
          한 번 더
        </span>
      ) : (
        children
      )}
    </button>
  )
}
