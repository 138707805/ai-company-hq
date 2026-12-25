import { useState } from 'react'
import { api } from '../kv'
import { kstMinute } from '../logic'
import { OSINT_GROUPS, OSINT_SAMPLE, readOsint, type Osint as Feed } from '../osint'
import { External } from './Projects'

const time = (iso: string) => (Number.isNaN(Date.parse(iso)) ? null : `${kstMinute(Date.parse(iso))} KST`)

/** 정보센터의 공개 피드. 버튼을 눌렀을 때만 /api/osint를 부른다. */
export default function Osint() {
  const [feed, setFeed] = useState<Feed | null>(null)
  const [message, setMessage] = useState('')

  async function load() {
    setMessage('불러오는 중입니다')
    const { data, error } = await api('osint')
    const next = data ? readOsint(data.osint) : null
    setFeed(next)
    setMessage(next ? `모아 둔 피드를 불러왔습니다${time(next.updatedAt) ? ` · ${time(next.updatedAt)} 갱신` : ''}` : `${error ?? '아직 모아 둔 피드가 없습니다'}. 아래 공개 피드를 직접 여세요.`)
  }

  return (
    <section className="osint" aria-labelledby="osint-title">
      <div className="head">
        <h2 id="osint-title">정보센터 공개 피드(OSINT)</h2>
        <p>누구나 볼 수 있는 공개 자료만 다룹니다.</p>
        <button type="button" onClick={load}>피드 불러오기</button>
      </div>
      <p className="note" role="status">{message}</p>
      <ul className="feeds">
        {OSINT_GROUPS.map((g) => (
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
