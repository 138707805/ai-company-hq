/** 서비스 워커를 등록하고, 새 버전이 화면을 맡으면 한 번 새로고침한다. 지원하지 않거나 막혔으면 조용히 넘어간다. */
export async function keepFresh() {
  try {
    const { serviceWorker } = navigator
    let controlled = Boolean(serviceWorker.controller)
    let reloaded = false
    serviceWorker.addEventListener('controllerchange', () => {
      if (controlled && !reloaded) {
        reloaded = true
        location.reload()
      }
      controlled = true // 처음 설치한 워커가 화면을 맡은 것은 새 버전이 아니다. 그다음부터가 새 버전이다.
    })
    const registration = await serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' })
    const skip = (worker: ServiceWorker | null) => worker?.postMessage({ type: 'SKIP_WAITING' })
    skip(registration.waiting)
    registration.addEventListener('updatefound', () => {
      const worker = registration.installing
      worker?.addEventListener('statechange', () => {
        if (worker.state === 'installed' && serviceWorker.controller) skip(worker)
      })
    })
    const check = () => void registration.update().catch(() => {}) // 오프라인이면 다음에 다시 본다.
    if (document.readyState === 'complete') check()
    else addEventListener('load', check, { once: true })
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) check() // 폰에서 앱을 다시 열었다.
    })
  } catch {
    // 서비스 워커가 없어도 앱은 그대로 쓴다.
  }
}
