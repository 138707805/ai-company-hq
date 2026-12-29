/** v2.27.1 벽 모드. 켠 것은 이 브라우저(localStorage)에, `?wall=0`으로 끈 것은 그 창(sessionStorage)에만 남는다. */
export const WALL_KEY = 'hq:wall'
/** 벽 모드에서 다른 화면으로 벗어난 채 이만큼 입력이 없으면 `#/wall`로 돌아간다. */
export const WALL_IDLE_MS = 30_000

export function wallModeOn() {
  try {
    return localStorage.getItem(WALL_KEY) === '1' && sessionStorage.getItem(WALL_KEY) !== '0'
  } catch {
    return false
  }
}
export function rememberWall(on: boolean) {
  try {
    if (on) {
      localStorage.setItem(WALL_KEY, '1')
      sessionStorage.removeItem(WALL_KEY)
    } else sessionStorage.setItem(WALL_KEY, '0')
  } catch {
    // 저장하지 못해도 이번 화면에서는 그대로 쓴다.
  }
}
