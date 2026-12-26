// 본부 화면에 채우는 실측 데이터와 계산. 화면과 테스트가 함께 쓰며, 시각은 모두 KST다.
import { LEGAL_DIRECT, MODES, PROJECTS, STATUS_LABEL, modeOf, type LeaderId, type PartOf, type UnitId } from './data'
import { LEGAL_CHECKS, LEGAL_PANELS, doneIn } from './legal'
import { contestDone, dday, deadlineMs, formatDeadline, mergeContests, mergeProjects, sortContests, type Tone } from './logic'
import { OSINT_GROUPS } from './osint'
import { isOpen, qaItems, qaWaiting } from './qa'
import type { State } from './storage'

const DAY = 86_400_000
/**
 * 아래 현황을 마지막으로 맞춘 날. 실시간 값이 아니다.
 * 2026-12-27 새벽 v2.11.0 실측과 Claude 주간 27%를 반영했고, 나머지 현황은 2026-12-26 실측이다.
 * 그 가운데 Console·Actions·KV·Flow 사용량은 2026-12-25에 읽은 값 그대로다.
 */
export const MEASURED = '2026-12-27'
/** 이번에 다시 보지 못해 그대로 이어 온 현황(보안 조치, 검수 큐의 근거 등)을 실측한 날 */
export const CARRIED = '2026-12-26'

/** 한 시점이거나, end까지 이어지는 기간. `YYYY-MM-DD` 또는 `YYYY-MM-DDTHH:mm`로 적는다. */
export interface Span {
  at: string
  end?: string
}
export interface Left {
  days: number
  label: string
  tone: Tone
}

/** 시각이 없는 날짜는 그날 전체로 본다. */
const opening = (at: string) => (at.length === 10 ? `${at}T00:00` : at)
export const closing = (at: string) => (at.length === 10 ? `${at}T23:59` : at)
const dateOf = (at: string) => at.slice(0, 10)
const addDays = (date: string, days: number) => new Date(Date.parse(date) + days * DAY).toISOString().slice(0, 10)

/** 공모전이 아닌 날짜에도 쓰는 D-day. 지난 날은 ‘마감 지남’이 아니라 ‘지남’으로 적는다. */
export function remaining(at: string, now: number): Left {
  const left = dday(closing(at), now)
  return left.tone === 'past' ? { ...left, label: left.days ? `지남 D+${-left.days}` : '오늘 지남' } : left
}
/** 다음에 챙길 시각과 D-day. 기간이 시작되기 전에는 시작, 그 뒤에는 끝을 센다. */
export function leftOf({ at, end }: Span, now: number): { deadline: string; left: Left } {
  if (!end) return { deadline: closing(at), left: remaining(at, now) }
  if (now < deadlineMs(opening(at))) return { deadline: opening(at), left: remaining(opening(at), now) }
  const left = remaining(end, now)
  return { deadline: closing(end), left: left.tone === 'past' ? left : { ...left, label: `진행 중 ${left.label}` } }
}
/** `2026.12.26 (토) 18:00`. 시각이 없으면 날짜와 요일만 적는다. */
export const formatAt = (at: string) => (at.length === 10 ? formatDeadline(opening(at)).slice(0, -6) : formatDeadline(at))
export const coversDate = ({ at, end = at }: Span, date: string) => dateOf(at) <= date && date <= dateOf(end)

// 교대근무

export type Shift = 'day' | 'night' | 'off'
export const SHIFT_LABEL: Record<Shift, string> = { day: '주간', night: '야간', off: '비번' }
/** 28일 주기의 첫날(월요일, 주간 첫날) */
export const SHIFT_START = '2026-12-21'
export const CYCLE = 28

/** 날짜가 주기의 며칠째인지(0부터). 기준일보다 앞선 날짜도 같은 주기로 센다. */
const cycleIndex = (date: string) => ((((Date.parse(date) - Date.parse(SHIFT_START)) / DAY) % CYCLE) + CYCLE) % CYCLE
/** 0~6일째는 주간, 그 뒤 21일은 비번·야간·비번을 되풀이해 8, 11, …, 26일째가 야간이다. */
export function shiftOf(date: string): Shift {
  const i = cycleIndex(date)
  return i < 7 ? 'day' : i % 3 === 2 ? 'night' : 'off'
}
/** 날짜가 든 주기의 28일. offset으로 앞뒤 주기를 고른다. */
export function shiftCycle(date: string, offset = 0) {
  const first = addDays(date, offset * CYCLE - cycleIndex(date))
  return Array.from({ length: CYCLE }, (_, i) => addDays(first, i)).map((d) => ({ date: d, shift: shiftOf(d) }))
}

export type Clash = '야간근무 겹침' | '전날 야간근무 주의'
/** 일정이 야간근무일에 걸리거나, 야간 다음 날 정오까지가 마감이면 겹친 것으로 본다. */
export function clashOf({ at, end = at }: Span): Clash | null {
  for (let date = dateOf(at); date <= dateOf(end); date = addDays(date, 1)) if (shiftOf(date) === 'night') return '야간근무 겹침'
  return shiftOf(addDays(dateOf(end), -1)) === 'night' && closing(end).slice(11) <= '12:00' ? '전날 야간근무 주의' : null
}

// 일정

