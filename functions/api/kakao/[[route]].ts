// 카카오톡 ‘나에게 보내기’ 백업 연동 틀(범용 비서실 카카오 앱 ID 1712942).
// KAKAO_REST_API_KEY(선택 KAKAO_CLIENT_SECRET)가 Pages secret에 있을 때만 동작한다. 비밀값은 응답·로그에 절대 적지 않는다.
// 키가 없으면 정직하게 ‘연동 준비됨 (미연결)’만 돌려준다. 실제 상시 백업 저장(토큰 보관·주기 발송)은 키 등록 뒤에 붙인다.
import { limited, json, serve, type Env } from '../hq'

export interface KakaoEnv extends Env {
  KAKAO_REST_API_KEY?: string
  KAKAO_CLIENT_SECRET?: string
  /** 카카오 개발자 콘솔에 등록한 Redirect URI. 없으면 이 사이트의 /api/kakao/callback을 쓴다. */
  KAKAO_REDIRECT_URI?: string
}

export const KAKAO_APP_ID = '1712942'
const AUTHORIZE = 'https://kauth.kakao.com/oauth/authorize'
const TOKEN = 'https://kauth.kakao.com/oauth/token'
const MEMO_SEND = 'https://kapi.kakao.com/v2/api/talk/memo/default/send'
const READY = '연동 준비됨 (미연결)'

const stateOf = (env: KakaoEnv) => ({
  configured: true,
  appId: KAKAO_APP_ID,
  kakaoConfigured: Boolean(env.KAKAO_REST_API_KEY),
  status: env.KAKAO_REST_API_KEY ? '키 있음 · 대표 카카오 로그인 대기' : READY,
})

const callbackUri = (request: Request, env: KakaoEnv) => env.KAKAO_REDIRECT_URI || `${new URL(request.url).origin}/api/kakao/callback`

/** GET /api/kakao/callback. code가 없으면 연동 상태만, 있으면 토큰 교환 뒤 ‘나에게 보내기’로 연결 확인 메모를 한 번 보낸다. */
async function callback(request: Request, env: KakaoEnv): Promise<Response> {
  const now = Date.now()
  const wait = limited(request, now)
  if (wait) return wait
  const url = new URL(request.url)
  const code = url.searchParams.get('code')
  const base = stateOf(env)
  const key = env.KAKAO_REST_API_KEY
  if (!key) return json({ ...base, ok: true, linked: false, message: 'KAKAO_REST_API_KEY가 아직 등록되지 않았습니다. 키를 넣으면 이 주소가 카카오 로그인 콜백으로 동작합니다.' })
  if (!code) return json({ ...base, ok: true, linked: false, message: '카카오 로그인을 시작하면 이 주소로 돌아옵니다.' })

  try {
    const form = new URLSearchParams({ grant_type: 'authorization_code', client_id: key, redirect_uri: callbackUri(request, env), code })
    if (env.KAKAO_CLIENT_SECRET) form.set('client_secret', env.KAKAO_CLIENT_SECRET)
    const tokenRes = await fetch(TOKEN, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=utf-8' }, body: form, signal: AbortSignal.timeout(8000) })
    const tokenBody: unknown = await tokenRes.json().catch(() => null)
    const accessToken = typeof tokenBody === 'object' && tokenBody !== null && typeof (tokenBody as { access_token?: unknown }).access_token === 'string' ? (tokenBody as { access_token: string }).access_token : ''
    if (!tokenRes.ok || !accessToken) return json({ ...base, ok: false, linked: false, status: '카카오 로그인 실패', error: 'kakao_token_failed', statusCode: tokenRes.status })
    const template = JSON.stringify({
      object_type: 'text',
      text: '범용 비서실 카카오톡 백업 연결을 확인했습니다.',
      link: { web_url: new URL(request.url).origin },
    })
    const sendRes = await fetch(MEMO_SEND, {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/x-www-form-urlencoded;charset=utf-8' },
      body: new URLSearchParams({ template_object: template }),
      signal: AbortSignal.timeout(8000),
    })
    if (!sendRes.ok) return json({ ...base, ok: false, linked: false, status: '나에게 보내기 실패', error: 'kakao_send_failed', statusCode: sendRes.status })
    return json({ ...base, ok: true, linked: true, status: '연결 확인 메모를 보냈습니다', note: '토큰은 저장하지 않았습니다. 상시 백업은 키·동의 항목 설정 뒤에 붙입니다.' })
  } catch {
    return json({ ...base, ok: false, linked: false, error: 'kakao_unreachable', status: '카카오에 연결하지 못했습니다' })
  }
}

/** GET /api/kakao/login. 키가 있을 때만 카카오 로그인 화면으로 보낸다. 없으면 상태 JSON. */
async function login(request: Request, env: KakaoEnv): Promise<Response> {
  const wait = limited(request, Date.now())
  if (wait) return wait
  const key = env.KAKAO_REST_API_KEY
  if (!key) return json({ ...stateOf(env), ok: true, linked: false })
  const target = new URL(AUTHORIZE)
  target.searchParams.set('client_id', key)
  target.searchParams.set('redirect_uri', callbackUri(request, env))
  target.searchParams.set('response_type', 'code')
  target.searchParams.set('scope', 'talk_message')
  return Response.redirect(target.toString(), 302)
}

export const onRequest = serve([
  ['/api/kakao/callback', 'GET', callback],
  ['/api/kakao/login', 'GET', login],
])
