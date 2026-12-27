import { AI_STAFF, AI_STAFF_TITLE, DISPATCH, DISPATCH_TITLE } from '../dispatch'

const HEADS = ['명령 키워드·유형', '담당 실·본부·팀', '기본 자동화 경로', '승인 게이트']

/** 전 부서 업무 분배표. 조직도와 헌법·SOP가 함께 쓴다. 넓지 않으면 한 행이 카드 한 장이 되고 열 이름은 칸마다 붙는다. */
export default function DispatchTable({ title = DISPATCH_TITLE }: { title?: string }) {
  return (
    <>
      <section aria-labelledby="dispatch-title">
        <div className="head">
          <h2 id="dispatch-title">{title}</h2>
          <p>모든 지시를 이 표의 담당에게 나눕니다. 명령창도 같은 표로 담당을 고릅니다.</p>
        </div>
        <table className="sheet-table dispatch">
          <caption className="sr">{DISPATCH_TITLE}</caption>
          <thead>
            <tr>
              {HEADS.map((h) => (
                <th key={h} scope="col">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {DISPATCH.map((d) => (
              <tr key={d.no}>
                <th scope="row">
                  <span>{d.no}</span> {d.keywords.join('/')}
                </th>
                {[d.owner, d.automation, d.gate].map((text, i) => (
                  <td key={HEADS[i + 1]} data-label={HEADS[i + 1]}>{text}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <AiStaffTable />
    </>
  )
}

const AI_HEADS = ['본부·실', '담당 AI·도구', '역할', '실제 연결·준비 상태 (0원 기준)']

/** 본부별 전담 AI 배치 현황. 0원 기준 실제 연결과 준비만 된 것을 나눠 적는다. 조직도와 헌법·SOP 화면에 함께 보인다. */
export function AiStaffTable() {
  return (
    <section aria-labelledby="ai-staff-title">
      <div className="head">
        <h2 id="ai-staff-title">{AI_STAFF_TITLE}</h2>
        <p>본부마다 맡은 AI와 도구입니다. 실제로 붙어 있는 것과 준비만 된 것을 나눠 적고, 검수실은 만든 AI와 다른 뇌로 교차 검수합니다.</p>
      </div>
      <table className="sheet-table dispatch ai-staff">
        <caption className="sr">{AI_STAFF_TITLE}</caption>
        <thead>
          <tr>
            {AI_HEADS.map((h) => (
              <th key={h} scope="col">{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {AI_STAFF.map((row) => (
            <tr key={row.id}>
              <th scope="row">{row.unit}</th>
              {[row.ai, row.role, row.state].map((text, i) => (
                <td key={AI_HEADS[i + 1]} data-label={AI_HEADS[i + 1]}>{text}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}
