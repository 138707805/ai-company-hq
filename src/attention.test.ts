// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { ATTENTION_MAX, attentionOf, dueOf } from './attention'
import type { RelayMessage } from './relayBridge'

const NOW = Date.parse('2026-12-31T01:00:00+09:00')
const ago = (hours: number) => new Date(NOW - hours * 3_600_000).toISOString()
const cmd = (id: string, status: string, text: string, hours: number, more: object = {}) => ({ id, action: 'instruct', status, text, at: ago(hours), updatedAt: ago(hours), ...more })
const repo = (name: string, hours: number) => ({ name, url: `https://github.com/x/${name}`, description: '', language: null, archived: false, fork: false, pushedAt: ago(hours), openIssues: 0, openPrs: 0, stars: 0, state: '활성' as const })
const note = (more: Partial<RelayMessage>): RelayMessage => ({ id: 'n1', from: 'pickle', to: 'claude', topic: '확인 부탁', body: '본문', needsReply: true, status: 'read', createdAt: ago(5), ...more })

describe('마감 찾기', () => {
  it.each([
    ['최종 제출은 직접(마감 2026-12-31 23:59, 제출 후 수정 불가)', '2026-12-31T23:59:00+09:00'],
    ['사전제안서(1/7 18시 마감)', '2027-01-07T18:00:00+09:00'],
    ['공모전(접수 ~2027-01-05 23:59, D-7)', '2027-01-05T23:59:00+09:00'],
    ['승인 대기 (마감 2027-01-15)', '2027-01-15T23:59:00+09:00'],
  ])('%s', (text, iso) => expect(dueOf(text, Date.parse('2026-12-29T12:00:00+09:00'))).toBe(Date.parse(iso)))
  it.each(['PR #20 → main 64a90ba(12:36 KST) 테스트 1,792/1,792', '상태: 완료(2026-12-30 05:48 KST)', '마감 13/45', '마감 알림 추가'])('마감이 아닌 글: %s', (text) => expect(dueOf(text, NOW)).toBeNull())
})

describe('놓치기 쉬운 일', () => {
  it('마감, 기록 없는 작업, 멈춘 일, 제출이 남은 완료, 답 없는 쪽지를 이 순서로 알린다', () => {
    const list = attentionOf({
      now: NOW,
      commands: [
        cmd('run', 'running', '게임 새 판', 4),
        cmd('pool', 'blocked', '인재풀 지원 (마감 2026-12-31 23:59)', 30),
        cmd('film', 'done', '영상 초안 완성. 제출 승인 대기(미제출)', 40),
        cmd('late', 'blocked', '안내문 (마감 2026-12-30 18:00)', 40),
      ],
      relay: [note({}), note({ id: 'n2', needsReply: false }), note({ id: 'n3', status: 'done' }), note({ id: 'n4', createdAt: ago(1) })],
      repos: { fetchedAt: NOW - 60_000, repos: [repo('ufc-champ-training', 5)] },
    })
    expect(list).toEqual([
      '마감 지남: ‘안내문 (마감 2026-12-30 18:00)’ 2026-12-30 18:00 KST. 제출했는지 확인 (late)',
      '마감 임박: ‘인재풀 지원 (마감 2026-12-31 23:59)’ 2026-12-31 23:59 KST까지 (22시간 남음, pool)',
      '기록 없는 작업: ufc-champ-training 저장소가 2026-12-30 20:00 KST에 바뀌었는데 지시 기록이 없음',
      '멈춘 일: ‘게임 새 판’ 4시간째 그대로 (run)',
      '완료로 적혔지만 제출이 남은 일: ‘영상 초안 완성. 제출 승인 대기(미제출)’ (film)',
      '답 없는 쪽지: pickle → claude ‘확인 부탁’ 5시간째 (n1)',
    ])
  })

  it('잘 돌아가는 일은 알리지 않는다: 최근 고친 기록, 이름으로 맞는 저장소, 끝난 일, 하루 지난 push', () => {
    const repos = { fetchedAt: NOW, repos: [repo('ironfront-fps', 1), repo('ai-company-hq', 30)] }
    expect(attentionOf({ now: NOW, commands: [cmd('a', 'running', '일', 2), cmd('b', 'done', 'IRONFRONT v0.18.0 배포', 1), cmd('c', 'blocked', '승인 기다림', 200)], repos })).toEqual([])
    // 이틀 전 완료 기록은 지금 바뀐 저장소의 기록이 아니다.
    expect(attentionOf({ now: NOW, commands: [cmd('b', 'done', 'IRONFRONT v0.17.0 배포', 48)], repos })).toHaveLength(1)
  })

  it('저장소를 못 본 지 오래면 모른다고 적고, 줄 수를 넘기지 않으며, 깨진 값에도 멈추지 않는다', () => {
    expect(attentionOf({ now: NOW, commands: null, repos: { fetchedAt: NOW - 8 * 3_600_000, repos: [] } })).toEqual(['GitHub를 본 지 8시간 지나, 그 뒤에 바뀐 저장소는 모름'])
    expect(attentionOf({ now: NOW, commands: Array.from({ length: 30 }, (_, i) => cmd(`q${i}`, 'queued', '일', 5)) })).toHaveLength(ATTENTION_MAX)
    expect(attentionOf({ now: NOW, commands: [null, 3, { action: 'instruct' }, { action: 'instruct', id: 'x', text: 'x', at: '?' }] })).toHaveLength(1)
  })
})
