import { aiName, type TaskAi } from './agents'
import { RESERVATION_TEAM, UNITS, type UnitId } from './data'
import { DISPATCH } from './dispatch'
import { divisionRoute, sameRoute, type Route } from './history'
import { kstMinute } from './logic'

export type ScreenCommand = { go: Route } | { theme: 'light' | 'dark' }

/** 업무 지시 한 건. at은 ISO 시각, division이 null이면 미분류다. */
export interface Command {
  id: string
  at: string
  text: string
  /** 맡길 AI. 없으면 그때의 총괄 비서실이 맡는다. */
  ai?: TaskAi[]
  division: UnitId | null
  done: boolean
  /** 배정한 도구. 1.1에서 남긴 지시에는 없다. */
  tool?: string
  projectId?: string
  /** v2.26.1 긴급 명령. 서버가 즉시 1차 분류하고 대기열 맨 앞에 둔다. */
  priority?: 'urgent'
  /** 서버의 명령 기록(KV)이 준 id. KV에 남긴 지시에만 있다. */
  remoteId?: string
}

/** 프로젝트, 앱, 부 화면의 [지시]로 연 명령창의 대상 */
export interface Target {
  name: string
  division: UnitId
  projectId?: string
  /** 미리 채울 글. 없으면 `[이름] `을 채운다. */
  text?: string
}

/** 띄어쓰기와 문장부호를 없애 `커리어·학습 부`와 `커리어학습부`를 같게 본다. */
// 2.22.0에서 실→부로 이름을 바꿨다. 예전 이름(~본부)으로 적어도 같은 부로 잇는다.
const LEGACY = '본부'
const clean = (text: string) => text.normalize('NFC').toLowerCase().replaceAll(LEGACY, '부').replace(/[\s\p{P}\p{S}]/gu, '')

/** ‘센터’와 ‘팀’으로 부르던 2.11까지의 이름도 같은 화면으로 잇는다. */
const SCREENS: [RegExp, Route][] = [
  [/상황판/, { tab: 'overview' }],
  [/개요/, { tab: 'overview' }],
  [/(비서실)?채팅/, { tab: 'chat' }],
  [/조직도(크게)?/, { tab: 'org' }],
  [/(전부서)?업무분배(표|매트릭스)?/, { tab: 'org' }],
  [/프로젝트/, { tab: 'projects' }],
  [/공모전(전략부)?/, { tab: 'contests' }],
  [/(d7이내)?마감(임박)?/, { tab: 'contests' }],
  [/(영상)?미디어(제작)?(부)?|영상(제작)?(부)?/, divisionRoute('media')],
  [/헌법(sop)?|sop/, { tab: 'charter' }],
  [/개발부/, divisionRoute('dev')],
  [/커리어(학습)?(부)?|학습부/, divisionRoute('career')],
  [/정보(부|센터)/, divisionRoute('intel')],
  [/(정보)?보안(실|센터)?/, divisionRoute('security')], // 더 예전 이름인 ‘정보보안센터’도 받는다.
  [/검수[실팀](직속)?/, divisionRoute('qa')],
  [/법무[실팀]?(직속)?/, divisionRoute('legal')],
  [/일정(관리)?(부)?/, divisionRoute('schedule')],
  [/(토큰api)?비용(관리)?(부)?/, divisionRoute('cost')],
  [/실익(관리)?(부)?/, divisionRoute('benefits')],
  [/조직진단|진단/, { tab: 'diagnosis' }],
  [/가동중/, { tab: 'projects', status: 'active' }],
  [/(검수)?승인대기(중)?/, { tab: 'projects', status: 'review' }],
  [/완료/, { tab: 'projects', status: 'done' }],
]
const THEMES: [RegExp, 'light' | 'dark'][] = [
  [/다크(모드|테마)?/, 'dark'],
  [/라이트(모드|테마)?/, 'light'],
]

const EXTRA = '화면|좀|지금|바로|다시|으로|로|을|를|은|는|이|의|요|줘|줄래|줄수있어|주세요|주십시오|주시겠어|주실래'
const SCREEN_WORDS = new RegExp(`^( |${EXTRA}|탭|페이지|보드|목록|메뉴|창|만|인|된|한|것|건|(열어|보여|띄워)봐?|열기|보기|볼래|보자|보고싶어|가|가자|이동해?|이동하기|넘어가|돌아가|으?로(바꿔|전환해?|변경해?))*$`)
const THEME_WORDS = new RegExp(`^( |${EXTRA}|테마|바꿔|바꾸기|전환해?|전환하기|변경해?|변경하기|설정해?|적용해?|켜|켜기|해)*$`)

