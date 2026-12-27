// GET /.well-known/oauth-authorization-server — 승인·토큰·등록 주소를 알려 주는 인증 서버 메타데이터(RFC 8414).
import { authorizationServerMeta } from '../oauth/[[route]]'
export const onRequest = ({ request }: { request: Request }) => authorizationServerMeta(request)
