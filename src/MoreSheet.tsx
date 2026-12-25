import type { MouseEvent } from 'react'
import type { ViewProps } from './App'
import type { TabId } from './history'
import Icon from './Icon'
import Modal from './Modal'

/** 좁은 화면의 ‘더보기’ 시트. 탭바와 업무 칩에 없는 화면과 저장 안내·설정으로 간다. */
export default function MoreSheet({ items, tab, link, onSettings, onClose }: { items: { id: TabId; label: string }[]; tab: TabId; onSettings: () => void; onClose: () => void } & Pick<ViewProps, 'link'>) {
  return (
    <Modal className="sheet" labelledBy="more-title" onClose={onClose} light>
      <div className="command-head">
        <h2 id="more-title">더보기</h2>
        <button type="button" onClick={onClose} aria-label="더보기 닫기">
          <Icon name="close" />
        </button>
      </div>
      <ul>
        {items.map(({ id, label }) => {
          const { href, onClick } = link({ tab: id })
          const go = (e: MouseEvent) => {
            onClick(e)
            onClose() // 지금 화면을 다시 누르면 이동이 없으니 직접 닫는다.
          }
          return (
            <li key={id}>
              <a href={href} onClick={go} aria-current={id === tab ? 'page' : undefined}>
                <Icon name={id} />
                <span>{label}</span>
                {id === tab && <small aria-hidden="true">현재</small>}
                <Icon name="chevron" />
              </a>
            </li>
          )
        })}
        <li>
          <button type="button" onClick={onSettings}>
            <Icon name="settings" />
            <span>저장 안내·설정</span>
            <Icon name="chevron" />
          </button>
        </li>
      </ul>
    </Modal>
  )
}