/** 이름을 뺀 나머지가 모두 words면 찾은 값들을, 다른 말이 섞였으면 빈 배열을 돌려준다. */
function pick<T>(text: string, names: [RegExp, T][], words: RegExp): T[] {
  const found = names.filter(([name]) => name.test(text))
  return words.test(found.reduce((rest, [name]) => rest.replace(name, ' '), text)) ? found.map(([, value]) => value) : []
}

/** 화면 이름과 ‘열어 줘’ 같은 말로만 된 문장이면 화면 명령, 그 밖에는 null(업무 지시)이다. */
export function screenCommand(input: string): ScreenCommand | null {
  const text = clean(input)
  const themes = pick(text, THEMES, THEME_WORDS)
  if (themes.length === 1) return { theme: themes[0] }
  const routes = pick(text, SCREENS, SCREEN_WORDS)
  const go: Route = Object.assign({}, ...routes)
  // ‘가동 중 프로젝트’는 합치고, ‘정보부 보안실’처럼 한 화면으로 모이지 않으면 화면 명령으로 보지 않는다.
  return routes.length && routes.every((r) => sameRoute({ ...go, ...r }, go)) ? { go } : null
}

/** 위에서부터 먼저 맞는 곳으로 보낸다. 요약이나 개발 낱말은 다른 부 일에도 자주 섞이므로 뒤에 둔다. */
const KEYWORDS: [UnitId, RegExp][] = [
  // ‘0원 방어’의 방어나 ‘마감 알림’의 마감이 다른 곳으로 새지 않도록 뜻이 분명한 말만 맨 앞에서 본다.
  ['cost', /비용 ?관리|0원 ?(방어|사수|유지)|(토큰|api) ?(한도|비용|요금|사용량|잔여)/],
  ['schedule', /일정 ?관리|교대 ?근무|근무 ?충돌|마감 ?알림/],
  ['qa', /검수[실팀]|독립 ?검수|테스트 ?게이트/],
  ['intel', /정보(부|센터)|뉴스|동향|osint|지구관측|사이버 ?(방어|위협)/],
  ['security', /보안|취약점|방어|계정|헤더|(접근|접속) ?로그|해킹|유출|시크릿|피싱|의존성|csp|포렌식|암호학/],
  // ‘광고소재’와 ‘광고발행’을 고소·고발로 읽지 않는다.
  ['legal', /법무|저작권|초상권|겸직|공직|개인정보|라이선스|내용증명|약관|(?<![가-힣])고[소발]|형사 ?고[소발]/],
  ['contest', /공모전|제안서|출품|제출|접수|심사|대회|마감|전략|리서치/],
  ['media', /영상|비디오|콘티|키프레임|클립|편집|자막|렌더링|믹싱|내레이션|썸네일|광고|촬영|숏폼/],
  ['career', /커리어|학습|공부|영어|어학|교육|강의|자격증|포트폴리오|이력서|면접|채용/],
  ['intel', /cve|정책|국제안보|소식|요약/],
  // ‘저작권 침해’는 위의 법무가 먼저 맡고, ‘웹훅’은 아래 개발의 ‘웹’보다 앞서야 한다.
  ['security', /원격|웹훅|침해/],
  ['dev', /개발|코드|코딩|앱|웹|사이트|게임|버그|오류|기능|테스트|빌드|배포|저장소|리팩터링|자동화|유지보수|장애|패치|에러|\brender\b|\bpr\b/],
  // 2.0부터 더한 넓은 낱말. 맨 뒤에 두어 1.1에서 나뉘던 문장의 담당을 바꾸지 않는다.
  ['intel', /우주|재난|기상|지진|태풍|호우|폭설|산불|미세먼지|지형|분쟁|징후|드론/],
  // 일정관리부 산하 대외협력·예약팀이 맡는 예약·장소 탐색·문의·주문/배송. 뜻이 분명한 낱말만 둔다.
  ['schedule', /일정|캘린더|스케줄|알림|예약|문의|식당|소주|맛집|병원|배송|주문/],
  ['cost', /토큰|한도|비용|요금|0원/],
  ['qa', /검수|반려|게이트|품질|금지어|워터마크/],
  ['benefits', /할인|쿠폰|적립|포인트|멤버십|혜택|지원금|학비|감면|상금|만료|초기화권|복지포인트/],
]
/** ‘정보 안내’를 ‘보안’으로 읽지 않도록 띄어쓰기는 살려 둔다. */
export function classify(input: string): UnitId | null {
  const text = input.normalize('NFC').toLowerCase().replaceAll('장애인', '').replaceAll(LEGACY, '부') // ‘장애인 지원금’을 서비스 장애로 읽지 않는다.
  const found = KEYWORDS.find(([, words]) => words.test(text))?.[0]
  // 위의 낱말에 걸리지 않으면 업무 분배표에 적힌 낱말을 그대로 따른다.
  return found ?? DISPATCH.find((d) => d.keywords.some((k) => text.includes(k.toLowerCase())))?.unit ?? null
}
const unit = (id: UnitId | null) => UNITS.find((u) => u.id === id)
export const divisionName = (id: UnitId | null) => unit(id)?.name ?? '미분류'
/** 일정관리부 가운데 예약·장소·문의 일은 산하 대외협력·예약팀이 맡는다. */
const RESERVATION = new RegExp(RESERVATION_TEAM.keywords.join('|'))
export const teamOf = (id: UnitId | null | undefined, text: string): string | undefined => (id === 'schedule' && RESERVATION.test(text) ? RESERVATION_TEAM.name : undefined)
/** 담당 표기. 일정관리부의 예약·장소·문의 일은 산하 팀까지 붙인다. */
export const assigneeName = (id: UnitId | null | undefined, text: string): string => [divisionName(id ?? null), teamOf(id, text)].filter(Boolean).join(' · ')
/** 상세 창에서는 담당이 비어 있을 때 ‘미분류’ 대신 ‘자동 분류 대기’로 적는다. */
export const assignLabel = (id: UnitId | null | undefined, text = ''): string => (id ? assigneeName(id, text) : '자동 분류 대기')

