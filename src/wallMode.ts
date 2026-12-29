/** v2.27.1 벽 모드. 켠 것은 이 브라우저(localStorage)에, `?wall=0`으로 끈 것은 그 창(sessionStorage)에만 남는다. */
export const WALL_KEY = 'hq:wall'
/** v2.27.2 `#` 없는 전용 벽 주소. Lively Wallpapers 같은 WebView가 해시를 지워도 경로만 남아 벽을 연다. */
export const WALL_PATH = '/wall'
/** 벽 모드에서 다른 화면으로 벗어난 채 이만큼 입력이 없으면 `#/wall`로 돌아간다. */
export const WALL_IDLE_MS = 30_000

/** `/wall` 또는 `/wall/` 경로인지. */
export const wallPath = (pathname: string) => pathname === WALL_PATH || pathname === `${WALL_PATH}/`

export function wallModeOn() {
  try {
    return localStorage.getItem(WALL_KEY) === '1' && sessionStorage.getItem(WALL_KEY) !== '0'
  } catch {
    return false
  }
}
/** v2.27.2 이 창에서 `?wall=0`으로 벽을 꺼 둔 상태인지. 그 창은 `/wall` 경로로 열려도 벽에 끌려가지 않는다. */
export function wallReleased() {
  try {
    return sessionStorage.getItem(WALL_KEY) === '0'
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
