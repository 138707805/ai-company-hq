// 보안센터의 계정 점검표와 직접 추가한 앱. storage.ts의 LOCAL_ONLY라서 파일로 내보내지 않는다. 직접 추가한 앱은 실시간 연결을 켠 동안 서버 DB와도 맞춘다.
import { cleanText, isDeadline, isRecord } from './logic'

export const ACCOUNTS = [
  { id: 'google', name: 'Google' },
  { id: 'github', name: 'GitHub' },
  { id: 'cloudflare', name: 'Cloudflare' },
  { id: 'supabase', name: 'Supabase' },
  { id: 'openai', name: 'OpenAI' },
] as const
export type AccountId = (typeof ACCOUNTS)[number]['id']

/** 2단계 인증과 연결된 앱은 확인한 날, key는 만료일이다. 비밀번호나 키 값을 둘 자리는 만들지 않는다. */
export interface AccountCheck {
  mfa?: string
  apps?: string
  key?: string
}
export type Accounts = Partial<Record<AccountId, AccountCheck>>

export interface OwnApp {
  id: string
  name: string
  url?: string
  /** 관리자 페이지 주소 */
  admin?: string
  /** 관리자 페이지에 로그인해야 들어가지는 것을 직접 확인한 날. 없으면 미확인이다. */
  locked?: string
}

export const isDate = (v: unknown): v is string => isDeadline(`${v}T00:00`)
/** 링크로 쓰므로 스크립트 주소를 막는다. */
export const isHttps = (v: unknown): v is string => typeof v === 'string' && v.startsWith('https://')
export const isAccounts = (v: unknown): v is Accounts => isRecord(v) && Object.values(v).every((a) => isRecord(a) && [a.mfa, a.apps, a.key].every((d) => d === undefined || isDate(d)))
export const isOwnApps = (v: unknown): v is OwnApp[] =>
  Array.isArray(v) && v.every((a) => isRecord(a) && typeof a.id === 'string' && typeof a.name === 'string' && [a.url, a.admin].every((u) => u === undefined || isHttps(u)) && (a.locked === undefined || isDate(a.locked)))

/** 이름이 없거나 주소가 https가 아니면 null */
export function ownApp(name: unknown, url?: unknown, admin?: unknown): OwnApp | null {
  const [label, site, desk] = [cleanText(name, 60), cleanText(url, 300), cleanText(admin, 300)]
  if (!label || [site, desk].some((u) => u && !isHttps(u))) return null
  return { id: crypto.randomUUID(), name: label, ...(site && { url: site }), ...(desk && { admin: desk }) }
}
/** 한 줄에 하나씩 `이름 | 앱 주소 | 관리자 주소`. 뒤의 두 칸은 비울 수 있다. */
export const parseApps = (text: string) => text.split('\n').filter((line) => line.trim()).map((line) => ownApp(...(line.split('|') as [string, string?, string?])))
