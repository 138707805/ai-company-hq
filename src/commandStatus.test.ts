import { describe, expect, it } from 'vitest'
import { linkCommand, type Command } from './commands'
import { matchCommands, remoteCommands, statusOf } from './commandStatus'
import { isValid } from './storage'

const T = Date.parse('2026-12-25T06:00:00.000Z')
const iso = (seconds: number) => new Date(T + seconds * 1000).toISOString()
const local = (id: string, text: string, seconds = 0, remoteId?: string): Command => ({ id, at: iso(seconds), text, division: null, done: false, ...(remoteId && { remoteId }) })
const sent = (id: string, text: string, seconds = 0, more: object = {}) => ({ id, at: iso(seconds), action: 'instruct', status: 'queued', text, ...more })
/** 지시 id → 이어진 서버 id, 그리고 남은 서버 id */
const pairs = (log: Command[], list: unknown) => {
  const { matched, rest } = matchCommands(log, remoteCommands(list))
  return [Object.fromEntries([...matched].map(([id, r]) => [id, r.id])), rest.map((r) => r.id)]
}

it('상태를 한국어 이름과 기존 배지 톤으로 바꾸고, 모르는 값은 원래 값을 붙인 대기로 본다', () => {
  expect(['queued', 'running', 'done', 'blocked'].map((s) => Object.values(statusOf(s)))).toEqual([['대기', 'wait'], ['진행 중', 'review'], ['완료', 'on'], ['보류', 'warn']])
  expect(['cancelled', 'constructor', ''].map((s) => [statusOf(s).label, statusOf(s).tone])).toEqual([['대기(cancelled)', 'wait'], ['대기(constructor)', 'wait'], ['대기', 'wait']])
})

describe('서버 응답 읽기', () => {
  it('지시만 id로 모으고 글을 다듬는다', () => {
    const map = remoteCommands([sent('a', ' 줄\n바꿈 ', 0, { note: '가'.repeat(300), status: 'running' }), { ...sent('b', '승인'), action: 'approve' }])
    expect([...map.keys()]).toEqual(['a'])
    expect(map.get('a')).toEqual({ id: 'a', at: iso(0), text: '줄 바꿈', status: 'running', note: '가'.repeat(200) })
  })

  it.each([
    ['배열이 아닌 값', { a: 1 }],
    ['없는 값', undefined],
    ['객체가 아닌 항목', [null, 1, 'x', []]],
    ['id가 없는 항목', [{ ...sent('', '일') }, { ...sent('a', '일'), id: 1 }]],
    ['너무 긴 id', [sent('a'.repeat(81), '일')]],
    ['깨진 시각', [{ ...sent('a', '일'), at: '언젠가' }, { ...sent('b', '일'), at: 1 }]],
    ['빈 글', [sent('a', ' \n '), { ...sent('b', ''), text: 1 }]],
  ])('%s은 버린다', (_, list) => expect(remoteCommands(list).size).toBe(0))
})

describe('지시와 서버 항목 잇기', () => {
  it('remoteId를 먼저 보고, 글과 시각이 달라도 잇는다', () => {
    expect(pairs([local('1', '일', 0, 'b'), local('2', '일')], [sent('a', '일', 3), sent('b', '고친 글', 9999)])).toEqual([{ 1: 'b', 2: 'a' }, []])
  })

  it('remoteId가 없으면 같은 글에 60초 이내인 것만 잇고, 하나를 두 번 쓰지 않는다', () => {
    expect(pairs([local('1', '일')], [sent('a', '일', 60)])).toEqual([{ 1: 'a' }, []])
    expect(pairs([local('1', '일')], [sent('a', '일', 61)])).toEqual([{}, ['a']])
    expect(pairs([local('1', '일')], [sent('a', '다른 일')])).toEqual([{}, ['a']])
    expect(pairs([local('1', '일', 0), local('2', '일', 30), local('3', '일', 31)], [sent('b', '일', 30), sent('a', '일', 1)])).toEqual([{ 1: 'a', 2: 'b' }, []])
  })

  it('remoteId가 응답에 없으면 비슷한 다른 항목과 잇지 않는다', () => {
    expect(pairs([local('1', '일', 0, 'gone')], [sent('a', '일')])).toEqual([{}, ['a']])
  })
})

it('remoteId는 그 지시에만 붙고, 없는 예전 지시와 80자 이하인 글만 저장 형식에 맞는다', () => {
  const log = linkCommand([local('1', '하나'), local('2', '둘')], '2', 'x'.repeat(80))
  expect(log).toEqual([local('1', '하나'), local('2', '둘', 0, 'x'.repeat(80))])
  expect(isValid('commands', log)).toBe(true)
  for (const remoteId of ['x'.repeat(81), 1, null]) expect(isValid('commands', [{ ...log[0], remoteId }])).toBe(false)
})
