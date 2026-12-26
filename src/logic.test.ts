import { describe, expect, it } from 'vitest'
import { CONTESTS, PROJECTS, type Contest } from './data'
import {
  brief, checkedToday, clampProgress, contestDone, dday, decided, filterProjects, formatDeadline, isDeadline, kstDate, kstMinute,
  mergeContests, mergeProjects, snapshot, sortContests, stageProgress, toggle, toggleContest,
} from './logic'

const kst = (text: string) => Date.parse(`${text}+09:00`)
const contest = (id: string, deadline: string): Contest => ({ id, name: id, deadline, tags: [], memo: '' })

describe('D-day 계산', () => {
  const now = kst('2027-01-01T12:00:00')

  it.each([
    ['2027-01-02T00:00', 'D-1', 'red'],
    ['2027-01-08T23:59', 'D-7', 'red'],
    ['2027-01-09T00:00', 'D-8', 'yellow'],
    ['2027-01-15T18:00', 'D-14', 'yellow'],
    ['2027-01-16T00:00', 'D-15', 'green'],
  ])('%s 마감은 %s, %s', (deadline, label, tone) => {
    expect(dday(deadline, now)).toMatchObject({ label, tone })
  })

  it('오늘 마감은 시각 전까지 D-DAY, 시각이 지나면 마감 지남이다', () => {
    expect(dday('2027-01-01T18:00', now)).toMatchObject({ label: 'D-DAY', tone: 'today' })
    expect(dday('2027-01-01T11:59', now)).toMatchObject({ label: '오늘 마감됨', tone: 'past' })
    expect(dday('2026-12-30T18:00', now)).toMatchObject({ label: '마감 지남 D+2', tone: 'past' })
  })

  it('KST 자정에 날짜가 바뀐다', () => {
    expect(kstDate(kst('2027-01-06T23:59:59'))).toBe('2027-01-06')
    expect(kstDate(kst('2027-01-07T00:00:00'))).toBe('2027-01-07')
    expect(kstMinute(kst('2027-01-07T00:05:59'))).toBe('2027-01-07 00:05')
    expect(dday('2027-01-07T18:00', kst('2027-01-06T23:59:59')).label).toBe('D-1')
    expect(dday('2027-01-07T18:00', kst('2027-01-07T00:00:00')).label).toBe('D-DAY')
  })

  it('임박순으로 정렬하고 지난 마감은 뒤로 보낸다', () => {
    const items = [contest('past-old', '2026-12-01T09:00'), contest('far', '2027-02-01T09:00'), contest('past-new', '2026-12-31T09:00'), contest('near', '2027-01-02T09:00')]
    expect(sortContests(items, now).map((c) => c.id)).toEqual(['near', 'far', 'past-new', 'past-old'])
  })

  it('없는 날짜와 잘못된 형식은 마감일로 받지 않는다', () => {
    expect(isDeadline('2028-02-29T10:00')).toBe(true)
    for (const bad of ['2027-02-29T10:00', '2027-02-31T10:00', '2027-01-07', '2027-01-07T25:00', '', null, 5]) expect(isDeadline(bad)).toBe(false)
  })

  it('마감일에 한국 요일을 붙인다', () => {
    expect(formatDeadline('2027-01-07T18:00')).toBe('2027.01.07 (목) 18:00')
  })
})

describe('공모전 상태', () => {
  it('사용자 항목은 샘플에 더해지고, 같은 id면 샘플을 덮으며, 삭제한 샘플은 숨긴다', () => {
    const merged = mergeContests({ items: [contest('mine', '2027-01-05T09:00'), contest('genrank', '2027-01-06T09:00')], done: [], removed: ['sangju'] })
    expect(merged).toHaveLength(CONTESTS.length)
    expect(merged.find((c) => c.id === 'genrank')?.deadline).toBe('2027-01-06T09:00')
    expect(merged.some((c) => c.id === 'sangju')).toBe(false)
  })

  it('진행 상태가 ‘제출 완료’면 완료로 표시한 것과 같고, 완료를 풀면 상태도 제출 전으로 돌아간다', () => {
    const none = { items: [], done: [], removed: [] }
    const now = kst('2027-01-01T12:00:00')
    const finished = (state: typeof none) => mergeContests(state).filter((c) => contestDone(c, state.done)).map((c) => c.id)
    const due = (state: typeof none) => snapshot({}, state, '', now).deadlines.map((d) => d.id)
    expect(finished(none)).toEqual(['genrank'])
    expect(due(none)).toEqual(['cell-scientist', 'sangju', 'daesung-ad'])

    const reopened = toggleContest(none, 'genrank')
    expect(finished(reopened as typeof none)).toEqual([])
    expect(due(reopened as typeof none)).toEqual(['cell-scientist', 'genrank', 'sangju', 'daesung-ad'])
    expect(mergeContests(reopened).find((c) => c.id === 'genrank')).toMatchObject({ status: '제출 준비', score: 47.5 })

    const again = toggleContest(reopened, 'genrank')
    expect([again.done, toggleContest(again, 'genrank')]).toEqual([['genrank'], reopened]) // 상태로 끝난 것이 아니면 표시만 뒤집는다.
    // 두 가지가 함께 있어도 한 번에 풀린다.
    expect(finished(toggleContest({ ...none, done: ['genrank'] }, 'genrank') as typeof none)).toEqual([])
  })
})

