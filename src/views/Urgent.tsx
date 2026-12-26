import type { ViewProps } from '../App'
import { focusSoon } from '../focus'
import type { TabId } from '../history'
import Icon from '../Icon'
import { signatureOf, urgentOf } from '../urgent'

/** 개요 맨 위의 긴급 결재 한 줄. 닫으면 수치가 바뀔 때까지 다시 나오지 않는다. */
export default function Urgent({ state, update, now, link }: Pick<ViewProps, 'state' | 'update' | 'now' | 'link'>) {
  const urgent = urgentOf(state, now)
  /** 좁은 화면에서는 before와 after를 뺀 text만 보인다. */
  const items: { count: number; before?: string; text: string; after?: string; tab: TabId; place: string }[] = [
    { count: urgent.due, before: 'D-7 이내 ', text: '마감', tab: 'schedule', place: '일정' },
    { count: urgent.approval, text: '승인 대기', tab: 'qa', place: '검수팀' },
    { count: urgent.fix, text: 'GPT 보완', after: ' 필요', tab: 'qa', place: '검수팀' },
  ]
  const shown = items.filter((i) => i.count)
  if (!shown.length || state.urgentDismissed === signatureOf(urgent)) return null
  return (
    <section className="urgent" aria-labelledby="urgent-title">
      <h3 id="urgent-title">긴급 결재</h3>
      <ul>
        {shown.map(({ count, before = '', text, after = '', tab, place }) => (
          <li key={text}>
            <a {...link({ tab })} aria-label={`긴급: ${before}${text}${after} ${count}건, ${place} 화면 열기`}>
              <span className="wide">{before}</span>{text}<span className="wide">{after}</span> <b>{count}건</b>
            </a>
          </li>
        ))}
      </ul>
      <button
        type="button"
        aria-label="긴급 결재 배너 닫기"
        onClick={() => {
          update('urgentDismissed', signatureOf(urgent))
          focusSoon('main') // 누른 버튼은 화면에서 사라진다.
        }}
      >
        <Icon name="close" />
      </button>
    </section>
  )
}
