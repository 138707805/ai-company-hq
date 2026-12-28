import type { ReactNode } from 'react'
import type { ViewProps } from '../App'
import { DIRECTS, DIVISIONS, SECRETARIAT, UNITS, type UnitId } from '../data'
import { divisionRoute } from '../history'
import type { Heartbeat } from '../acting'
import { OrgAiBadges, OrgAiLegend, OrgTeamChips, OrgTools } from '../OrgStaff'
import { unitMetrics } from '../ops'
import { rejection } from '../qa'
import { useProviders } from '../useProviders'
import { ActingLine } from './Acting'
import DispatchTable from './Dispatch'
import { ActingSwitch } from './Unit'

/** 전사 조직도. 개요와 조직도 화면이 함께 쓰고, children은 총괄 비서실 칸에 더 넣을 것이다. */
export function OrgTree({ state, now, link, agents, kv, children }: Pick<ViewProps, 'state' | 'now' | 'link' | 'kv'> & { agents?: readonly Heartbeat[]; children?: ReactNode }) {
  const metrics = unitMetrics(state, now)
  // 로그인했으면 0원 AI의 서버 등록 여부를 한 번만 읽어 카드 배지에 반영한다.
  const providers = useProviders(kv)

  const unit = (id: UnitId) => {
    const { name } = UNITS.find((u) => u.id === id)!
    const { text, waiting } = metrics[id]
    const rejected = rejection(state.qa, id)
    return (
      <li key={id} className={waiting ? 'waiting' : undefined}>
        <div className="node">
          <b>{name}</b>
          {DIRECTS.some((d) => d.id === id) && <span className="badge">직속</span>}
          <span>
            {text}{' '}
            {waiting > 0 && (
              <span className="badge wait">
                승인<span className="sr"> 대기</span> {waiting}
              </span>
            )}
          </span>
          {rejected && <em className="badge reject" title={rejected}>{rejected}</em>}
          <OrgTeamChips id={id} name={name} />
          <OrgTools id={id} name={name} />
          <OrgAiBadges id={id} name={name} agents={agents} providers={providers} />
          <a className="cover" {...link(divisionRoute(id))} aria-label={`${name}, 화면 열기`} />
        </div>
      </li>
    )
  }

  return (
    <ul className="tree" aria-label="전사 조직도">
      <li>
        <div className="node">
          <b>CEO (범용)</b>
        </div>
        <ul className="staff">
          <li>
            <div className="node">
              <b>{SECRETARIAT.name}</b>
              {children}
            </div>
            {/* 직속 3실(독립 참모)과 실무 8부(총괄 비서실 직속)를 다른 섹션으로 나눈다. 검수실 아래로 부 연결선이 이어지지 않는다. */}
            <div className="org-group direct-group" role="group" aria-label="직속 3실 · 독립 참모 (총괄 비서실 직속)">
              <p className="tree-caption"><span>직속 3실 · 독립 참모</span> <small>총괄 비서실 직속</small></p>
              <ul className="direct">{DIRECTS.map((d) => unit(d.id))}</ul>
            </div>
            <div className="org-group branch-group" role="group" aria-label="실무 8부 (총괄 비서실 직속)">
              <p className="tree-caption"><span>실무 8부</span> <small>총괄 비서실 직속 · 검수실 산하 아님</small></p>
              <ul className="branches">{DIVISIONS.map((d) => unit(d.id))}</ul>
            </div>
          </li>
        </ul>
      </li>
    </ul>
  )
}

export default function Org({ state, update, announce, now, link, live, kv }: ViewProps) {
  return (
    <>
      <div className="head">
        <h2>조직도</h2>
        <a className="live org-open" {...link({ tab: 'diagnosis' })}>조직진단 보기</a>
        <p>칸을 누르면 그 부 화면으로 갑니다. 칸 아래 알약 칩이 산하 팀, 작은 태그가 실제 사용 도구, 색 배지가 담당 AI입니다. 로그인하면 0원 AI의 서버 등록 상태를 배지에 반영합니다.</p>
      </div>
      <OrgTree state={state} now={now} link={link} agents={live.agents} kv={kv}>
        <a className="cover" {...link({ tab: 'overview' })} aria-label={`${SECRETARIAT.name}, 개요 화면 열기`} />
        <ActingSwitch state={state} update={update} announce={announce} />
        <ActingLine state={state} live={live} now={now} />
      </OrgTree>
      <OrgAiLegend />
      <DispatchTable />
      {/* v2.26.1: 조직도 칸의 Tab 순서를 건드리지 않게 맨 아래에 작은 링크 하나만 둔다 */}
      <p className="wall-open-line">
        <a className="live org-open wall-open" {...link({ tab: 'chat', wall: true })} aria-label="조직도 배경화면 모드 열기">배경화면 모드 열기</a>
      </p>
    </>
  )
}