export interface Plan extends Span {
  id: string
  name: string
  /** 요약 보고에 쓰는 짧은 이름 */
  short?: string
  /** 손으로 붙인 주의 배지. 야간근무 배지는 clashOf가 붙인다. */
  note?: string
  /** 공모전 화면과 같은 마감이면 그 id. 마감일과 완료 표시를 공모전 쪽 값으로 맞춘다. */
  contestId?: string
}

export const SCHEDULE: Plan[] = [
  { id: 'team-meeting', name: '팀 모임', at: '2026-12-26T18:00', note: '강추위 주의' },
  { id: 'grad-documents', name: '대학원 원본서류 마감', at: '2026-12-30T12:00', note: '종이 원본 보유 · 12/28(월) 오전 익일특급 권장' },
  { id: 'grad-register', name: '대학원 등록 기간', at: '2027-01-04', end: '2027-01-06' },
  { id: 'cell-scientist', name: 'Cell-Scientist 사전제안서 마감', short: 'Cell-Scientist', at: '2027-01-07T18:00', note: '승인 필요', contestId: 'cell-scientist' },
  { id: 'genrank', name: 'GenRank 동네 호명부 마감', short: 'GenRank', at: '2027-01-11T23:59', contestId: 'genrank' },
  { id: 'sangju', name: '상주시 대표축제 HWPX 마감', short: '상주시', at: '2027-01-15T18:00', contestId: 'sangju' },
  { id: 'anyang-home', name: '안양역 자취 후보 입주 가능일', short: '안양역 입주', at: '2027-01-16' },
  { id: 'daesung-ad', name: '대성 AI 영상 광고 마감', short: '대성', at: '2027-01-17T23:59', contestId: 'daesung-ad' },
  { id: 'exam-apply', name: '정보처리기사 필기 원서접수', short: '정보처리기사 필기 접수', at: '2027-01-18T10:00', end: '2027-01-21T18:00' },
]
const plan = (id: string) => SCHEDULE.find((s) => s.id === id)!

export interface AgendaItem extends Plan {
  /** 다음에 챙길 시각. 이 순서로 늘어놓는다. */
  deadline: string
  left: Left
  clash: Clash | null
  done: boolean
}

/** 가까운 순서의 전체 일정. 공모전 화면에서 고치고 지우고 더한 마감도 함께 따른다. */
export function agenda({ contests, schedule = [] }: Pick<State, 'contests' | 'schedule'>, now: number): AgendaItem[] {
  const merged = mergeContests(contests)
  const own = SCHEDULE.flatMap((item): Plan[] => {
    if (!item.contestId) return [item]
    const contest = merged.find((c) => c.id === item.contestId)
    return contest ? [{ ...item, at: contest.deadline }] : []
  })
  const added = merged.filter((c) => !SCHEDULE.some((s) => s.contestId === c.id)).map((c): Plan => ({ id: c.id, name: `${c.name} 마감`, short: c.name, at: c.deadline, contestId: c.id }))
  const items = [...own, ...added].map((item) => ({
    ...item,
    ...leftOf(item, now),
    clash: clashOf(item),
    done: item.contestId ? contestDone(merged.find((c) => c.id === item.contestId)!, contests.done) : schedule.includes(item.id),
  }))
  return sortContests(items, now)
}
export const upcoming = (items: AgendaItem[]) => items.filter((i) => !i.done && i.left.tone !== 'past')
/** 공모전 마감과 일정을 합친 7일 이내 건수. 같은 마감은 한 번만 센다. */
export const countDueSoon = (items: AgendaItem[]) => upcoming(items).filter((i) => i.left.days <= 7).length

/** [지시]가 붙는 한 줄. at이 있으면 D-day를 함께 보여 준다. */
export interface Order extends Partial<Span> {
  name: string
  /** 요약 보고에 쓰는 짧은 이름 */
  short?: string
  note?: string
  /** 대표만 할 수 있는 일이면 결재로 올릴 내용 */
  ask?: string
}
const isPast = ({ at, end }: Order, now: number) => at !== undefined && leftOf({ at, end }, now).left.tone === 'past'

// 비용

export const COST = {
  // week는 2026-12-27 04:07 claude.ai 사이드바 확인. 목 02:00에 초기화된다.
  claude: { session: 32, week: 27, weekReset: '2026-12-31T02:00', freeReset: '2026-12-25T16:59', promo: '2027-01-04T09:00', fable: '2027-03-09T16:59' },
  console: { spent: 171.78, limit: 180, reset: '2027-01-01T09:00', credit: 19.84, creditUntil: '2027-01-04T19:36' },
  key: { name: 'firelee-interview', until: '2026-12-30' },
  actions: {
    limit: 2000, used: 2038, reset: '2027-01-01T09:00',
    savings: [{ pr: 'earth-watch-ai #76', minutes: 402 }, { pr: 'satellite-attitude-training #3', minutes: 323 }],
  },
  kv: { reads: 6520, readLimit: 100_000, writes: 152, writeLimit: 1000 },
  flow: { used: 0, daily: 50 }, // used는 확인한 날(2026-12-25) 쓴 양이다. 13:51 KST에 50개가 모두 남아 있었다.
} as const
export const savedMinutes = COST.actions.savings.reduce((sum, s) => sum + s.minutes, 0)
const count = (n: number) => n.toLocaleString('en-US')
/** 소수 첫째 자리까지의 백분율. 100%를 넘지 않는다. */
export const percent = (used: number, limit: number) => Math.min(100, Math.round((used / limit) * 1000) / 10)
const { claude, console: api, actions, kv, flow } = COST
const spentPercent = Math.round(percent(api.spent, api.limit))
const apiLeft = `$${(api.limit - api.spent).toFixed(2)}`

