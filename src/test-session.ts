import { fireEvent, screen, within } from '@testing-library/react'
import { vi } from 'vitest'
import { onRequest } from '../functions/api/auth/[[route]]'

export const TOKEN = 'test-only-value'
/** 브라우저 대신 들고 있는 로그인 쿠키. 비우면 다른 브라우저에서 여는 것과 같다. */
export const jar = { cookie: '' }
let visitor = 0

type Handler = (url: string, init?: RequestInit) => Response | Promise<Response>
/** 로그인한 채 홈이나 보안실을 열면 누르지 않아도 부르는 주소 */
const AUTO = ['/api/commands?action=instruct&limit=5', '/api/push/status']
/**
 * 로그인(/api/auth)은 실제 서버 코드로 처리하고, 화면이 스스로 부르는 둘(AUTO)은 auto에, 나머지 요청은 handler에 넘긴다.
 * 돌려주는 가짜 함수에는 나머지 요청만 남는다. 앱은 열릴 때 로그인 상태를 한 번 확인하므로, 그것 말고 서버를 부르는지는 이 함수로 본다.
 */
export function mockServer(
  handler: Handler = () => Promise.reject(new TypeError('failed')),
  secret = () => TOKEN,
  auto: Handler = (url) => Response.json(url.startsWith('/api/push/') ? { configured: false, count: 0 } : { configured: true, commands: [] }),
) {
  const rest = vi.fn(handler)
  const ip = `198.18.0.${++visitor}`
  jar.cookie = ''
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
    if (AUTO.includes(String(url))) return auto(String(url), init)
    if (!String(url).startsWith('/api/auth/')) return rest(String(url), init)
    const headers = { ...(init?.headers as object), Cookie: jar.cookie, 'CF-Connecting-IP': ip }
    const response = await onRequest({ request: new Request(`https://hq.example${url}`, { method: init?.method, headers, body: init?.body }), env: { CEO_TOKEN: secret() } })
    const set = response.headers.get('Set-Cookie')
    if (set) jar.cookie = set.includes('Max-Age=0') ? '' : set.split(';')[0]
    return response
  })
  return rest
}

/** 보안실의 KV 카드에서 로그인한다. */
export async function logIn(token = TOKEN) {
  const card = within(screen.getByRole('region', { name: 'KV 직결 현황' }))
  fireEvent.change(card.getByLabelText('CEO 토큰'), { target: { value: token } })
  fireEvent.click(card.getByRole('button', { name: '로그인' }))
  await screen.findByText('KV 연결됨')
}
