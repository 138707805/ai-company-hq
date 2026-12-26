import { DISPATCH, DISPATCH_TITLE } from '../dispatch'

const HEADS = ['명령 키워드·유형', '담당 실·본부·팀', '기본 자동화 경로', '승인 게이트']

/** 전 부서 업무 분배표. 조직도와 헌법·SOP가 함께 쓴다. 넓지 않으면 한 행이 카드 한 장이 되고 열 이름은 칸마다 붙는다. */
export default function DispatchTable({ title = DISPATCH_TITLE }: { title?: string }) {
  return (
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
  )
}
