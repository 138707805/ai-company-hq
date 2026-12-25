// 보안센터의 계정 점검표와 직접 추가한 앱. storage.ts의 LOCAL_ONLY라서 이 브라우저 밖으로 내보내지 않는다.
import { isDeadline, isRecord } from './logic'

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
}

export const isDate = (v: unknown): v is string => isDeadline(`${v}T00:00`)
/** 링크로 쓰므로 스크립트 주소를 막는다. */
export const isHttps = (v: unknown): v is string => typeof v === 'string' && v.startsWith('https://')
export const isAccounts = (v: unknown): v is Accounts => isRecord(v) && Object.values(v).every((a) => isRecord(a) && [a.mfa, a.apps, a.key].every((d) => d === undefined || isDate(d)))
export const isOwnApps = (v: unknown): v is OwnApp[] =>
  Array.isArray(v) && v.every((a) => isRecord(a) && typeof a.id === 'string' && typeof a.name === 'string' && (a.url === undefined || isHttps(a.url)))