export interface CostCard {
  title: string
  /** 이 카드를 보는 실무 파트 */
  part: PartOf<'cost'>
  sub?: string
  badge?: string
  meters?: { label: string; value: number; text: string; /** 개요의 비용 카드에도 실을 때 쓰는 이름 */ brief?: string; /** text가 길 때 개요에 적을 값 */ short?: string }[]
  rows: { term: string; text: string; at?: string }[]
}
export const COST_CARDS: CostCard[] = [
  {
    title: 'Claude Console API',
    part: 'Claude/API',
    meters: [{ brief: 'Claude Console', label: '이번 달 사용액', value: spentPercent, text: `$${api.spent} / $${api.limit} (${spentPercent}%)` }],
    rows: [
      { term: '남은 한도', text: apiLeft },
      { term: '리셋', text: '2027-01-01 09:00 KST', at: api.reset },
      { term: '결제', text: '결제 수단 없음 · 자동 충전 끔' },
      { term: '크레딧', text: `프로모션 크레딧 $${api.credit} (2027-01-04 19:36 만료)`, at: api.creditUntil },
    ],
  },
  {
    title: 'Claude Code 웹',
    part: 'Claude/API',
    sub: 'Opus 5.6 엑스트라',
    meters: [
      { brief: 'Claude Code 5시간', label: '5시간 사용률', value: claude.session, text: `${claude.session}%` },
      { brief: 'Claude Code 주간', label: '주간 사용률', value: claude.week, text: `${claude.week}%` },
    ],
    rows: [
      { term: '주간 리셋', text: '목 02:00 (2026-12-31 02:00 KST)', at: claude.weekReset },
      { term: '전체 초기화', text: '무료 전체 초기화 1회 12-25 16:59 KST 만료', at: claude.freeReset },
      { term: '프로모션', text: '2배 프로모션 2027-01-04 09:00 KST까지', at: claude.promo },
    ],
  },
  {
    title: 'GitHub Actions',
    part: 'GH Actions',
    meters: [{ brief: 'GitHub Actions', short: `${percent(actions.used, actions.limit)}% 소진`, label: '무료 한도 사용률', value: percent(actions.used, actions.limit), text: `무료 ${count(actions.limit)}분 ${percent(actions.used, actions.limit)}% 소진 (추정 ${count(actions.used)}분)` }],
    rows: [
      { term: '리셋', text: '2027-01-01 09:00 KST', at: actions.reset },
      { term: '절약 PR', text: `${actions.savings.length}건 완료: ${actions.savings.map((s) => `${s.pr} → −${s.minutes}분`).join(', ')}` },
      { term: '절약 예정', text: `월 −${savedMinutes}분` },
      { term: '안내', text: '공개 저장소 CI는 계속 무료' },
    ],
  },
  {
    title: 'Cloudflare Workers',
    part: 'CF/Flow',
    meters: [
      { label: 'KV 오늘 읽기', value: percent(kv.reads, kv.readLimit), text: `${kv.reads / 1000}k / ${kv.readLimit / 1000}k (${percent(kv.reads, kv.readLimit)}%)` },
      { label: 'KV 오늘 쓰기', value: percent(kv.writes, kv.writeLimit), text: `${kv.writes} / ${count(kv.writeLimit)} (${percent(kv.writes, kv.writeLimit)}%)` },
    ],
    rows: [
      { term: '재배포', text: 'orbital-watch-push cron 2분→10분 완료 (2026-12-25 15:17 KST, version d74f9fae)' },
      { term: '하루 실행', text: '720틱→144틱 (1/5)' },
    ],
  },
  {
    title: 'Google Flow',
    part: 'CF/Flow',
    badge: '매일 무료',
    meters: [{ brief: 'Google Flow 오늘', label: '오늘 쓴 크레딧', value: percent(flow.used, flow.daily), text: `${flow.used} / ${flow.daily}` }],
    rows: [
      { term: '크레딧', text: `매일 무료 ${flow.daily}크레딧, 현재 ${flow.used}/${flow.daily}` },
      { term: '소모량', text: 'Veo 3.1 Lite 10크레딧/생성' },
    ],
  },
  { title: 'Gemini / Workers AI', part: 'CF/Flow', badge: '0원 사수', rows: [{ term: '요금', text: '무료 티어' }] },
]
/** 개요의 비용 카드에 싣는 게이지. 첫 번째(Claude Console)를 크게 보여 준다. */
export const LIMITS = COST_CARDS.flatMap((c) => c.meters ?? []).flatMap(({ brief, ...m }) => (brief ? [{ ...m, brief }] : []))
/** part가 없으면 모든 파트가 함께 본다. */
export const COST_CHECKS: (Order & { part?: PartOf<'cost'> })[] = [
  { name: '결제수단·유료 업그레이드 금지' },
  { name: 'Kk-api-key 비활성 유지', part: 'Claude/API' },
  { name: `${COST.key.name} 키 12/30 전 교체(승인 필요)`, at: COST.key.until, part: 'Claude/API' },
  { name: 'Actions 1/1 리셋 후 재소진 방지 PR 머지', at: actions.reset, part: 'GH Actions' },
  { name: 'Cloudflare 유료 업그레이드 불필요', part: 'CF/Flow' },
  { name: '프로모션 크레딧 1/4 만료 전 소진 계획', at: api.creditUntil, part: 'Claude/API' },
]

