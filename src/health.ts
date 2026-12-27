// 배포된 앱 헬스 체크. 비서실 채팅에서 "배포 앱 점검해 줘" 같은 말을 받으면 0원 서버(Pages Function)가
// 이 목록을 바로 확인해 결과 말풍선을 돌려준다. 유료 API·결제·전화는 쓰지 않는다.

export interface HealthApp {
  id: string
  name: string
  /** 확인할 주소. self면 이 앱이 떠 있는 같은 오리진을 확인한다. */
  url: string
  self?: boolean
}

/** 배포된 앱 9곳. data.ts의 APPS 8곳과 한능검 앱을 더했다. */
export const HEALTH_APPS: readonly HealthApp[] = [
  { id: 'ceo-hq', name: '범용 비서실', url: '', self: true },
  { id: 'ironfront', name: 'IRONFRONT', url: 'https://ironfront-fps.pages.dev' },
  { id: 'vivi', name: '비비의 찻잎 언덕', url: 'https://vivi-tea-leaf-hill.pages.dev' },
  { id: 'portfolio', name: 'beomyong-portfolio', url: 'https://beomyong-portfolio.pages.dev' },
  { id: 'judo-pulse', name: 'Judo-pulse', url: 'https://just-judo-news.pages.dev' },
  { id: 'speakflow', name: 'SpeakFlow', url: 'https://speakflow-en.pages.dev' },
  { id: 'today-space', name: '오늘우주', url: 'https://space-intel-chi.vercel.app' },
  { id: 'orbit', name: 'Orbit Academy', url: 'https://satellite-attitude-classroom.vercel.app' },
  { id: 'korean-history', name: '한능검', url: 'https://korean-history-exam-blond.vercel.app' },
]

/** 0원 서버가 바로 실행할 수 있는 점검을 묻는 말인지. 결제·전화처럼 위험한 말은 부르는 쪽에서 먼저 거른다. */
const HEALTH_INTENT = /(헬스\s?체크|헬스\s?점검|배포(된|한|돼\s?있는|되어\s?있는)?\s?앱|라이브\s?(상태|점검|확인)|앱들?.{0,15}(점검|확인|오류|장애)|장애.{0,8}(점검|확인|있는지))/
export const isHealthCheck = (text: string) => HEALTH_INTENT.test(text)

export interface HealthResult {
  name: string
  status: number
  ok: boolean
}

/** 2xx·3xx면 정상으로 본다. 4xx·5xx·응답 없음(0)은 문제로 적는다. */
export const isHealthy = (status: number) => status >= 200 && status < 400

/** 목록을 병렬로 확인한다. 각 요청은 4초 안에 끝나고, 실패해도 던지지 않는다. */
export async function checkHealth(origin: string, apps: readonly HealthApp[] = HEALTH_APPS, timeout = 4000): Promise<HealthResult[]> {
  return Promise.all(
    apps.map(async (app) => {
      const url = app.self ? origin : app.url
      const status = await fetch(url, { method: 'HEAD', redirect: 'manual', headers: { 'User-Agent': 'beomyong-watcher/1.0' }, signal: AbortSignal.timeout(timeout) }).then(
        (r) => r.status,
        () => 0,
      )
      return { name: app.name, status, ok: isHealthy(status) }
    }),
  )
}

/** 채팅 말풍선에 남길 한두 줄 결과. 정상 9/9면 장애 0건이라고 적고, 문제가 있으면 이름과 상태를 적는다. */
export function healthSummary(results: HealthResult[], now: number): string {
  const ok = results.filter((r) => r.ok).length
  const bad = results.filter((r) => !r.ok)
  const kst = new Date(now + 9 * 3600_000).toISOString().slice(0, 16).replace('T', ' ')
  const tail = bad.length ? ` · 문제 ${bad.map((b) => `${b.name} ${b.status ? `HTTP ${b.status}` : '응답 없음'}`).join(', ')}` : ' · 장애 0건'
  return `실행 완료 · 즉시 처리 — 배포 앱 ${results.length}곳 헬스 체크: 정상 ${ok}/${results.length}${tail} (${kst} KST)`
}
