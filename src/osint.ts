// 정보센터 화면과 functions/api/hq.ts가 함께 쓴다. 공개 피드만 다룬다.
import { cleanText, isRecord } from './logic'

export interface OsintItem {
  title: string
  url: string
  source: string
  /** ISO 시각 */
  publishedAt: string
  summary: string
}
export interface Osint {
  updatedAt: string
  groups: Record<string, OsintItem[]>
}

export const OSINT_GROUPS = [
  { id: 'cyber', title: '보안·CVE', feeds: [['CISA 권고 RSS', 'https://www.cisa.gov/cybersecurity-advisories/all.xml'], ['CISA KEV', 'https://www.cisa.gov/resources-tools/resources/kev-catalog'], ['KISA 보호나라', 'https://www.boho.or.kr/main.do'], ['KISA 인터넷침해대응센터', 'https://www.krcert.or.kr'], ['KISA', 'https://www.kisa.or.kr']] },
  { id: 'ai', title: 'AI·빅테크·오픈소스', feeds: [['OpenAI News RSS', 'https://openai.com/news/rss.xml'], ['Google DeepMind Blog', 'https://deepmind.google/blog/'], ['Hugging Face Blog', 'https://huggingface.co/blog/feed.xml'], ['GitHub Blog', 'https://github.blog/feed/'], ['MIT Technology Review AI', 'https://www.technologyreview.com/topic/artificial-intelligence/']] },
  { id: 'space', title: '공개 우주·항공·기상', feeds: [['NASA RSS', 'https://www.nasa.gov/rss-feeds/'], ['Spaceflight Now 발사 일정', 'https://spaceflightnow.com/launch-schedule/'], ['기상청 날씨누리', 'https://www.weather.go.kr'], ['NOAA NWS', 'https://www.weather.gov/'], ['FAA Newsroom', 'https://www.faa.gov/newsroom']] },
  { id: 'world', title: '국제안보·외교 보도', feeds: [['UN News 평화·안보', 'https://news.un.org/en/news/topic/peace-and-security'], ['IAEA 주요 소식 RSS', 'https://www.iaea.org/feeds/topnews'], ['Breaking Defense', 'https://breakingdefense.com/'], ['Defense News', 'https://www.defensenews.com/'], ['CFR', 'https://www.cfr.org/'], ['BBC World', 'https://www.bbc.com/news/world']] },
] as const

/** KV의 hq:osint에 넣을 JSON의 예시. 수집기(Workers)는 이 모양으로 저장한다. */
export const OSINT_SAMPLE: Osint = {
  updatedAt: '2026-12-25T00:00:00.000Z',
  groups: {
    cyber: [{ title: '예시 제목', url: 'https://example.com/post', source: '예시 출처', publishedAt: '2026-12-25T00:00:00.000Z', summary: '두 문장 이내 요약' }],
    ai: [],
    space: [],
    world: [],
  },
}

/** 외부 피드에서 온 글이므로 글자 수를 줄이고 https 링크만 남긴다. 모양이 다르면 null. */
export function readOsint(value: unknown): Osint | null {
  if (!isRecord(value) || !isRecord(value.groups)) return null
  const { groups } = value
  const items = (list: unknown) =>
    (Array.isArray(list) ? list : [])
      .filter(isRecord)
      .map((i) => ({ title: cleanText(i.title, 200), url: cleanText(i.url, 2000), source: cleanText(i.source, 80), publishedAt: cleanText(i.publishedAt, 40), summary: cleanText(i.summary, 300) }))
      .filter((i) => i.title && i.url.startsWith('https://'))
      .slice(0, 20)
  return { updatedAt: cleanText(value.updatedAt, 40), groups: Object.fromEntries(OSINT_GROUPS.map((g) => [g.id, items(groups[g.id])])) }
}
