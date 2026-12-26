import { describe, expect, it } from 'vitest'
import { APPS, APPS_CHECKED, CONTESTS } from './data'
import { snapshot, toggleContest } from './logic'
import {
  ASSETS, CAREER_APPS, COST, COST_CARDS, COST_CHECKS, CYCLE, EXAMS, JOBS, MEASURED, SCHEDULE, SECURITY_DONE, SECURITY_LEFT, agenda, assetState, clashOf, countDueSoon, coversDate, formatAt, leftOf,
  percent, remaining, savedMinutes, shiftCycle, shiftOf, unitMetrics, upcoming,
} from './ops'
import { OSINT_GROUPS } from './osint'
import { DEFAULTS } from './storage'

const kst = (text: string) => Date.parse(`${text}+09:00`)
const now = kst('2026-12-25T09:00:00')
const names = (at: number, state = DEFAULTS) => agenda(state, at).map((i) => i.id)

describe('교대근무', () => {
  const nights = (offset: number) => shiftCycle('2026-12-25', offset).filter((d) => d.shift === 'night').map((d) => d.date)

  it('주간 7일 뒤 야간 1일과 비번 2일을 28일마다 되풀이한다', () => {
    expect(nights(0)).toEqual(['2026-12-29', '2027-01-01', '2027-01-04', '2027-01-07', '2027-01-10', '2027-01-13', '2027-01-16'])
    expect(nights(1).slice(0, 2)).toEqual(['2027-01-26', '2027-01-29'])
    for (const offset of [0, 1, 14]) {
      const cycle = shiftCycle('2026-12-25', offset)
      expect(cycle.map((d) => d.shift)).toEqual(['day', 'day', 'day', 'day', 'day', 'day', 'day', ...Array(7).fill(['off', 'night', 'off']).flat()])
      expect(new Date(cycle[0].date).getUTCDay()).toBe(1)
    }
  })

  it.each([
    ['2026-12-20', 'off'], ['2026-12-21', 'day'], ['2026-12-27', 'day'], ['2026-12-28', 'off'], ['2026-12-29', 'night'], ['2026-12-30', 'off'], ['2027-01-17', 'off'],
    ['2027-01-18', 'day'], ['2027-01-24', 'day'], ['2027-01-25', 'off'], ['2027-01-26', 'night'], ['2028-03-13', 'day'], // 16주기 뒤의 첫날
  ])('%s은 %s', (date, shift) => expect(shiftOf(date)).toBe(shift))

  it('어느 날에서 시작해도 그 날이 든 주기를 준다', () => {
    for (const date of ['2026-12-21', '2027-01-17']) expect(shiftCycle(date)[0].date).toBe('2026-12-21')
    expect(shiftCycle('2026-12-20')[0].date).toBe('2026-11-23')
    expect(shiftCycle('2027-01-17')).toHaveLength(CYCLE)
  })

  it('야간근무일이거나 야간 다음 날 정오까지면 겹침으로 본다', () => {
    expect(clashOf({ at: '2026-12-29T09:00' })).toBe('야간근무 겹침')
    expect(clashOf({ at: '2026-12-30T12:00' })).toBe('전날 야간근무 주의')
    expect(clashOf({ at: '2026-12-30T12:01' })).toBeNull()
    expect(clashOf({ at: '2026-12-30' })).toBeNull() // 시각이 없으면 그날 끝까지로 본다.
    expect(clashOf({ at: '2026-12-31T09:00' })).toBeNull()
    expect(clashOf({ at: '2027-01-02', end: '2027-01-05' })).toBe('야간근무 겹침')
    expect(clashOf({ at: '2027-01-18T10:00', end: '2027-01-21T18:00' })).toBeNull()
  })
})