// 실익관리

/** 무료 혜택과 만료. 만료가 정해진 것만 at이 있다. */
export const PERKS: Order[] = [
  { name: `Anthropic Console 프로모션 크레딧 $${api.credit}`, short: 'Console 크레딧', note: '2027-01-04 19:36 KST 만료 · 유료 전환 없이 소진 계획 · Console 월 한도와 별개', at: api.creditUntil },
  { name: 'Claude Code ‘Fable 초기화’ 1개', short: 'Fable 초기화', note: '2027-03-09 16:59 KST 만료 · 5시간 한도와 Fable 사용분 복구', at: claude.fable },
  { name: `Claude Code 주간 사용률 ${claude.week}%`, note: '2026-12-27 04:07 claude.ai 사이드바 확인 · 목 02:00 초기화 · 2배 프로모션 2027-01-04 09:00까지' },
  { name: `Google Flow 매일 무료 ${flow.daily}크레딧`, note: '매일 갱신(12-26 17:14 갱신 확인) · Veo 3.1 Lite 10크레딧/생성 · 워터마크 필수' },
  { name: 'Cloudflare Workers AI·KV 무료 한도', note: 'Workers AI 하루 10,000뉴런 · KV 하루 1,000쓰기' },
  { name: 'Gemini API 무료 티어', note: '서버에 GEMINI_API_KEY 있음' },
  { name: '소속기관 맞춤형 복지포인트', note: '팔로 범계점 학원수강비 청구 가능 · 올해 아직 미청구 · 연말 소멸 여부 미확인, 대표 확인 필요' },
  { name: '무료 전체 초기화권 1회', note: '12-25 16:59 만료로 이미 소멸 · 재발 방지 기록', at: claude.freeReset },
]
const register = plan('grad-register')
export const GRANTS: Order[] = [
  { name: '안양시 청년 월세 지원', note: '월 10만 원×10개월=총 100만 원 · 1인 가구 중위소득 120% 이하 · 2027년 3월경 공고 예상' },
  { name: '안양시 전·월세보증금 대출이자 지원', note: '잔액 연 1% 이내 최대 100만 원 · 중위소득 180% 이하 · 2027년 6~7월경 공고 예상 · 월세 지원과 3년 내 중복 불가' },
  { name: '청년전용 버팀목전세자금대출', note: '연 2.2~2.9%' },
  { name: '주거안정 월세대출', note: '우대형 1.3% · 일반형 1.8% · 월 최대 60만 원, 총 1,440만 원' },
  { name: '취학추천 학비감면', note: '아주대 정보통신대학원 신입학 때만 신청(입학 후 소급 불가) · 원본서류 12-30, 등록 2027-01-04~06 · 등록금 확인 후 판단 · 공직 취학추천 여부 미확인', at: register.at, end: register.end },
]
/** 만료가 정해져 있고 아직 남은 무료 혜택 */
const expiring = (now: number) => PERKS.filter((p) => p.at && !isPast(p, now))

// 보안

/** 관리자 콘솔 바로가기. 주소와 손으로 적은 상태만 둔다. 비밀번호, PIN, 토큰, 자동 로그인은 넣지 않는다. */
export const CONSOLES: { name: string; status: string; check: string; links: [label: string, url: string][] }[] = [
  { name: 'GitHub 보안·웹훅·Dependabot', status: '웹훅 등록 완료 · Dependabot 확인 필요', check: '31개 저장소의 Dependabot 알림이 꺼져 있습니다', links: [['웹훅 설정', 'https://github.com/138707805/ai-company-hq/settings/hooks'], ['계정 보안', 'https://github.com/settings/security']] },
  { name: 'Cloudflare 대시보드', status: 'Workers Free · Pages/D1/KV 정상', check: '무료 플랜 유지와 KV 쓰기 한도를 봅니다', links: [['대시보드', 'https://dash.cloudflare.com/']] },
  { name: 'Google 보안 활동', status: '점검 권장', check: '최근 보안 활동과 연결된 앱을 봅니다', links: [['보안 활동', 'https://myaccount.google.com/security']] },
  { name: 'Anthropic/Claude 콘솔', status: `크레딧 $${api.credit} (1/4 만료)`, check: '키 만료일과 월 한도를 봅니다', links: [['콘솔', 'https://console.anthropic.com/']] },
  { name: 'Render 대시보드', status: 'stock-ai 오류 로그 확인', check: 'stock-ai의 오류 로그를 봅니다', links: [['대시보드', 'https://dashboard.render.com/']] },
  { name: 'Naver Cloud / No-IP', status: 'STS 임시 키 공지 확인 · No-IP 0원 방치', check: '쓰고 있는 STS 임시 키가 있는지 봅니다', links: [['Naver Cloud', 'https://console.ncloud.com/'], ['No-IP', 'https://my.noip.com/']] },
  { name: 'Chrome 원격 데스크톱', status: '온라인', check: 'DESKTOP-0TP4KPU · 본인 Google 계정으로 직접 인증', links: [['원격 데스크톱', 'https://remotedesktop.google.com/access']] },
]
/** 침해가 의심될 때 할 일. 방어와 신고 준비만 적는다. */
export const INCIDENT_STEPS = [
  { title: '① 증거 로그 보존', body: '접속·관리 로그와 변경 전 원본, 시각·해시 기록을 남깁니다. 원본은 삭제하거나 덮어쓰기 전에 개인 기기나 브라우저 로컬에 보존합니다.' },
  { title: '② 차단·키 교체', body: '노출된 키·토큰·비밀번호를 바로 교체하고, 모든 세션을 종료하고, 접근을 차단합니다.' },
  { title: '③ 정식 신고용 타임라인 초안', body: 'KISA 인터넷침해대응센터 118, 경찰청 사이버수사대 182 신고에 필요한 발생 시각·증상·조치 내역의 초안을 법무실과 함께 정리합니다.' },
] as const
export const INCIDENT_BANS = [
  '민간은 선제 공격·역공격·해킹 피해 복수를 할 수 없습니다',
  '공격·침해 자료를 공개 채널에 올리지 않습니다',
  '유출이 의심되는 개인정보를 퍼뜨리지 않습니다',
  '공식 기관(118·182)에 정식으로 신고하고 상담만 합니다',
] as const
export const INCIDENT_DRAFT = [
  '[침해 징후 타임라인 초안]',
  '1. 처음 알아챈 시각(KST): ',
  '2. 증상: ',
  '3. 영향을 받은 계정·서비스: ',
  '4. 보존한 증거(로그·원본·해시): ',
  '5. 조치 내역과 시각(차단·키 교체·세션 종료): ',
  '6. 아직 모르는 것: ',
  '신고·상담: KISA 인터넷침해대응센터 118 · 경찰청 사이버수사대 182',
].join('\n')

