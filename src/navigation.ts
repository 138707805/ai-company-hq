import { useEffect, useEffectEvent, useState } from 'react'
import { hashOf, nextStep, readEntry, sameRoute, type Entry, type Route } from './history'
import { rememberWall, wallPath, wallReleased } from './wallMode'

// 브라우저 히스토리는 창마다 하나이므로 여기 상태도 모듈에 하나만 둔다.
let target: Route = { tab: 'overview' }
let traversing = false // 우리가 부른 history.go()의 popstate를 기다리는 중
const layers: (() => void)[] = [] // 열려 있는 편집기·모달의 닫기 함수. 마지막이 맨 위다.

const current = (): Entry => {
  const entry = readEntry(location.hash, history.state)
  // v2.27.2 `/wall` 전용 주소: 해시(#/wall)를 지우는 WebView에서도 경로만으로 벽을 연다.
  // 저장된 탭·기본 라우트와 상관없이 무조건 벽이고, `?wall=0`으로 연 새 창(hash 또는 주소 쿼리)과 벽을 꺼 둔 창만 예외다.
  const off = entry.wallOff || wallReleased() || new URLSearchParams(location.search).get('wall') === '0'
  if (wallPath(location.pathname) && !off) return { tab: 'chat', wall: true, layer: entry.layer, base: entry.base }
  return entry
}

function closeDownTo(layer: number) {
  for (const close of layers.splice(layer).reverse()) close()
}

/** 히스토리를 화면(target, layers)에 맞춘다. go()는 비동기라서 끝난 뒤에 이어서 맞춘다. */
function settle() {
  while (!traversing) {
    const step = nextStep(current(), { ...target, layer: layers.length })
    if (!step) return
    if ('go' in step) {
      traversing = true
      const done = () => {
        traversing = false
        settle()
      }
      addEventListener('popstate', done, { once: true })
      history.go(step.go)
    } else {
      const entry = 'push' in step ? step.push : step.replace
      history.scrollRestoration = entry.layer ? 'manual' : 'auto' // 편집기를 닫을 때 브라우저가 스크롤을 되돌리지 않게 한다.
      history['push' in step ? 'pushState' : 'replaceState']({ layer: entry.layer, base: entry.base }, '', hashOf(entry.tab, entry))
    }
  }
}

/** 열려 있는 동안 히스토리 엔트리를 하나 두고, 뒤로가기나 Escape가 오면 close를 부른다. */
export function useBackClose(close: () => void, open = true) {
  const onBack = useEffectEvent(close)
  useEffect(() => {
    if (!open) return
    const layer = () => onBack()
    layers.push(layer)
    queueMicrotask(settle) // 하나를 닫으면서 다른 하나를 열면 합쳐서 처리한다.
    return () => {
      const i = layers.indexOf(layer)
      if (i >= 0) layers.splice(i, 1)
      queueMicrotask(settle)
    }
  }, [open])
}

/** 해시와 이어진 현재 화면(탭과 필터). App에서 한 번만 쓴다. */
export function useRoute(): [Route, (to: Route) => void] {
  const [route, setRoute] = useState<Route>(current)

  const show = (to: Route) => {
    target = to
    setRoute(to)
  }

  useEffect(() => {
    const sync = () => {
      if (traversing) return
      const now = current()
      const hash = hashOf(now.tab, now)
      if (location.hash !== hash) history.replaceState(history.state, '', hash) // 모르는 해시와 잘못된 필터를 고쳐 쓴다.
      // 닫힌 편집기의 엔트리에는 옛 필터가 남아 있을 수 있으므로 같은 탭이면 지금 필터를 지킨다.
      if (now.layer <= layers.length || now.tab !== target.tab) show(now)
      closeDownTo(now.layer)
      settle() // 새로고침이나 앞으로가기로 닫힌 편집기의 엔트리에 오면 그 아래로 내려간다.
    }
    const onPop = () => {
      history.scrollRestoration = 'auto'
      sync()
    }
    const onHash = () => {
      sync()
      document.documentElement.scrollTop = 0 // 브라우저의 스크롤 복원은 popstate와 hashchange 사이에 일어난다.
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.isComposing || e.defaultPrevented || !layers.length) return
      e.preventDefault() // 막지 않으면 브라우저가 그 아래 dialog까지 이어서 닫는다.
      layers.at(-1)!()
    }
    // v2.27.2: 처음부터 `?wall=0` 주소로 열린 창은 해시를 정리하기 전에 해제를 남긴다(`/wall` 경로로 열린 새 창이 벽에 끌려가지 않게).
    if (current().wallOff) rememberWall(false)
    sync()
    addEventListener('popstate', onPop)
    addEventListener('hashchange', onHash)
    addEventListener('keydown', onKey)
    return () => {
      removeEventListener('popstate', onPop)
      removeEventListener('hashchange', onHash)
      removeEventListener('keydown', onKey)
    }
  }, [])

  const navigate = (to: Route) => {
    if (sameRoute(to, target)) return
    const newTab = to.tab !== target.tab
    show(to)
    if (newTab) closeDownTo(0)
    settle()
    if (newTab) document.documentElement.scrollTop = 0
  }

  return [route, navigate]
}