/** 담당과 도구를 배정표에서 찾는다. 도구는 담당을 정하지 못하면 없다. */
export function assign(text: string): { division: UnitId | null; tool?: string } {
  const division = classify(text)
  return { division, tool: toolOf(division) }
}
export const toolOf = (id: UnitId | null): string | undefined => unit(id)?.tool
/** 화면과 복사에 쓰는 ‘담당 · 도구 · 맡길 AI’. 도구가 없는 예전 지시는 배정표를 따른다. */
export const assignee = ({ division, tool = toolOf(division), ai = [] }: Pick<Command, 'division' | 'tool' | 'ai'>) => [divisionName(division), tool, ...ai.map(aiName)].filter(Boolean).join(' · ')

export const addCommand = (log: Command[], text: string, now: number, target?: Target, ai: TaskAi[] = [], priority?: 'urgent'): Command[] => [
  ...log,
  {
    id: `${now}-${log.length}`,
    at: new Date(now).toISOString(),
    text: text.trim(),
    done: false,
    ...(ai.length && { ai }),
    ...(priority === 'urgent' && { priority: 'urgent' as const }),
    ...(target ? { division: target.division, tool: toolOf(target.division), projectId: target.projectId } : assign(text)),
  },
]
export const toggleCommand = (log: Command[], id: string) => log.map((c) => (c.id === id ? { ...c, done: !c.done } : c))
export const linkCommand = (log: Command[], id: string, remoteId: string) => log.map((c) => (c.id === id ? { ...c, remoteId } : c))
export const removeCommand = (log: Command[], id: string) => log.filter((c) => c.id !== id)

/** 오래된 지시부터 번호를 매긴 목록 */
export const commandLines = (log: Command[]) => log.map((c, i) => `${i + 1}. ${c.done ? '[완료] ' : ''}[${assignee(c)}] ${c.text} (${kstMinute(Date.parse(c.at))} KST)`)
/** 비서 채팅에 붙여넣을 글 */
export const copyText = (log: Command[]) => [`[범용 비서실 업무 지시 ${log.length}건]`, ...commandLines(log)].join('\n')
