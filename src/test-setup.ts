import '@testing-library/jest-dom/vitest'
import { cleanup, configure } from '@testing-library/react'
import { afterEach, vi } from 'vitest'

// 기본 1초는 시험 여러 개가 함께 돌아 컴퓨터가 바쁠 때 첫 로그인 화면을 그리는 시간(최대 2.6초)보다 짧다. 늦게 와도 맞는지만 보고, 끝내 안 오면 그대로 실패한다.
configure({ asyncUtilTimeout: 4000 })

// jsdom에는 모달 dialog 동작이 없어 열림 상태만 흉내 낸다. 초점 이동은 E2E에서 확인한다.
if (typeof document !== 'undefined') {
  HTMLDialogElement.prototype.showModal ??= function () {
    this.open = true
  }
  HTMLDialogElement.prototype.close ??= function () {
    this.open = false
  }
}

afterEach(async () => {
  if (typeof document === 'undefined') return void vi.restoreAllMocks() // DOM이 없는 node 환경의 테스트
  cleanup()
  // 열린 편집기의 엔트리를 되돌리는 동작이 다음 테스트로 넘어가지 않게 한다.
  while (history.state?.layer) await new Promise((resolve) => setTimeout(resolve))
  vi.restoreAllMocks()
  vi.useRealTimers()
  localStorage.clear()
  location.hash = ''
})
