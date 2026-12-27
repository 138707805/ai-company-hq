import type { ViewProps } from '../App'
import type { PartOf } from '../data'
import { copyPlain } from '../handover'
import { DRAFT_NOTICE, LAW_OPEN_API, LEGAL_DISCLAIMER, LEGAL_HUB_LINKS, LEGAL_PANELS, LEGAL_TEMPLATES, doneIn } from '../legal'
import { toggle } from '../logic'
import { External } from './Projects'
import { UnitHead, usePart } from './Unit'

const PARTS = Object.keys(LEGAL_PANELS) as PartOf<'legal'>[]

export default function Legal({ state, update, announce, now, live, kv }: ViewProps) {
  const [part, setPart] = usePart<PartOf<'legal'>>()
  const done = state.legal ?? []

  async function copy({ name, text }: (typeof LEGAL_TEMPLATES)[number]) {
    if (await copyPlain(text)) announce(`‘${name}’을 복사했습니다. 대괄호를 채우고 변호사 확인을 받으세요.`)
    else announce('복사하지 못했습니다. 브라우저의 클립보드 권한을 확인해 주세요', true)
  }

  const card = (name: PartOf<'legal'>) => {
    const { intro, ask, checks } = LEGAL_PANELS[name]
    const count = doneIn(checks, done)
    return (
      <section key={name} className="card checklist legal-checks" aria-label={`${name} 점검`}>
        <h3>
          {name} <span className={count === checks.length ? 'badge on' : 'badge warn'}>{count}/{checks.length}</span>
        </h3>
        <p>{intro}</p>
        <ul>
          {checks.map((c) => (
            <li key={c.id}>
              <label className="check">
                <input type="checkbox" checked={done.includes(c.id)} aria-label={c.name} aria-describedby={`note-${c.id}`} onChange={() => update('legal', toggle(done, c.id))} />
                <span>{c.name}</span>
              </label>
              <small id={`note-${c.id}`} className="proof">{c.note}</small>
            </li>
          ))}
        </ul>
        <p className="note">확인할 곳: {ask}</p>
      </section>
    )
  }

  const hub = (
    <section className="card stack" id="legal-hub" aria-labelledby="legal-hub-title">
      <h3 id="legal-hub-title">0원 법률 허브</h3>
      <ul className="orders" aria-label="0원 법률 허브">
        <li>
          <div>
            <b>{LAW_OPEN_API.name}</b> <span className="badge wait">{LAW_OPEN_API.status}</span>
            <small>{LAW_OPEN_API.note}</small>
          </div>
          <External href={LAW_OPEN_API.url} label={`${LAW_OPEN_API.name} 열기`}>열기</External>
        </li>
        {LEGAL_HUB_LINKS.map((l) => (
          <li key={l.name}>
            <div>
              <b>{l.name}</b>
              <small>{l.note}</small>
            </div>
            <External href={l.url} label={`${l.name} 열기`}>열기</External>
          </li>
        ))}
      </ul>
      <p className="note">무료 공개 검색·상담 링크만 두고 실제 상담·소송은 변호사에게 직접 맡깁니다. 슈퍼로이어 MCP는 유료 구독 전용이라 0원 모드에서 제외했습니다.</p>
    </section>
  )

  const drafts = (
    <section className="card stack" aria-label="복사용 기본 초안">
      <h3>
        복사용 기본 초안 <span className="badge warn">{DRAFT_NOTICE}</span>
      </h3>
      <p>[상대방], [날짜], [사실관계] 같은 대괄호 자리를 채워 쓰는 글입니다. 이 앱은 제출하거나 보내지 않습니다.</p>
      {LEGAL_TEMPLATES.map((t) => (
        <details key={t.id} className="draft">
          <summary>{t.name}</summary>
          <pre>{t.text}</pre>
          <button type="button" aria-label={`${t.name} 복사`} onClick={() => copy(t)}>복사</button>
        </details>
      ))}
    </section>
  )

  return (
    <>
      <UnitHead
        id="legal"
        state={state}
        now={now}
        live={live}
        kv={kv}
        part={part}
        onPart={setPart}
        panel={
          part && (
            <>
              {card(part)}
              {part === '분쟁·고소·고발 초안' && drafts}
            </>
          )
        }
      >
        <span className="badge">총괄 비서실 직속</span>
        <p className="disclaimer" role="note">{LEGAL_DISCLAIMER}</p>
      </UnitHead>
      {hub}
      {!part && (
        <div className="legal-all">
          {PARTS.map(card)}
          {drafts}
        </div>
      )}
    </>
  )
}
