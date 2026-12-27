// 화면의 로그인. CEO 토큰을 한 번 확인하고 30일짜리 서명 쿠키를 준다. KV와 D1은 쓰지 않는다.
import { version } from '../../../package.json'
import { LOGIN_RATE, bearer, identify, json, limited, readBody, remaining, sameSecret, serve, setSession, signSession, type Env } from '../hq'

const MAX_LOGIN = 4 * 1024

async function login(request: Request, { CEO_TOKEN }: Env): Promise<Response> {
  const now = Date.now()
  const wait = limited(request, now, LOGIN_RATE)
  if (wait) return wait
  if (!/^application\/json\b/i.test(request.headers.get('Content-Type') ?? '')) return json({ error: 'invalid_json' }, 400)
  const body = await readBody(request, null, MAX_LOGIN)
  if (body instanceof Response) return body
  const { token } = body
  if (!CEO_TOKEN || typeof token !== 'string' || !token || !(await sameSecret(token, CEO_TOKEN))) return json({ error: 'unauthorized' }, 401)
  const { value, expires } = await signSession(CEO_TOKEN, now)
  return json({ ok: true, authenticated: true, ...remaining(expires, now), version }, 200, setSession(value))
}

/** 이 브라우저의 쿠키만 지운다. 서버에 세션 목록이 없으므로 모든 기기를 끊으려면 CEO_TOKEN을 바꾼다. */
const logout = async () => json({ ok: true, authenticated: false }, 200, setSession(''))

/** 화면을 열 때마다 부르므로 로그인하지 않았어도 401이 아니라 200이다. */
async function session(request: Request, env: Env): Promise<Response> {
  const now = Date.now()
  // 화면은 Bearer를 붙이지 않는다. 붙여 부르면 토큰을 맞혀 볼 수 있으므로 다른 주소처럼 횟수를 센다.
  const wait = bearer(request) && limited(request, now)
  if (wait) return wait
  const me = await identify(request, env, now)
  return json(me ? { authenticated: true, method: me.method, ...(me.method === 'cookie' && remaining(me.expires, now)), version } : { authenticated: false, version })
}

export const onRequest = serve([
  ['/api/auth/login', 'POST', login],
  ['/api/auth/logout', 'POST', logout],
  ['/api/auth/session', 'GET', session],
])
