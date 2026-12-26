import type { ViewProps } from '../App'
import { MARKETING } from '../data'
import { CRITERIA, DIAGNOSED, ORGS, PERIOD, basisOf, kpiOf, kpiText, type OrgState, type OrgVerdict } from '../diagnosis'
import { divisionRoute } from '../history'
import { Bar } from './Projects'
import { Facts, Snapshot } from './Unit'

const STATE_TONE: Record<OrgState, string> = { '실전 가동': 'on', 반자동: '', '점검 필요': 'warn', 휴면: '' }
const VERDICT_TONE: Record<OrgVerdict, string> = { 유지: '', 보강: 'warn', '통폐합 후보': 'wait' }

export default function OrgDiagnosis({ link, now }: ViewProps) {
  return (
    <>
      <div className="head">
        <h2>조직진단</h2>
        <Snapshot date={DIAGNOSED} now={now} />
        <a className="live org-open" {...link({ tab: 'org' })}>업무 분배표 보기</a>
        <p>직속 3실과 8개 본부, 모두 {ORGS.length}개 조직을 {PERIOD} 실적으로 봅니다. 점수는 아래 자체 기준으로 계산했고 확인하지 못한 것은 미확인으로 적었습니다.</p>
      </div>
      <p className="card plate diagnosis-kpi">
        <b>{kpiText(kpiOf(ORGS))}</b>
        <small>보강/주의는 권고가 ‘보강’이거나 ‘통폐합 후보’인 조직 수입니다.</small>
      </p>
      <div className="tools diagnoses">
        {ORGS.map((o) => (
          <article key={o.id} className="card stack" aria-label={`${o.name} 진단`}>
            <h3>
              {o.name} <span className={`badge ${STATE_TONE[o.state]}`}>{o.state}</span> <span className={`badge ${VERDICT_TONE[o.verdict]}`}>권고 {o.verdict}</span>
            </h3>
            <div className="progress">
              <Bar label={`${o.name} 기여 점수`} value={o.score} />
              <b>{o.score}점</b>
            </div>
            <p>{o.why}</p>
            <Facts
              rows={[
                ['자동화', o.automations.join(' · ') || '이어진 자동화 없음'],
                ['7일 실적', o.outputs.join(' · ')],
                ['감점 근거', o.minus.join(' · ')],
                ...(o.manual ? [['사람 손', o.manual] as const] : []),
                ['점수 계산', basisOf(o)],
                ...(o.id === 'benefits' ? [['참고', `예하 ${MARKETING.name} (${MARKETING.state}), 상태 휴면·예비, 사유: ${MARKETING.reason}. 조직 수에는 넣지 않습니다`] as const] : []),
              ]}
            />
            <a className="live" {...link(divisionRoute(o.id))} aria-label={`${o.name} 화면 열기`}>화면 열기</a>
          </article>
        ))}
      </div>
      <section className="card plate stack" aria-labelledby="criteria-title">
        <h3 id="criteria-title">점수 기준(자체 기준)</h3>
        <Facts rows={CRITERIA} />
      </section>
    </>
  )
}
