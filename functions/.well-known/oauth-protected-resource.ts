// GET /.well-known/oauth-protected-resource — /mcp(보호 자원)의 인증 서버 메타데이터.
import { protectedResourceMeta } from '../oauth/[[route]]'
export const onRequest = ({ request }: { request: Request }) => protectedResourceMeta(request)
