// 명령·보고 하나의 상세 창. CEO 명령창, 비서실 채팅, 홈 비서실 보고가 모두 이 창을 같은 모양으로 연다.
// 진행 상태 타임라인, 담당 부서·AI·분류, 서버에 저장된 결과 보고 전문(복사 버튼), 결과물(네이티브 <video>)을 보여 준다.
import { useState } from 'react'
import { isTaskAi, aiName } from './agents'
import Artifacts from './Artifacts'
import type { Artifact } from './artifact'
import { statusOf } from './commandStatus'
import { assignLabel, toolOf } from './commands'
import type { UnitId } from './data'
import Icon from './Icon'
import { kstMinute } from './logic'
import Modal from './Modal'

/** 상세 창에 보여 줄 명령·보고 한 건. 서버의 RemoteCommand와 이 기기에만 있는 명령을 같은 모양으로 받는다. */
export interface DetailCommand {
  id: string
  /** 접수 시각(ISO) */
  at: string
  text: string
  /** 서버 처리 상태(queued·running·done·blocked…) */
  status: string
  note: string
  division?: string
  ai?: string[]
  tool?: string
  /** 상태가 마지막으로 바뀐 시각(ISO) */
  updatedAt?: string
  artifacts?: Artifact[]
}

export interface TimelineStep {
  key: 'created' | 'progress' | 'closed'
  label: string
  /** ISO 시각. 아직 일어나지 않았으면 undefined */
  at?: string
  state: 'done' | 'active' | 'wait'
}

/** 2.20까지 서버가 메모를 자르던 길이. 잘린 뒷부분은 되살릴 수 없다. */
const CUT = 300

const CLOSED = ['done', 'blocked', 'cancelled', 'rejected']

/** ① 접수 → ② 진행 → ③ 완료/보류. 서버에는 상태를 바꾼 마지막 시각(updatedAt) 하나만 있어, 진행과 완료가 같은 시각을 가리킨다. */
export function timelineOf({ at, status, updatedAt }: Pick<DetailCommand, 'at' | 'status' | 'updatedAt'>): TimelineStep[] {
  const closed = CLOSED.includes(status)
  const closedLabel = status === 'blocked' ? '보류' : status === 'cancelled' ? '취소' : status === 'rejected' ? '반려' : '완료'
  const changed = status !== 'queued' ? updatedAt : undefined
  return [
    { key: 'created', label: '접수', at, state: 'done' },
    { key: 'progress', label: '진행', at: status === 'running' ? (updatedAt ?? at) : changed, state: status === 'running' ? 'active' : closed ? 'done' : 'wait' },
    { key: 'closed', label: closedLabel, at: closed ? (updatedAt ?? at) : undefined, state: closed ? 'done' : status === 'running' ? 'active' : 'wait' },
  ]
}

const when = (at?: string) => (at && !Number.isNaN(Date.parse(at)) ? `${kstMinute(Date.parse(at))} KST` : '기록 없음')

export default function CommandDetail({ item, onClose, onChat }: { item: DetailCommand; onClose: () => void; onChat?: () => void }) {
  const { label, tone } = statusOf(item.status)
  const steps = timelineOf(item)
  const [copied, setCopied] = useState<'' | 'ok' | 'fail'>('')
  const tool = item.tool || toolOf((item.division || null) as UnitId | null)
  const ais = (item.ai ?? []).filter(isTaskAi)

  async function copy() {
    try {
      await navigator.clipboard.writeText(item.note)
      setCopied('ok')
    } catch {
      setCopied('fail')
    }
  }

  return (
    <Modal labelledBy="command-detail-title" className="command-detail" onClose={onClose} light>
      <div className="artifact-head detail-head">
        <h2 id="command-detail-title">{item.text}</h2>
        <span className={`badge ${tone}`}>{label}</span>
        <button type="button" onClick={onClose} aria-label="상세 닫기">
          <Icon name="close" />
        </button>
      </div>
      <div className="detail-body">
        <ol className="detail-timeline" aria-label="진행 상태 타임라인">
          {steps.map((step, i) => (
            <li key={step.key} className={step.state} data-step={step.key}>
              <span className="detail-step-no" aria-hidden="true">{i + 1}</span>
              <b>{step.label}</b>
              {step.at && step.state !== 'wait' ? <time dateTime={step.at}>{when(step.at)}</time> : <span className="detail-step-wait">{step.state === 'active' ? '진행 중' : '대기'}</span>}
            </li>
          ))}
        </ol>
        <p className="detail-meta" aria-label="담당·분류">
          <span className="badge">{assignLabel((item.division || null) as UnitId | null, item.text)}</span>
          {tool && <span className="badge">{tool}</span>}
          {ais.map((id) => (
            <span key={id} className="badge">{aiName(id)}</span>
          ))}
        </p>
        <section className="detail-report" aria-label="전체 결과 보고">
          <div className="detail-report-head">
            <h3>전체 결과 보고</h3>
            <button type="button" onClick={copy} disabled={!item.note}>보고 복사</button>
          </div>
          {item.note ? <p className="detail-note">{item.note}</p> : <p className="note">아직 결과 보고가 없습니다. 대기 또는 진행 중입니다.</p>}
          {item.note.length === CUT && <p className="note">이 보고는 이전 버전에서 앞 300자만 저장돼 뒤가 잘렸을 수 있습니다.</p>}
          {copied && (
            <p className={copied === 'ok' ? 'detail-copied' : 'error'} role="status">
              {copied === 'ok' ? '보고를 복사했습니다.' : '복사하지 못했어요. 브라우저의 클립보드 권한을 확인해 주세요.'}
            </p>
          )}
        </section>
        {item.artifacts && item.artifacts.length > 0 && <Artifacts artifacts={item.artifacts} />}
        <div className="form-actions detail-actions">
          {onChat && <button type="button" className="primary" onClick={onChat}>비서실 채팅으로 이어가기</button>}
          <button type="button" onClick={onClose}>닫기</button>
        </div>
      </div>
    </Modal>
  )
}
