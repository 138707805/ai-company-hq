// 0원 무료 AI 독립 연동 상태를 보여 주는 작은 조각들. 등록 여부(불리언)만 보여 주고 키 값은 어디에도 담지 않는다.
import { CHAT_PROVIDERS, PROVIDERS, providerOf, type ProviderStatus } from './providers'

/** 채팅 아래에 적는 0원 AI 폴백 순서와 서버 등록 상태. */
export function ProviderChain({ providers }: { providers: ProviderStatus | null }) {
  return (
    <ul className="provider-chain" aria-label="0원 AI 폴백 순서">
      {CHAT_PROVIDERS.map((id, i) => {
        const p = providerOf(id)
        const on = providers ? providers[id] : null
        const label = on === true ? '연동됨' : on === false ? '미연결' : '확인 전'
        return (
          <li key={id} className={on === true ? 'on' : on === false ? 'off' : 'wait'} title={`${p.unit} — ${p.role}`}>
            {i > 0 && <span aria-hidden="true">→</span>}
            <b>{i + 1}순위</b>
            <span className="provider-chain-name">{p.name}</span>
            <small>{label}</small>
          </li>
        )
      })}
    </ul>
  )
}

/** 다섯 곳 전체(Workers AI·Groq·OpenRouter :free·Gemini·Gamma)의 간단한 상태 줄. */
export const ProviderSummary = ({ providers }: { providers: ProviderStatus | null }) => (
  <span className="provider-summary">
    {PROVIDERS.map((p) => {
      const on = providers ? providers[p.id] : null
      return (
        <span key={p.id} className={`provider-chip ${on === true ? 'on' : on === false ? 'off' : 'wait'}`} title={`${p.unit} — ${p.role}`}>
          {p.name}
        </span>
      )
    })}
  </span>
)