export const SECURITY_DONE: Order[] = [
  { name: 'earth-watch-ai 보안 PR 4건 머지·CI 통과', note: '#74 GHSA 8건 보안 패치 · #71 torch · #72 tailwind · #69 Actions' },
  { name: 'Cloudflare Pages 6곳 _headers 적용', note: '위반 0건' },
  { name: 'CEO_TOKEN 시크릿 등록', note: '미인증 POST /api/command 401 차단 검증' },
  { name: 'CLOUDFLARE_WORKERS_TOKEN 볼트 격리', note: '90일, 2027-03-25 만료', at: '2027-03-25' },
  { name: 'GET /api/state CEO_TOKEN 인증 적용', note: '무인증·오토큰 401 차단 검증' },
  { name: 'GitHub 웹훅 등록', note: '/api/github · Pull requests' },
]
export const SECURITY_LEFT: Order[] = [
  { name: '31개 저장소 Dependabot 알림 활성화', short: '31개 저장소 Dependabot 알림 꺼짐', note: '현재 전면 꺼짐', ask: 'GitHub Code security에서 Dependabot 알림 켜기(대표 계정 작업)' },
  { name: 'NCP STS 임시 키 확인', short: 'NCP STS 임시 키 확인', note: '긴급 공지로 기존 STS 임시 키 일괄 비활성화', ask: '네이버 클라우드 콘솔에서 쓰는 STS 임시 키가 있는지 확인(대표 계정 작업)' },
]
export const SECURITY_AUDIT = [['공개 저장소', '12곳 점검'], ['시크릿', '저장소·라이브 번들 0건'], ['높음', '0건'], ['보통', '4건'], ['낮음', '5건']] as const

// 정보본부

export const INTEL_NOTES = [
  { title: 'OPCT OS', source: 'CONNECT AI LAB, 2026-12-10 공개', body: '여러 AI·브라우저·PC를 묶는 데스크톱 앱입니다. 단계 쪼개기 철학은 참고하되, 미검증 실행파일에 세션·키를 넘겨야 하고 토큰·전기세 부담이 본인 몫입니다.', verdict: '0원·보안 중시 상황에선 설치 비추천' },
  { title: '1365 봉사', source: `${CARRIED} 결정`, body: '더 이상 하지 않기로 했습니다. 겸직 기준은 참고로만 남깁니다. 무보수라도 6개월 이상 장기·정기 직무는 겸직 확인 대상입니다.', verdict: '제외 확정' },
  { title: '1차 방어 보안 감사', source: `2026-12-25 감사 · ${CARRIED} 조치`, body: `높음 0건, 조치 완료 ${SECURITY_DONE.length}건, 남은 조치 ${SECURITY_LEFT.length}건입니다.`, verdict: '보안실 참고' },
]
export const SUMMARY_REQUEST = '오늘 공개 OSINT 4묶음 핵심을 3줄로 요약해 주세요.'

// 영상·미디어

