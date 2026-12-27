// 0원 무료 AI 4종(Groq · OpenRouter :free · Gemini · Gamma)과 Workers AI의 독립 연동 상태. 서버(functions/api/hq.ts)와 화면이 함께 쓴다.
import { isRecord } from './logic'

export type ProviderId = 'workers-ai' | 'groq' | 'openrouter' | 'gemini' | 'gamma'
/** `/api/chat` 즉석 응답 폴백에 쓰는 네 곳. 앞에서부터 차례로 부른다. */
export type ChatProvider = 'workers-ai' | 'groq' | 'openrouter' | 'gemini'
/** 화면과 응답에 늘 이 순서로 적는다. */
export const PROVIDER_IDS: readonly ProviderId[] = ['workers-ai', 'groq', 'openrouter', 'gemini', 'gamma']
export const CHAT_PROVIDERS: readonly ChatProvider[] = ['workers-ai', 'groq', 'openrouter', 'gemini']

export interface ProviderMeta {
  id: ProviderId
  name: string
  /** Cloudflare Pages production 시크릿 이름. Workers AI는 바인딩이라 시크릿이 없다. 키 값은 어디에도 담지 않는다. */
  secret: string | null
  /** 맡은 실·부 */
  unit: string
  /** 하는 일 */
  role: string
  /** `/api/chat` 폴백 순위(1~4). Gamma처럼 채팅 응답에 쓰지 않는 곳은 null */
  chat: number | null
}
export const PROVIDERS: readonly ProviderMeta[] = [
  { id: 'workers-ai', name: 'Workers AI', secret: null, unit: '정보부 · 검수실 · 비용관리부', role: '기본 0원 응답 (Cloudflare 자체 바인딩)', chat: 1 },
  { id: 'groq', name: 'Groq', secret: 'GROQ_API_KEY', unit: '영상·미디어부 / 정보부', role: '자막·오타 점검 보조 · 공개 요약 · 0원 폴백 2순위', chat: 2 },
  { id: 'openrouter', name: 'OpenRouter :free', secret: 'OPENROUTER_API_KEY', unit: '검수실', role: '교차 검수 · Venice 대체 오픈웨이트 백업 · 0원 폴백 3순위 (:free 모델만)', chat: 3 },
  { id: 'gemini', name: 'Gemini', secret: 'GEMINI_API_KEY', unit: '정보부', role: '공개 자료 조사 · 0원 폴백 4순위', chat: 4 },
  { id: 'gamma', name: 'Gamma', secret: 'GAMMA_API_KEY', unit: '공모전·전략부 / 커리어·학습부', role: '발표 자료(프레젠테이션) 생성', chat: null },
]
export const providerOf = (id: ProviderId) => PROVIDERS.find((p) => p.id === id)!
export const providerName = (id: unknown): string => (PROVIDER_IDS.includes(id as ProviderId) ? providerOf(id as ProviderId).name : 'Workers AI')

/** 다섯 곳의 등록 여부만 담는다. 키 값과 일부 문자도 담지 않는다. */
export type ProviderStatus = Record<ProviderId, boolean>
export function readProviders(data: unknown): ProviderStatus | null {
  if (!isRecord(data) || data.configured !== true || !isRecord(data.providers)) return null
  const map = data.providers
  const out = {} as ProviderStatus
  for (const id of PROVIDER_IDS) {
    if (typeof map[id] !== 'boolean') return null
    out[id] = map[id]
  }
  return out
}

/** 0원 모드: OpenRouter는 `:free` 모델만 부른다. 유료 모델과 Venice 변형(dolphin-mistral-24b-venice-edition)은 이름이 같아도 부르지 않는다. */
export function isFreeOpenRouterModel(model: string): boolean {
  return /^[\w.-]+\/[\w.:-]+:free$/i.test(model) && !/venice|dolphin/i.test(model)
}
/** OpenRouter에서 부를 수 있는 무료 모델. 앞 모델이 한도·혼잡으로 실패하면 다음 모델에 한 번 더 묻는다. */
export const OPENROUTER_FREE_MODELS = ['google/gemma-4-31b-it:free', 'google/gemma-4-26b-a4b-it:free'] as const
/** Groq 무료 티어에서 부르는 모델. */
export const GROQ_MODELS = ['openai/gpt-oss-120b', 'openai/gpt-oss-20b'] as const
/** Gemini 무료 티어 채팅 모델. 조사(research.ts)·자동 대행(triage.ts)과 같은 무료 모델이다. */
export const GEMINI_CHAT_MODEL = 'gemini-3.5-flash-lite'

/** Venice AI는 로그인·계정 생성·API 연동 없이 새 탭에서 비로그인으로만 연다. */
export const VENICE_URL = 'https://venice.ai'
export const VENICE_NOTE = '비로그인 전용 · 공개 정보만 — 로그인·계정 생성·API 연동 없음. 개인·기밀·소속 관련 내용은 입력하지 않습니다.'
