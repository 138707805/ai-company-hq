// v2.27.3 두 번 탭(더블탭) 실행 버튼: 무장 · 실행 · 만료.
import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import TapTwiceButton, { TAP_HINT, TAP_WINDOW_MS } from './TapTwiceButton'

const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
const fakeTimers = () => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })

function setup(over: { disabled?: boolean; label?: string } = {}) {
  const onTap = vi.fn()
  const onFirstTap = vi.fn()
  const label = over.label ?? '승인'
  render(
    <TapTwiceButton label={label} className="c3-go" disabled={over.disabled} onTap={onTap} onFirstTap={onFirstTap}>
      승인
    </TapTwiceButton>,
  )
  return { onTap, onFirstTap, button: screen.getByRole('button', { name: label }) }
}

afterEach(() => {
  vi.useRealTimers()
})

describe('v2.27.3 두 번 탭(더블탭) 실행', () => {
  it('창은 1.2초이고 안내는 “한 번 더 누르면 실행됩니다”다', () => {
    expect(TAP_WINDOW_MS).toBe(1200)
    expect(TAP_HINT).toBe('한 번 더 누르면 실행됩니다')
  })

  it('첫 탭은 무장만 한다: armed · 한 번 더 · 첫 탭 안내, 실행 0', () => {
    fakeTimers()
    const { button, onTap, onFirstTap } = setup()
    fireEvent.click(button)
    expect(button).toHaveClass('armed')
    expect(button).toHaveTextContent('한 번 더')
    expect(button).toHaveAccessibleName('승인')
    expect(onFirstTap).toHaveBeenCalledTimes(1)
    expect(onTap).not.toHaveBeenCalled()
  })

  it('1.2초 안 두 번째 탭이면 딱 한 번 실행하고 풀린다', async () => {
    fakeTimers()
    const { button, onTap, onFirstTap } = setup()
    fireEvent.click(button)
    await pass(TAP_WINDOW_MS - 1)
    fireEvent.click(button)
    expect(onTap).toHaveBeenCalledTimes(1)
    expect(button).not.toHaveClass('armed')
    expect(button).toHaveTextContent('승인')
    // 세 번째 탭은 새 무장일 뿐이다.
    fireEvent.click(button)
    expect(onTap).toHaveBeenCalledTimes(1)
    expect(button).toHaveClass('armed')
    expect(onFirstTap).toHaveBeenCalledTimes(2)
    await pass(TAP_WINDOW_MS - 1)
    fireEvent.click(button)
    expect(onTap).toHaveBeenCalledTimes(2)
  })

  it('1.2초가 지나면 스스로 풀리고 실행하지 않는다', async () => {
    fakeTimers()
    const { button, onTap } = setup()
    fireEvent.click(button)
    await pass(TAP_WINDOW_MS)
    expect(button).not.toHaveClass('armed')
    expect(button).toHaveTextContent('승인')
    expect(onTap).not.toHaveBeenCalled()
    // 만료 뒤의 탭은 다시 무장만 한다.
    fireEvent.click(button)
    expect(onTap).not.toHaveBeenCalled()
    expect(button).toHaveClass('armed')
    fireEvent.click(button)
    expect(onTap).toHaveBeenCalledTimes(1)
  })

  it('disabled면 탭해도 무장하지 않고 안내도 하지 않는다', () => {
    const { button, onTap, onFirstTap } = setup({ disabled: true })
    fireEvent.click(button)
    expect(button).not.toHaveClass('armed')
    expect(onTap).not.toHaveBeenCalled()
    expect(onFirstTap).not.toHaveBeenCalled()
  })

  it('무장 중 disabled가 되면 풀린다', () => {
    fakeTimers()
    const onTap = vi.fn()
    const view = render(
      <TapTwiceButton label="승인" className="c3-go" onTap={onTap}>
        승인
      </TapTwiceButton>,
    )
    fireEvent.click(screen.getByRole('button', { name: '승인' }))
    expect(screen.getByRole('button', { name: '승인' })).toHaveClass('armed')
    view.rerender(
      <TapTwiceButton label="승인" className="c3-go" disabled onTap={onTap}>
        승인
      </TapTwiceButton>,
    )
    expect(screen.getByRole('button', { name: '승인' })).not.toHaveClass('armed')
    fireEvent.click(screen.getByRole('button', { name: '승인' }))
    expect(onTap).not.toHaveBeenCalled()
  })

  it('무장 중 이름(상태)이 바뀌면 예전 무장으로 실행하지 않고 새 상태에서 다시 무장한다', () => {
    fakeTimers()
    const onTap = vi.fn()
    const view = render(
      <TapTwiceButton label="대행 ON — 두 번 탭하면 OFF" className="wall-acting" onTap={onTap}>
        대행 ON
      </TapTwiceButton>,
    )
    fireEvent.click(screen.getByRole('button', { name: '대행 ON — 두 번 탭하면 OFF' }))
    expect(screen.getByRole('button', { name: '대행 ON — 두 번 탭하면 OFF' })).toHaveClass('armed')
    view.rerender(
      <TapTwiceButton label="대행 OFF — 두 번 탭하면 ON" className="wall-acting" onTap={onTap}>
        대행 OFF
      </TapTwiceButton>,
    )
    const next = screen.getByRole('button', { name: '대행 OFF — 두 번 탭하면 ON' })
    expect(next).not.toHaveClass('armed')
    fireEvent.click(next)
    expect(onTap).not.toHaveBeenCalled() // 새 상태에서의 첫 탭은 무장만
    expect(next).toHaveClass('armed')
    fireEvent.click(next)
    expect(onTap).toHaveBeenCalledTimes(1)
  })
})