type Facts = readonly (readonly [term: string, text: string])[]
export interface Asset {
  name: string
  /** 요약 보고에서 ‘·’로 이어 적는 이름 */
  short?: string
  facts: Facts
  /** 완성본이면 결재를 받는 프로젝트의 id */
  projectId?: string
  badge?: string
  /** 완성본이 아닌 카드의 상태 */
  state?: string
}
export const ASSETS: Asset[] = [
  { name: '대성 D v2 《원이 온다, D-ON!》', short: '대성 D v2', projectId: 'daesung-ad', badge: '최종 QA FAIL 0건', facts: [['길이', '31.875초(956f)'], ['해상도', '1920×1080 · 30fps'], ['용량', '22.59MB'], ['음량', '−14.6 LUFS'], ['모의점수', '81.8']] },
  { name: '대성 C v1 《물의 전쟁》', short: 'C v1', projectId: 'daesung-ad', facts: [['길이', '33.000초(990f)'], ['해상도', '1920×1080 · 30fps'], ['용량', '26.85MB'], ['음량', '−14.6 LUFS'], ['모의점수', '81.5']] },
  { name: '대성 A v4 《둥근 집》', short: 'A v4', projectId: 'daesung-ad', facts: [['길이', '34.200초(1026f)'], ['해상도', '1920×1080 · 30fps'], ['용량', '26.69MB'], ['음량', '−15.2 LUFS'], ['모의점수', '77.8']] },
  { name: '대성 B v3 《불을 끄고, 공기를 켜다》', short: 'B v3', projectId: 'daesung-ad', facts: [['길이', '35.000초(1050f)'], ['해상도', '1920×1080 · 30fps'], ['용량', '50.09MB'], ['음량', '−14.5 LUFS'], ['모의점수', '76.8']] },
  { name: 'Google Flow 스펙', state: `일일 무료 ${flow.daily}크레딧`, facts: [['모델', 'Veo 3.1 Lite'], ['길이', '8초'], ['해상도', '720p'], ['크레딧', `현재 ${flow.used}/${flow.daily}`]] },
]
/** 완성본의 상태는 프로젝트 보드의 결재를 따른다. */
export function assetState(asset: Asset, overlay: State['projects']) {
  const project = mergeProjects(overlay).find((p) => p.id === asset.projectId)
  if (!project) return { text: asset.state!, waiting: false }
  const waiting = project.status === 'review'
  return { text: waiting ? '검수·제출 승인 대기' : STATUS_LABEL[project.status], waiting }
}

// 커리어·학습

export interface CareerApp {
  name: string
  version?: string
  projectId: string
  tests: string
  facts: Facts
  live: string
  repo?: string
}
export const CAREER_APPS: CareerApp[] = [
  { name: 'SpeakFlow', version: PROJECTS.find((p) => p.id === 'speakflow')!.version, projectId: 'speakflow', tests: '585/585', facts: [['상태', '실시간 단어 초록 점등 배포 완료']], live: 'https://speakflow-en.pages.dev', repo: 'https://github.com/138707805/speakflow-en' },
  { name: 'Orbit Operations Academy', projectId: 'orbit', tests: '221/221', facts: [['상태', '배포 완료']], live: 'https://satellite-attitude-classroom.vercel.app', repo: 'https://github.com/138707805/satellite-attitude-training' },
]
export const PORTFOLIO = {
  name: 'beomyong-portfolio',
  live: 'https://beomyong-portfolio.pages.dev',
  warning: '공개 페이지에 출신대학·메일이 노출됩니다. 사진·출신대학 금지 공고에는 블라인드 PDF로 제출하세요.',
}
const exam = plan('exam-apply')
export const EXAMS: Order[] = [
  { name: exam.name, note: '2027-01-18 10:00~01-21 18:00', at: exam.at, end: exam.end },
  { name: '오픽 IH 독학', note: 'SpeakFlow' },
]
export const JOBS: Order[] = [
  { name: '아이옵스', note: '용인·대전' },
  { name: '나라스페이스' },
  { name: '한화시스템/ICT AI 인재Pool', note: '~12/31', at: '2026-12-31' },
  { name: '루미르' },
  { name: 'AP Satellite', note: '~1/29', at: '2027-01-29' },
]

// 조직도

/** 조직도 칸에 적는 핵심 수치 한 줄과, 대표의 결재를 기다리는 수 */
export function unitMetrics(state: Pick<State, 'projects' | 'contests' | 'schedule' | 'qa' | 'legal'>, now: number): Record<UnitId, { text: string; waiting: number }> {
  const projects = mergeProjects(state.projects)
  const plans = upcoming(agenda(state, now))
  const passed = qaWaiting(state.qa, state.projects)
  /** 연결된 프로젝트 없이 검수를 통과한 것도 그 본부의 결재 대기로 센다. */
  const loose = (id: UnitId) => passed.filter((i) => i.division === id && !i.linkedProject).length
  const waiting = (id: UnitId) => projects.filter((p) => p.division === id && p.status === 'review').length + loose(id)
  const films = ASSETS.filter((a) => a.projectId)
  return {
    dev: { text: `활성 ${projects.filter((p) => p.division === 'dev' && p.status !== 'done').length}`, waiting: waiting('dev') },
    contest: { text: `공모전 ${plans.filter((p) => p.contestId).length}건`, waiting: waiting('contest') },
    media: { text: `완료 자산 ${films.length}편`, waiting: films.filter((a) => assetState(a, state.projects).waiting).length + loose('media') },
    career: { text: `학습 앱 ${CAREER_APPS.length}·공고 ${JOBS.filter((j) => !isPast(j, now)).length}`, waiting: waiting('career') },
    intel: { text: `OSINT ${OSINT_GROUPS.length}묶음`, waiting: waiting('intel') },
    schedule: { text: plans.length ? `다음 일정 ${plans[0].left.label}` : '남은 일정 없음', waiting: waiting('schedule') },
    cost: { text: `$${api.spent} · −${savedMinutes}분`, waiting: waiting('cost') },
    benefits: { text: `만료 혜택 ${expiring(now).length}·지원금 ${GRANTS.length}`, waiting: waiting('benefits') },
    security: { text: `조치 완료 ${SECURITY_DONE.length}`, waiting: 0 },
    qa: { text: `검수 큐 ${qaItems(state.qa).filter(isOpen).length}건`, waiting: passed.length },
    legal: { text: `점검 ${doneIn(LEGAL_CHECKS, state.legal)}/${LEGAL_CHECKS.length}`, waiting: 0 },
  }
}

