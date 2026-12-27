// GET /.well-known/oauth-protected-resource/mcp — /mcp 경로에 붙는 보호 자원 메타데이터(RFC 9728 경로 삽입).
import { protectedResourceMeta } from '../../oauth/[[route]]'
export const onRequest = ({ request }: { request: Request }) => protectedResourceMeta(request)