describe('승인·보류와 현황 스냅샷', () => {
  it('승인은 진행률이 100%면 완료, 아니면 가동 중으로, 보류는 늘 검수·승인 대기로 보낸다', () => {
    expect([decided('approve', 100), decided('approve', 99), decided('hold', 100), decided('hold', 10)]).toEqual(['done', 'active', 'review', 'review'])
  })

  it('진행 중과 완료를 나누고, 남은 마감만 임박순으로 담으며, 메모와 전략은 넣지 않는다', () => {
    const now = kst('2027-01-12T09:00:00')
    const mine = { ...contest('mine', '2027-01-13T09:00'), memo: '비밀 메모' }
    const board = snapshot({ ironfront: { status: 'done', progress: 100 } }, { items: [mine], done: ['sangju'], removed: [] }, 'Claude 62%', now)
    expect(board.done.map((p) => p.id)).toContain('ironfront')
    expect(board.active.map((p) => p.id)).not.toContain('ironfront')
    expect(board.active.length + board.done.length).toBe(PROJECTS.length)
    expect(board.deadlines).toEqual([{ id: 'mine', name: 'mine', deadline: '2027-01-13T09:00' }, { id: 'daesung-ad', name: '대성 AI 광고', deadline: '2027-01-17T23:59' }])
    expect(board.tokens).toBe('Claude 62%')
    expect(JSON.stringify(board)).not.toMatch(/비밀 메모|둥근 집/)
  })

  it('규칙 기반 요약은 세 줄로 결재, 마감, 먼저 할 일을 적고, 지난 마감과 깨진 마감은 뺀다', () => {
    const now = kst('2027-01-12T09:00:00')
    const board = snapshot({}, { items: [], done: [], removed: [] }, 'Claude 62%', now)
    expect(brief(board, now)).toBe(
      ['진행 중 6건(검수·승인 대기 3건), 완료 4건입니다. 토큰 잔여량: Claude 62%', '가장 가까운 마감은 상주시 대표축제 D-3(2027.01.15 (금) 18:00)이고, 7일 안에 2건입니다.', '먼저 할 일: Cell-Scientist, 대성 AI 광고 4편, 상주시 대표축제 HWPX 결재'].join('\n'),
    )
    const active = [{ name: '알파', status: 'active' }]
    const due = (...deadlines: string[]) => brief({ active, done: [], deadlines: deadlines.map((deadline) => ({ name: '베타', deadline })), tokens: '' }, now).split('\n')
    expect(due('2027-01-11T09:00', '2027-02-31T09:00', 'x')).toEqual(['진행 중 1건(검수·승인 대기 0건), 완료 0건입니다.', '다가오는 마감이 없습니다.', '먼저 할 일: 진행 중인 일 이어 가기'])
    expect(due('2027-01-12T18:00')[2]).toBe('먼저 할 일: 베타 마감 준비')
    expect(brief({ active: [], done: [], deadlines: [], tokens: '' }, now)).toContain('아직 동기화한 현황이 없습니다')
  })

  it('1.1에서 고친 샘플에는 새 항목을 샘플 값으로 채우고, 비워서 저장한 값은 지킨다', () => {
    const old = contest('genrank', '2027-01-06T09:00')
    const find = (item: Contest) => mergeContests({ items: [item], done: [], removed: [] }).find((c) => c.id === 'genrank')
    expect(find(old)).toMatchObject({ deadline: '2027-01-06T09:00', host: 'GenRank.com', score: 47.5 })
    expect(find({ ...old, host: '', score: null })).toMatchObject({ host: '', score: null })
  })
})

describe('프로젝트', () => {
  it('상태와 태그로 함께 거른다', () => {
    expect(filterProjects(PROJECTS, null, null)).toHaveLength(PROJECTS.length)
    expect(filterProjects(PROJECTS, 'review', null).map((p) => p.id)).toEqual(['cell-scientist', 'daesung-ad', 'sangju'])
    expect(filterProjects(PROJECTS, 'active', '학습').map((p) => p.id)).toEqual(['speakflow'])
    expect(filterProjects(PROJECTS, 'done', '영상')).toEqual([])
  })

  it('본부까지 함께 거른다', () => {
    expect(filterProjects(PROJECTS, null, null, 'career').map((p) => p.id)).toEqual(['speakflow', 'orbit'])
    expect(filterProjects(PROJECTS, 'active', null, 'dev').map((p) => p.id)).toEqual(['ironfront', 'ceo-hq'])
    expect(filterProjects(PROJECTS, null, '웹앱', 'career').map((p) => p.id)).toEqual(['speakflow'])
    for (const id of ['intel', 'schedule', 'cost'] as const) expect(filterProjects(PROJECTS, null, null, id)).toEqual([])
  })

  it('오버레이는 상태와 진행률만 바꾸고 원본과 링크는 건드리지 않는다', () => {
    const overlay = { ironfront: { progress: 0, status: 'done', url: 'javascript:alert(1)' } } as Parameters<typeof mergeProjects>[0]
    const merged = mergeProjects(overlay)[0]
    expect(merged).toMatchObject({ progress: 0, status: 'done', url: 'https://ironfront-fps.pages.dev' })
    expect(PROJECTS[0]).toMatchObject({ progress: 45, status: 'active' })
  })
})

describe('진행률과 체크리스트', () => {
  it('진행률을 0~100 정수로 맞춘다', () => {
    expect([-5, 33.4, 104].map(clampProgress)).toEqual([0, 33, 100])
  })

  it('7단계를 0%에서 100%로 바꾼다', () => {
    expect([0, 3, 5, 6].map(stageProgress)).toEqual([0, 50, 83, 100])
  })

  it('날짜가 바뀌면 체크가 비워진다', () => {
    const saved = { date: '2027-01-01', done: ['night'] }
    expect(checkedToday(saved, '2027-01-01')).toEqual(['night'])
    expect(checkedToday(saved, '2027-01-02')).toEqual([])
  })

  it('토글은 넣고 빼기를 반복한다', () => {
    expect(toggle(toggle(['a'], 'b'), 'a')).toEqual(['b'])
  })
})