describe('일정', () => {
  it('D-day는 날짜에서 계산하고, 지난 날과 기간은 따로 적는다', () => {
    const at = (text: string) => remaining(text, kst('2026-12-30T13:00:00')).label
    expect([at('2027-01-04'), at('2026-12-31T00:00'), at('2026-12-30'), at('2026-12-30T12:00'), at('2026-12-26T18:00')]).toEqual(['D-5', 'D-1', 'D-DAY', '오늘 지남', '지남 D+4'])
    const exam = { at: '2027-01-18T10:00', end: '2027-01-21T18:00' }
    const during = (text: string) => leftOf(exam, kst(text)).left.label
    expect([during('2027-01-18T09:59:00'), during('2027-01-18T10:00:00'), during('2027-01-21T18:00:00'), during('2027-01-21T18:01:00'), during('2027-01-23T00:00:00')]).toEqual(['D-DAY', '진행 중 D-3', '진행 중 D-DAY', '오늘 지남', '지남 D+2'])
    expect([formatAt('2027-01-16'), formatAt('2026-12-26T18:00')]).toEqual(['2027.01.16 (토)', '2026.12.26 (토) 18:00'])
    expect(['2027-01-17', '2027-01-18', '2027-01-21', '2027-01-22'].map((d) => coversDate(exam, d))).toEqual([false, true, true, false])
  })

  it('가까운 순으로 늘어놓고, 지난 일정은 뒤로 보낸다', () => {
    expect(names(now)).toEqual(SCHEDULE.map((s) => s.id))
    expect(names(kst('2026-12-27T00:00:00')).at(-1)).toBe('team-meeting')
    expect(names(kst('2027-01-05T00:00:00'))[0]).toBe('grad-register') // 진행 중인 기간은 끝을 기준으로 센다.
  })

  it('기준일에 겹치는 일정은 네 건이다', () => {
    expect(agenda(DEFAULTS, now).filter((i) => i.clash).map((i) => i.id)).toEqual(['grad-documents', 'grad-register', 'cell-scientist', 'anyang-home'])
  })

  it('공모전 마감은 공모전 쪽 값을 따른다', () => {
    for (const s of SCHEDULE.filter((i) => i.contestId)) expect(CONTESTS.find((c) => c.id === s.contestId)?.deadline).toBe(s.at)
    const [genrank] = CONTESTS.filter((c) => c.id === 'genrank')
    const contests = { items: [{ ...genrank, deadline: '2026-12-29T10:00' }, { ...genrank, id: 'mine', name: '새 공모전', deadline: '2026-12-28T10:00' }], done: ['cell-scientist'], removed: ['sangju'] }
    const items = agenda({ contests }, now)
    expect(items.map((i) => i.id).slice(0, 3)).toEqual(['team-meeting', 'mine', 'genrank'])
    expect(items.find((i) => i.id === 'mine')).toMatchObject({ name: '새 공모전 마감', left: { label: 'D-3' } })
    expect(items.find((i) => i.id === 'genrank')?.clash).toBe('야간근무 겹침')
    expect(items.find((i) => i.id === 'cell-scientist')?.done).toBe(true)
    expect(items.map((i) => i.id)).not.toContain('sangju')
  })

  it('D-7 이내 집계는 공모전과 일정을 합치되 같은 마감은 한 번만 세고, 완료와 지난 것을 뺀다', () => {
    const due = (at: number, change = {}) => countDueSoon(agenda({ ...DEFAULTS, ...change }, at))
    expect(due(now)).toBe(2)
    expect(due(now, { schedule: ['team-meeting'] })).toBe(1)
    expect(due(kst('2027-01-04T09:00:00'))).toBe(2) // 등록 기간과 Cell-Scientist. D-7인 GenRank는 제출을 마쳐 세지 않는다.
    expect(due(kst('2027-01-04T09:00:00'), { contests: { ...DEFAULTS.contests, done: ['cell-scientist'] } })).toBe(1)
    expect(due(kst('2027-01-04T09:00:00'), { contests: toggleContest(DEFAULTS.contests, 'genrank') })).toBe(3)
    expect(due(kst('2026-12-31T00:00:00'))).toBe(2) // 지난 두 건은 빠지고 등록 기간과 Cell-Scientist가 남는다.
    expect(upcoming(agenda(DEFAULTS, kst('2028-01-01T00:00:00')))).toEqual([])
  })

  it('KV에 올리는 현황 스냅샷에는 개인 일정을 담지 않는다', () => {
    const board = JSON.stringify(snapshot(DEFAULTS.projects, DEFAULTS.contests, '', now))
    for (const { name, contestId } of SCHEDULE) if (!contestId) expect(board).not.toContain(name)
  })
})