// 요약 보고

export const REPORT_LABELS = ['핵심 현황', '리스크·대기', 'CEO 결재 요청'] as const
export const NONE = '없음'
/** 직접 적은 이름이 길거나 많아도 보고 한 줄이 세 줄을 넘지 않게 줄인다. */
function nameOf({ short, name }: { short?: string; name: string }) {
  const label = short ?? name
  return label.length > 24 ? `${label.slice(0, 23)}…` : label
}
const list = (names: string[]) => names.slice(0, 5).join('·') + (names.length > 5 ? ` 외 ${names.length - 5}건` : '')
const join = (...parts: (string | false | undefined)[]) => parts.filter(Boolean).join(' · ') || NONE
/** 챙길 시각을 `2026.12.26 18:00`로 적는다. 시각이 없는 날짜는 날짜만 적는다. */
const stamp = ({ at, end, deadline }: AgendaItem) => (end && deadline === closing(end) ? end : at).replaceAll('-', '.').replace('T', ' ')

/** 본부장·실장이 올리는 세 줄. 저장된 현황과 위의 실측 자료에서만 계산한다. */
export function reportOf(id: LeaderId, state: Pick<State, 'projects' | 'contests' | 'schedule' | 'mode' | 'qa' | 'legal'>, now: number) {
  const projects = mergeProjects(state.projects)
  const count = (status: string) => projects.filter((p) => p.status === status).length
  const waiting = projects.filter((p) => p.status === 'review' && (id === 'secretary' || p.division === id)).map((p) => p.name)
  const held = waiting.length > 0 && `검수·승인 대기 ${waiting.length}건(${list(waiting)})`
  const decision = waiting.length > 0 && `${list(waiting)} 승인·보류 결재`

  const items = agenda(state, now)
  const plans = upcoming(items)
  const next = plans.at(0)
  const clashes = plans.filter((p) => p.clash)
  const planned = (planId: string) => plans.find((p) => p.id === planId)
  const signed = plans.filter((p) => p.note === '승인 필요')

  const mode = modeOf(state.mode)
  const building = projects.filter((p) => p.division === 'dev' && p.status !== 'done')

  const rounds = plans.filter((p) => p.contestId)
  const gated = rounds.filter((p) => mergeContests(state.contests).some((c) => c.id === p.contestId && c.tags.includes('승인 필요')))

  const films = ASSETS.filter((a) => a.projectId)
  const reviewing = films.filter((a) => assetState(a, state.projects).waiting)
  const titles = (assets: Asset[]) => list(assets.map(nameOf))

  const apply = planned('exam-apply')
  const jobs = JOBS.filter((j) => !isPast(j, now))
  const dated = jobs.filter((j) => j.at).sort((a, b) => a.at!.localeCompare(b.at!)).at(0)

  const key = remaining(COST.key.until, now)
  const expired = key.tone === 'past'
  const perks = expiring(now)
  const audit: Record<string, string> = Object.fromEntries(SECURITY_AUDIT)

  const checks = qaItems(state.qa)
  const checking = checks.filter(isOpen)
  const rejected = checks.filter((i) => i.verdict === 'reject')
  const passed = qaWaiting(state.qa, state.projects)
  const unsigned = checking.filter((i) => !i.gates.includes('ceo'))
  const due = checking.flatMap(({ at, name }) => (at && !isPast({ name, at }, now) ? [{ at, name }] : [])).sort((a, b) => a.at.localeCompare(b.at)).at(0)

  const legal = LEGAL_DIRECT.parts.map((part) => ({ part, left: LEGAL_PANELS[part].checks.length - doneIn(LEGAL_PANELS[part].checks, state.legal), all: LEGAL_PANELS[part].checks.length }))
  const unseen = legal.reduce((sum, p) => sum + p.left, 0)

  const lines: Record<LeaderId, [now: string, risk: string, ask: string]> = {
    secretary: [
      join(`가동 중 ${count('active')}`, `검수·승인 대기 ${count('review')}`, `완료 ${count('done')} 프로젝트, D-7 이내 마감 ${countDueSoon(items)}건`, mode !== MODES[0] && `운영 모드 ${mode.short}`),
      join(next && `다음 일정 ${next.left.label} ${nameOf(next)}`, clashes.length > 0 && `야간근무 겹침 ${clashes.length}건`, `${COST.key.name} 키 ${expired ? '만료됨' : key.label}`, rejected.length > 0 && `검수 반려 ${rejected.length}건`),
      join(waiting.length > 0 && `검수·승인 대기 ${waiting.length}건: ${list(waiting)}`, passed.length > 0 && `검수 통과 ${passed.length}건: ${nameOf(passed[0])}${passed.length > 1 ? ` 외 ${passed.length - 1}건` : ''}`), // 이름은 하나만 적어 폰의 첫 화면을 지킨다.
    ],
    dev: [`활성 프로젝트 ${building.length}개${building.length ? `: ${list(building.map((p) => `${p.name}(${p.progress}%)`))}` : ''}`, held || '검수·승인 대기 0건', decision || NONE],
    contest: [
      `진행 공모전 ${rounds.length}건${rounds.length ? `, 가장 가까운 마감 ${nameOf(rounds[0])} ${rounds[0].left.label}(${stamp(rounds[0])})` : ''}`,
      join(waiting.length > 0 && `승인 대기 ${waiting.length}건(${list(waiting)})`, gated.length > 0 && `승인 필요 ${gated.length}건(${list(gated.map(nameOf))})`),
      [waiting.length && `승인 대기 ${waiting.length}건 승인·제출 결재`, gated.length && `승인 필요 ${gated.length}건은 기관·대표 승인 후 제출`].filter(Boolean).join(', ') || NONE,
    ],
    media: [
      `완료 자산 ${films.length}편(${[titles(films), ...films.flatMap((a) => a.badge ?? [])].join(', ')})`,
      join(reviewing.length > 0 && `검수·제출 승인 대기 ${reviewing.length}편`, `Google Flow 크레딧 ${flow.used}/${flow.daily}`),
      reviewing.length ? `${titles(reviewing)} 검수·제출 승인` : NONE,
    ],
    career: [
      `학습 앱 ${CAREER_APPS.length}개: ${list(CAREER_APPS.map((a) => `${[projects.find((p) => p.id === a.projectId)!.name, a.version].filter(Boolean).join(' ')}(${a.tests})`))}`,
      join(held, apply && `${nameOf(apply)} ${apply.left.label}`, jobs.length > 0 && `이직 공고 ${jobs.length}곳${dated ? `(${dated.name} ${dated.note})` : ''}`, `${PORTFOLIO.name} 블라인드 경고`),
      join(decision, `${PORTFOLIO.name} 공개 페이지의 출신대학·메일 처리 결정`),
    ],
    intel: [`공개 OSINT ${OSINT_GROUPS.length}묶음 · 공개 피드 ${OSINT_GROUPS.flatMap((g) => [...g.feeds]).length}개`, 'hq:osint 수집기 없음 — 즉시 요약은 동기화 현황 기준', NONE],
    schedule: [
      join(`남은 일정 ${plans.length}건`, next && `다음 ${next.left.label} ${nameOf(next)}(${stamp(next)})`),
      clashes.length ? `야간근무 겹침 ${clashes.length}건: ${list(clashes.map(nameOf))}` : NONE,
      signed.length ? `승인 필요 ${signed.length}건: ${list(signed.map((p) => `${p.name}(${stamp(p)})`))}` : NONE,
    ],
    cost: [
      `Claude 5h ${claude.session}%·주간 ${claude.week}% · Console $${api.spent}/$${api.limit}(${spentPercent}%) · Actions ${percent(actions.used, actions.limit)}% 소진`,
      `${COST.key.name} 키 ${expired ? '만료됨' : `${key.label} 만료`} · 남은 Console 한도 ${apiLeft}`,
      `${COST.key.name} 키 교체 승인(${expired ? '만료됨' : `${COST.key.until.slice(5).replace('-', '/')} 전`})`,
    ],
    benefits: [
      `만료가 정해진 무료 혜택 ${perks.length}건${perks.length ? `(${list(perks.map((p) => `${nameOf(p)} ${leftOf({ at: p.at! }, now).left.label}`))})` : ''} · 지원금·학비감면 ${GRANTS.length}건`,
      '소속기관 복지포인트 올해 미청구(연말 소멸 여부 미확인) · 할인·쿠폰·멤버십은 실측 전',
      '복지포인트 청구 여부와 카드·통신·멤버십 포인트 만료일 확인',
    ],
    security: [
      `조치 완료 ${SECURITY_DONE.length}건 · 감사 높음 ${audit['높음']}(보통 ${parseInt(audit['보통'])}·낮음 ${parseInt(audit['낮음'])})`,
      SECURITY_LEFT.length ? `남은 조치 ${SECURITY_LEFT.length}건: ${SECURITY_LEFT.map((o) => o.short ?? o.name).join(' · ')}` : NONE,
      join(...SECURITY_LEFT.map((o) => o.ask)),
    ],
    qa: [
      `검수 큐 ${checks.length}건 · 검수 중 ${checking.length} · 통과 ${checks.length - checking.length - rejected.length} · 반려 ${rejected.length}`,
      join(
        unsigned.length > 0 && `CEO 선승인 대기 ${unsigned.length}건`,
        due && `가장 가까운 마감 ${leftOf(due, now).left.label} ${nameOf(due)}`,
        rejected.length > 0 && `반려 ${rejected.length}건(${list(rejected.map(nameOf))})`,
      ),
      passed.length ? `검수 통과 ${passed.length}건 승인 결재: ${list(passed.map(nameOf))}` : NONE,
    ],
    legal: [
      `법무 점검 ${LEGAL_CHECKS.length - unseen}/${LEGAL_CHECKS.length} · ${legal.map((p) => `${p.part.split('·')[0]} ${p.all - p.left}/${p.all}`).join(' · ')}`,
      unseen ? `확인 필요 ${unseen}건 · 초안은 변호사 확인 전 자료` : '점검 항목 모두 확인 · 초안은 변호사 확인 전 자료',
      legal[0].left ? `복무·겸직 ${legal[0].left}건 소속기관 확인` : NONE,
    ],
  }
  return lines[id].map((text, i) => ({ label: REPORT_LABELS[i], text }))
}
