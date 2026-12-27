import { useState } from 'react'
import type { ViewProps } from '../App'
import { toolOf } from '../commands'
import type { PartOf } from '../data'
import { OFFLINE, api, assistOf, linkAfter, signedIn, type Assist } from '../kv'
import { kstMinute } from '../logic'
import { INTEL_NOTES, SUMMARY_REQUEST } from '../ops'
import { OSINT_GROUPS, OSINT_SAMPLE, readOsint, type Osint as Feed } from '../osint'
import { FEEDS_OF, INTEL_BOUNDS, INTEL_TEAMS } from '../parts'
import { External } from './Projects'
import { UnitHead, usePart } from './Unit'

const time = (iso: string) => (Number.isNaN(Date.parse(iso)) ? null : `${kstMinute(Date.parse(iso))} KST`)

/** 무료 AI에 공개 소식 요약을 부탁한다. 로그인하지 않았으면 서버를 부르지 않고 안내만 한다. */
function Summary({ kv, setKv, link }: Pick<ViewProps, 'kv' | 'setKv' | 'link'>) {
  const [answer, setAnswer] = useState<Partial<Assist> & { error?: boolean }>({})

  async function ask() {
    if (!signedIn(kv)) return setAnswer({ text: 'KV에 연결하지 않아 요약을 요청하지 않았습니다. 보안실에서 로그인한 뒤 다시 눌러 주세요.' })
    setAnswer({ text: '요약하는 중입니다' })
    const { data, error } = await api('ask', kv.token, { text: SUMMARY_REQUEST })
    setKv(linkAfter(error))
    setAnswer(assistOf(data) ?? { text: error ?? '요약을 받지 못했습니다. 잠시 뒤에 다시 눌러 주세요.', error: error !== OFFLINE })
  }

  return (
    <section aria-labelledby="summary-title">
      <div className="head">
        <h2 id="summary-title">즉시 요약</h2>
        <p>모아 둔 피드가 있으면 그 제목까지, 없으면 마지막으로 동기화한 현황만 보고 답합니다.</p>
        <button type="button" className="primary" onClick={ask}>즉시 요약 요청</button>
      </div>
      <div className="summary" role="status">
        {answer.text && (
          <p className={answer.error ? 'error' : undefined}>
            {answer.text}
            {answer.by && <small>{answer.by}</small>}
          </p>
        )}
      </div>
      {answer.text && !signedIn(kv) && <a className="live" {...link({ tab: 'security' })}>보안실 열기</a>}
    </section>
  )
}

/** 공개 피드. [피드 불러오기]나 실무 파트를 눌렀을 때만 /api/osint를 부른다. */
function useFeeds() {
  const [feed, setFeed] = useState<Feed | null>(null)
  const [message, setMessage] = useState('')

  async function load() {
    setMessage('불러오는 중입니다')
    const { data, error } = await api('osint')
    const next = data ? readOsint(data.osint) : null
    setFeed(next)
    setMessage(next ? `모아 둔 피드를 불러왔습니다${time(next.updatedAt) ? ` · ${time(next.updatedAt)} 갱신` : ''}` : `${error ?? '아직 모아 둔 피드가 없습니다'}. 아래 공개 피드를 직접 여세요.`)
  }

  return { feed, message, load }
}

function Feeds({ feed, message, load, groups }: ReturnType<typeof useFeeds> & { groups: (typeof OSINT_GROUPS)[number][] }) {
  return (
    <section className="osint" aria-labelledby="osint-title">
      <div className="head">
        <h2 id="osint-title">공개 OSINT {groups.length}묶음</h2>
        <p>누구나 볼 수 있는 공개 자료만 다룹니다.</p>
        <button type="button" onClick={load}>피드 불러오기</button>
      </div>
      <p className="note" role="status">{message}</p>
      <ul className="feeds">
        {groups.map((g) => (
          <li key={g.id} className="card">
            <h3>{g.title}</h3>
            {feed && (
              <ul className="news">
                {feed.groups[g.id].map((item) => (
                  <li key={item.url}>
                    <External href={item.url} label={item.title}>{item.title}</External>
                    <p>{item.summary}</p>
                    <small>{[item.source, time(item.publishedAt)].filter(Boolean).join(' · ')}</small>
                  </li>
                ))}
                {!feed.groups[g.id].length && <li><p>모아 둔 소식이 없습니다.</p></li>}
              </ul>
            )}
            <ul className="links" aria-label={`${g.title} 공개 피드`}>
              {g.feeds.map(([name, url]) => (
                <li key={url}>
                  <External href={url} label={name}>{name}</External>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
      {!feed && (
        <details>
          <summary>샘플 스키마(JSON)</summary>
          <p className="note">수집기(Workers)가 KV의 hq:osint에 이 모양으로 저장하면 여기에 나옵니다.</p>
          <pre tabIndex={0}>{JSON.stringify(OSINT_SAMPLE, null, 2)}</pre>
        </details>
      )}
    </section>
  )
}

export default function Intel(props: ViewProps) {
  const [part, setPart] = usePart<PartOf<'intel'>>()
  const feeds = useFeeds()
  return (
    <>
      <UnitHead
        id="intel"
        state={props.state}
        now={props.now}
        live={props.live}
        kv={props.kv}
        part={part}
        onPart={(next) => {
          setPart(next)
          if (!feeds.message) feeds.load() // 아직 한 번도 부르지 않았을 때만
        }}
        panel
      >
        <p><b>담당 AI·도구</b> {toolOf('intel')}</p>
      </UnitHead>
      <section aria-labelledby="teams-title">
        <div className="head">
          <h2 id="teams-title">예하 {INTEL_TEAMS.length}팀</h2>
          <p>{INTEL_BOUNDS}</p>
        </div>
        <div className="tools teams">
          {INTEL_TEAMS.filter((t) => !part || t.name === part).map((t) => (
            <article key={t.name} className="card stack" aria-label={t.name}>
              <h3>{t.name}</h3>
              <p>{t.role}</p>
              <p>
                <span className="badge">{t.output}</span> {t.collects}
              </p>
              <div className="sources" role="group" aria-label={`${t.name} 공식 출처`}>
                <b>공식 출처</b>
                {t.sources.map(([name, url]) => (
                  <External key={url} href={url} label={`${t.name} ${name}`}>{name}</External>
                ))}
              </div>
              <p>
                <b>한계</b> {t.limit}
              </p>
            </article>
          ))}
        </div>
      </section>
      <Feeds {...feeds} groups={OSINT_GROUPS.filter((g) => !part || FEEDS_OF[part].includes(g.id))} />
      <Summary {...props} />
      <section aria-labelledby="notes-title">
        <div className="head">
          <h2 id="notes-title">최근 수집·분석 메모</h2>
          <p>확인한 사실만 짧게 적습니다.</p>
        </div>
        <div className="tools">
          {[...INTEL_NOTES, ...(props.state.personal?.notes ?? [])].map((n) => (
            <article key={n.title} className="card stack" aria-label={n.title}>
              <h3>{n.title}</h3>
              <small>{n.source}</small>
              <p>{n.body}</p>
              <p>
                <span className="badge">{n.verdict}</span>
              </p>
            </article>
          ))}
        </div>
      </section>
    </>
  )
}
