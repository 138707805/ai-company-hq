// 이번 주 자원봉사의 모양과 고르는 규칙. 서버(functions/api/volunteer.ts)와 화면(VolunteerCard.tsx)이 함께 쓴다.
import { cleanText, kstDate } from './logic'

/** 한 주에 보여 주는 모집의 상한 */
export const VOLUNTEER_MAX = 5
/** 경기도의 시 코드(1365 자원봉사포털의 지역 코드). 이름이 공개 파일 금지어에 걸리는 네 곳은 뺐다. 고른 지역은 D1에만 둔다. */
export const AREAS: readonly (readonly [code: string, name: string])[] = [
  ['3740000', '수원시'], ['3780000', '성남시'], ['3940000', '고양시'], ['4050000', '용인시'], ['3860000', '부천시'], ['3930000', '안산시'], ['3830000', '안양시'],
  ['3990000', '남양주시'], ['5530000', '화성시'], ['3910000', '평택시'], ['3820000', '의정부시'], ['4010000', '시흥시'], ['4060000', '파주시'], ['3900000', '광명시'],
  ['4090000', '김포시'], ['5540000', '광주시'], ['4070000', '이천시'], ['5590000', '양주시'], ['4000000', '오산시'], ['3980000', '구리시'], ['4080000', '안성시'],
  ['5600000', '포천시'], ['4030000', '의왕시'], ['4040000', '하남시'], ['5700000', '여주시'], ['3920000', '동두천시'], ['3970000', '과천시'],
]
export const isArea = (v: unknown): v is string => AREAS.some(([code]) => code === v)

export interface VolunteerCall {
  id: string
  title: string
  org: string
  place: string
  /** 봉사 기간과 모집 마감(`YYYY-MM-DD`) */
  begin: string
  end: string
  close: string
  hours: string
  /** `토·일`. 자료의 요일을 읽지 못하면 빈 글이고, 화면이 확인하라고 알린다 */
  days: string
  /** 모집 인원과 신청 인원. 모르면 null */
  want: number | null
  applied: number | null
  /** 디지털·전기·통신 실력을 쓰는 일 */
  skill: boolean
}
export type VolunteerError = 'key_missing' | 'key' | 'limit' | 'api'
export interface VolunteerView {
  area: string
  /** 마지막으로 모은 시각. 아직이면 빈 글 */
  at: string
  error: VolunteerError | ''
  calls: VolunteerCall[]
}

export const callUrl = (id: string) => `https://www.1365.go.kr/vols/P9210/partcptn/timeCptn.do?type=show&progrmRegistNo=${id}`

const DAY = 86_400_000
/** 가장 최근 목요일 오전 9시(KST). 주말 전에 신청할 틈을 둔다. */
export function lastThursday(now: number): number {
  const nine = Date.parse(`${kstDate(now)}T09:00:00+09:00`)
  const back = (new Date(nine).getUTCDay() + 3) % 7 // 목요일이면 0
  return nine - back * DAY - (back === 0 && now < nine ? 7 * DAY : 0)
}

const ENTITIES: Record<string, string> = { lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' }
const decode = (text: string) =>
  text
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|(lt|gt|quot|apos|amp));/gi, (_, dec, hex, name) => {
      const code = dec ? Number(dec) : parseInt(hex, 16)
      return name ? ENTITIES[name.toLowerCase()] : code <= 0x10ffff ? String.fromCodePoint(code) : ''
    })
/** Workers에는 DOMParser가 없다. 이 API의 답은 겹치지 않는 납작한 태그라 정규식으로 충분하다. */
export const tag = (xml: string, name: string) => cleanText(decode(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`).exec(xml)?.[1] ?? ''), 200)
export const items = (xml: string) => [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map((m) => m[1])

const date = (v: string) => (/^\d{8}$/.test(v) ? `${v.slice(0, 4)}-${v.slice(4, 6)}-${v.slice(6)}` : /^\d{4}-\d\d-\d\d/.exec(v)?.[0] ?? '')
const count = (v: string) => (/^\d+$/.test(v) ? Number(v) : null)
function clock(v: string): string {
  const n = count(v)
  if (n === null) return ''
  const [h, m] = n > 24 ? [Math.floor(n / 100), n % 100] : [n, 0]
  return `${h}시${m ? ` ${m}분` : ''}`
}
const WEEK = '월화수목금토일'
/** `1111100`처럼 월요일부터 적은 일곱 자리나 `토,일`을 읽는다. 둘 다 아니면 null이다. */
function weekdays(v: string): string[] | null {
  const days = /^[01]{7}$/.test(v) ? [...WEEK].filter((_, i) => v[i] === '1') : [...WEEK].filter((d) => v.includes('매일') || v.replaceAll('요일', '').includes(d))
  return days.length ? days : null
}

const SKILL = /디지털|스마트폰|키오스크|컴퓨터|코딩|인공지능|\bAI\b|정보화|전기|통신/i
/** 달마다 새 번호로 다시 올리는 같은 모집을 알아본다. 숫자와 기호를 빼고 견준다. */
export const sameKey = (org: string, title: string) => `${org}|${title}`.replace(/\d+\s*월|[^\p{L}|]/gu, '')

/** 목록 한 줄에서 상세를 열어 볼 만한지. 상태 코드의 뜻은 문서에 없어 모집 날짜로만 가른다. */
export function candidate(item: string, today: string): { id: string; key: string; close: string; skill: boolean; org: string } | null {
  const id = tag(item, 'progrmRegistNo')
  const title = tag(item, 'progrmSj')
  const org = tag(item, 'nanmmbyNm')
  const close = date(tag(item, 'noticeEndde'))
  if (!/^\d+$/.test(id) || !title || tag(item, 'adultPosblAt') === 'N') return null
  if (!close || close < today || date(tag(item, 'noticeBgnde')) > today) return null
  return { id, key: sameKey(org, title), close, org, skill: SKILL.test(title) }
}

/** 상세에서 보여 줄 것만 꺼낸다. 담당자 이름과 연락처는 담지 않는다. 평일에만 하거나 다 찬 모집은 null이다. */
export function callOf(item: string, skill: boolean): VolunteerCall | null {
  const days = weekdays(tag(item, 'actWkdy'))
  const rest = days?.filter((d) => '토일'.includes(d))
  const want = count(tag(item, 'rcritNmpr'))
  const applied = count(tag(item, 'appTotal'))
  const begin = date(tag(item, 'progrmBgnde'))
  const end = date(tag(item, 'progrmEndde'))
  if (rest?.length === 0 || tag(item, 'adultPosblAt') === 'N') return null
  if (begin === end && want !== null && applied !== null && applied >= want) return null // 하루짜리만 가른다. 여러 날이면 모집 인원이 하루 기준이다.
  const [from, to] = [clock(tag(item, 'actBeginTm')), clock(tag(item, 'actEndTm'))]
  return {
    id: tag(item, 'progrmRegistNo'), title: tag(item, 'progrmSj'), org: tag(item, 'mnnstNm') || tag(item, 'nanmmbyNm'), place: tag(item, 'actPlace'),
    begin, end, close: date(tag(item, 'noticeEndde')), hours: from && to ? `${from}~${to}` : '', days: rest?.join('·') ?? '', want, applied, skill,
  }
}
