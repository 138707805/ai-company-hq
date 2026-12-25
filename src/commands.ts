import { DIVISIONS, type DivisionId } from './data'
import { divisionRoute, sameRoute, type Route } from './history'
import { kstMinute } from './logic'

export type ScreenCommand = { go: Route } | { theme: 'light' | 'dark' }

/** 업무 지시 한 건. at은 ISO 시각, division이 null이면 미분류다. */
export interface Command {
  id: string
  at: string
  text: string
  division: DivisionId | null
  done: boolean
}

/** 띄어쓰기와 문장부호를 없애 `커리어·학습 본부`와 `커리어학습본부`를 같게 본다. */
const clean = (text: string) => text.normalize('NFC').toLowerCase().replace(/[\s\p{P}\p{S}]/gu, '')

const SCREENS: [RegExp, Route][] = [
  [/개요/, { tab: 'overview' }],
  [/프로젝트/, { tab: 'projects' }],
  [/공모전(전략본부)?/, { tab: 'contests' }],
  [/(d7이내)?마감(임박)?/, { tab: 'contests' }],
  [/영상(제작|미디어제작)?(본부)?/, { tab: 'video' }],
  [/헌법(sop)?|sop/, { tab: 'charter' }],
  [/개발본부/, divisionRoute('dev')],
  [/(커리어)?학습본부|커리어본부/, divisionRoute('career')],
  [/정보센터/, divisionRoute('intel')],
  [/(정보)?보안센터/, divisionRoute('security')], // ‘정보보안센터’는 보안센터의 예전 이름이다.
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
  // ‘가동 중 프로젝트’는 합치고, ‘정보센터 보안센터’처럼 한 화면으로 모이지 않으면 화면 명령으로 보지 않는다.
  return routes.length && routes.every((r) => sameRoute({ ...go, ...r }, go)) ? { go } : null
}

/** 위에서부터 먼저 맞는 본부로 보낸다. 요약이나 개발 낱말은 다른 본부 일에도 자주 섞이므로 뒤에 둔다. */
const KEYWORDS: [DivisionId, RegExp][] = [
  ['intel', /정보센터|뉴스|동향|osint/],
  ['security', /보안|취약점|방어|계정|헤더|(접근|접속) ?로그|해킹|유출|시크릿|피싱|의존성|csp/],
  ['contest', /공모전|제안서|출품|제출|접수|심사|대회|마감|전략|리서치/],
  ['media', /영상|비디오|콘티|키프레임|클립|편집|자막|렌더링|믹싱|내레이션|썸네일|광고|촬영/],
  ['career', /커리어|학습|공부|영어|어학|교육|강의|자격증|포트폴리오|이력서|면접|채용/],
  ['intel', /cve|정책|국제안보|소식|요약/],
  ['dev', /개발|코드|코딩|앱|웹|사이트|게임|버그|오류|기능|테스트|빌드|배포|저장소|리팩터링|자동화/],
]
/** ‘정보 안내’를 ‘보안’으로 읽지 않도록 띄어쓰기는 살려 둔다. */
export const classify = (text: string): DivisionId | null => KEYWORDS.find(([, words]) => words.test(text.normalize('NFC').toLowerCase()))?.[0] ?? null
export const divisionName = (id: DivisionId | null) => DIVISIONS.find((d) => d.id === id)?.name ?? '미분류'

export const addCommand = (log: Command[], text: string, now: number): Command[] => [
  ...log,
  { id: `${now}-${log.length}`, at: new Date(now).toISOString(), text: text.trim(), division: classify(text), done: false },
]
export const toggleCommand = (log: Command[], id: string) => log.map((c) => (c.id === id ? { ...c, done: !c.done } : c))
export const removeCommand = (log: Command[], id: string) => log.filter((c) => c.id !== id)

/** 비서 채팅에 붙여넣을 글. 오래된 지시부터 번호를 매긴다. */
export const copyText = (log: Command[]) =>
  [
    `[CEO HQ 업무 지시 ${log.length}건]`,
    ...log.map((c, i) => `${i + 1}. ${c.done ? '[완료] ' : ''}[${divisionName(c.division)}] ${c.text} (${kstMinute(Date.parse(c.at))} KST)`),
  ].join('\n')
