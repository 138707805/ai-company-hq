// 조직도 카드와 부 상세 화면이 함께 쓰는 산하 팀 칩과 담당 AI 배지.
import type { Heartbeat } from './acting'
import { UNITS, type UnitId } from './data'
import type { Kv } from './kv'
import { AI_KINDS, AI_KIND_HINT, AI_KIND_LABEL, NO_TEAM, ORG_STAFF, aiStateOf, teamLabel, type AiKind, type OrgTeam } from './org'
import type { ProviderStatus } from './providers'
import { useProviders } from './useProviders'

/** 산하 팀 알약 칩. 예비·휴면 팀은 점선으로 구분한다. */
export function TeamChip({ team }: { team: OrgTeam }) {
  return (
    <span className={team.state === 'reserved' ? 'team-chip reserved' : 'team-chip'} title={team.note}>
      {teamLabel(team)}
    </span>
  )
}

/** 담당 AI 색 배지 — 연결됨(녹회색)·도구(푸른색)·수동(금색)·미연결(회색) */
export function AiBadge({ name, kind, label, note }: { name: string; kind: AiKind; label?: string; note?: string }) {
  const kindText = label ?? AI_KIND_LABEL[kind]
  return (
    <span className={`ai-badge ${kind}`} title={`${name} · ${kindText} — ${note ?? AI_KIND_HINT[kind]}`}>
      <span className="ai-dot" aria-hidden="true" />
      <span className="ai-name">{name}</span>
      <small className="ai-kind">· {kindText}</small>
    </span>
  )
}

/** 부가 실제로 쓰는 도구의 작은 태그. ai-company/ORG.md의 ‘부서별 실제 사용 도구’ 기준이다. */
export function OrgTools({ id, name, list = false }: { id: UnitId; name: string; list?: boolean }) {
  const { tools } = ORG_STAFF[id]
  if (!tools.length) return null
  if (list)
    return (
      <ul className="unit-tool-list" aria-label={`${name} 실제 사용 도구`}>
        {tools.map((t) => (
          <li key={t}>
            <span className="tool-tag">{t}</span>
          </li>
        ))}
      </ul>
    )
  return (
    <div className="org-tools" role="group" aria-label={`${name} 실제 사용 도구`}>
      <span className="org-tools-label">도구</span>
      {tools.map((t) => (
        <span key={t} className="tool-tag">
          {t}
        </span>
      ))}
    </div>
  )
}

/** 조직도 카드 안: 산하 팀 칩 묶음. 팀이 없는 부는 자체 수행이라고 적는다. */
export function OrgTeamChips({ id, name }: { id: UnitId; name: string }) {
  const { teams, auto } = ORG_STAFF[id]
  return (
    <div className="team-chips" role="group" aria-label={`${name} 산하 팀`}>
      {teams.length ? teams.map((t) => <TeamChip key={t.name} team={t} />) : <span className="team-chip none">{NO_TEAM}</span>}
      {auto && <small className="org-auto">{auto}</small>}
    </div>
  )
}

/** 조직도 카드 안: 담당 AI 배지 묶음. 실시간 연결이 있으면(agents) 실제 신호를 따르고, 서버 등록 여부(providers)로 0원 AI를 표시한다. */
export function OrgAiBadges({ id, name, agents, providers }: { id: UnitId; name: string; agents?: readonly Heartbeat[]; providers?: ProviderStatus | null }) {
  const { ais } = ORG_STAFF[id]
  return (
    <div className="ai-badges" role="group" aria-label={`${name} 담당 AI`}>
      {ais.map((ai) => {
        const state = aiStateOf(ai, agents, providers ?? null)
        return <AiBadge key={ai.name} name={ai.name} kind={state.kind} label={state.label} note={state.note} />
      })}
    </div>
  )
}

/** 부 상세 화면 머리말 아래: 산하 팀 설명과 담당 AI 목록을 한눈에. 로그인했으면 서버 등록 여부를 바로 읽는다. */
export function UnitStaff({ id, agents, kv }: { id: UnitId; agents?: readonly Heartbeat[]; kv?: Pick<Kv, 'connected' | 'session' | 'token'> }) {
  const { teams, ais, auto } = ORG_STAFF[id]
  const unitName = UNITS.find((u) => u.id === id)?.name ?? id
  const providers = useProviders(kv)
  return (
    <div className="unit-staff" role="group" aria-label="산하 팀과 담당 AI">
      <div className="unit-staff-row">
        <span className="unit-staff-label">산하 팀</span>
        {teams.length ? (
          <ul className="unit-team-list" aria-label="산하 팀">
            {teams.map((t) => (
              <li key={t.name}>
                <TeamChip team={t} /> <small>{t.note}</small>
              </li>
            ))}
          </ul>
        ) : (
          <small className="unit-none">{NO_TEAM}</small>
        )}
      </div>
      {auto && <p className="org-auto">{auto}</p>}
      <div className="unit-staff-row">
        <span className="unit-staff-label">실제 도구</span>
        <OrgTools id={id} name={unitName} list />
      </div>
      <div className="unit-staff-row">
        <span className="unit-staff-label">담당 AI</span>
        <ul className="unit-ai-list" aria-label="담당 AI">
          {ais.map((ai) => {
            const state = aiStateOf(ai, agents, providers)
            return (
              <li key={ai.name}>
                <AiBadge name={ai.name} kind={state.kind} label={state.label} note={state.note} /> <small>{state.note}</small>
              </li>
            )
          })}
        </ul>
      </div>
    </div>
  )
}

/** 조직도 화면의 담당 AI 배지 색 안내 */
export function OrgAiLegend() {
  return (
    <ul className="org-legend" aria-label="담당 AI 배지 안내">
      {AI_KINDS.map((kind) => (
        <li key={kind}>
          <span className={`ai-dot ${kind}`} aria-hidden="true" /> <b>{AI_KIND_LABEL[kind]}</b> <small>{AI_KIND_HINT[kind]}</small>
        </li>
      ))}
    </ul>
  )
}