describe('실측 데이터', () => {
  it('2026-12-26에 맞춘 값이다', () => {
    expect([MEASURED, APPS_CHECKED]).toEqual(['2026-12-26', '2026-12-26'])
    expect(COST.claude).toMatchObject({ session: 32, week: 26, weekReset: '2026-12-31T02:00' })
    expect(SECURITY_DONE.slice(-2).map((o) => [o.name, o.note])).toEqual([['GET /api/state CEO_TOKEN 인증 적용', '무인증·오토큰 401 차단 검증'], ['GitHub 웹훅 등록', '/api/github · Pull requests']])
    expect(SECURITY_LEFT.map((o) => o.name)).toEqual(['31개 저장소 Dependabot 알림 활성화', 'NCP STS 임시 키 확인'])
    expect(ASSETS.filter((a) => a.projectId).map((a) => a.name)).toEqual(['대성 D v2 《원이 온다, D-ON!》', '대성 C v1 《물의 전쟁》', '대성 A v4 《둥근 집》', '대성 B v3 《불을 끄고, 공기를 켜다》'])
    expect(SCHEDULE.find((s) => s.id === 'grad-documents')?.note).toBe('종이 원본 보유 · 12/28(월) 오전 익일특급 권장')
    expect(JSON.stringify([SCHEDULE, ASSETS])).not.toContain('KRISS')
  })

  const text = JSON.stringify([COST_CARDS, COST_CHECKS])

  it('비용 값은 보고서와 같고, 합계와 비율은 거기서 계산한다', () => {
    expect(COST).toMatchObject({ console: { spent: 171.78, limit: 180, credit: 19.84 }, actions: { limit: 2000, used: 2038 }, key: { until: '2026-12-30' } })
    expect(savedMinutes).toBe(725)
    expect([percent(6520, 100_000), percent(152, 1000), percent(2038, 2000)]).toEqual([6.5, 15.2, 100])
    for (const part of ['$171.78 / $180 (95%)', '$8.22', '$19.84', '무료 2,000분 100% 소진 (추정 2,038분)', '−402분', '−323분', '월 −725분', '6.52k / 100k (6.5%)', '152 / 1,000 (15.2%)', '720틱→144틱', '현재 0/50', '0원 사수']) expect(text).toContain(part)
    expect(COST_CHECKS).toHaveLength(6)
    expect(remaining(COST.key.until, now).label).toBe('D-5')
  })

  it('공개 피드는 네 묶음이고 링크는 모두 https다', () => {
    expect(OSINT_GROUPS.map((g) => g.id)).toEqual(['cyber', 'ai', 'space', 'world'])
    for (const [name, url] of OSINT_GROUPS.flatMap((g) => [...g.feeds])) expect(new URL(url).protocol, name).toBe('https:')
  })

  it('완성본의 상태는 프로젝트 결재를 따른다', () => {
    const states = (overlay = {}) => ASSETS.map((a) => assetState(a, overlay).text)
    expect(states()).toEqual([...Array(4).fill('검수·제출 승인 대기'), '일일 무료 50크레딧'])
    expect(states({ 'daesung-ad': { status: 'done' } }).slice(0, 4)).toEqual(Array(4).fill('완료'))
  })

  it('보안센터와 커리어 자료의 수가 요청과 같고, 알림이 꺼진 Dependabot을 확인으로 적지 않는다', () => {
    expect([SECURITY_DONE, SECURITY_LEFT, CAREER_APPS, EXAMS, JOBS].map((l) => l.length)).toEqual([6, 2, 2, 2, 5])
    for (const app of APPS) expect(app.dependabot[0], app.name).toBe('todo')
  })
})

describe('조직도 지표', () => {
  const lines = (at: number, change = {}) => Object.fromEntries(Object.entries(unitMetrics({ ...DEFAULTS, ...change }, at)).map(([id, m]) => [id, m.waiting ? `${m.text} | 승인 ${m.waiting}` : m.text]))

  it('기준일의 열한 칸을 자료에서 한 줄로 계산한다', () => {
    expect(lines(now)).toEqual({
      dev: '활성 2',
      contest: '공모전 3건 | 승인 2',
      media: '완료 자산 4편 | 승인 4',
      career: '학습 앱 2·공고 5',
      intel: 'OSINT 4묶음',
      schedule: '다음 일정 D-1',
      cost: '$171.78 · −725분',
      benefits: '만료 혜택 3·지원금 5',
      security: '조치 완료 6',
      qa: '검수 큐 6건',
      legal: '점검 0/19',
    })
  })

  it('결재와 시간이 바뀌면 따라간다', () => {
    expect(lines(kst('2028-02-01T00:00:00'))).toMatchObject({ contest: '공모전 0건 | 승인 2', schedule: '남은 일정 없음', career: '학습 앱 2·공고 3' })
    expect(lines(now, { projects: { ironfront: { status: 'done' } } }).dev).toBe('활성 1')
    expect(lines(now, { projects: { ironfront: { status: 'review' }, 'daesung-ad': { status: 'done' } } })).toMatchObject({ dev: '활성 2 | 승인 1', media: '완료 자산 4편' })
    expect(lines(now, { legal: ['duty-contest', 'gone'] }).legal).toBe('점검 1/19') // 없어진 항목은 세지 않는다.
  })
})
