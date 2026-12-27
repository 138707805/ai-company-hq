import { describe, expect, it } from 'vitest'
import { UNITS } from './data'
import { TEAMWORK, memoOf, senderOf, teamwork, withSenderPrefix } from './sender'

describe('보고의 발신자', () => {
  it.each([
    ['[정보본부] 오늘 날씨 맑음', '정보본부', '오늘 날씨 맑음'],
    ['[개발본부·유지보수팀] 고쳤습니다', '개발본부·유지보수팀', '고쳤습니다'],
    ['  [보안실]점검 완료', '보안실', '점검 완료'],
    ['[실익관리본부] [중요] 쿠폰', '실익관리본부', '[중요] 쿠폰'],
  ])('메모 ‘%s’의 앞 이름이 발신자이고, 메모에서는 뗀다', (note, sender, memo) => {
    expect([senderOf({ note, division: 'dev' }), memoOf(note)]).toEqual([sender, memo])
  })

  it('앞 이름이 없으면 맡은 부서, 그것도 없으면 총괄 비서실이다', () => {
    for (const unit of UNITS) expect(senderOf({ note: '끝', division: unit.id })).toBe(unit.name)
    expect(senderOf({ division: 'intel' })).toBe('정보본부')
    for (const division of [undefined, null, '', 'nope']) expect(senderOf({ note: '메모 [정보본부]', division })).toBe('총괄 비서실')
    expect(senderOf({})).toBe('총괄 비서실')
    expect([memoOf('메모 [정보본부]'), memoOf('[] 빈 이름'), memoOf('')]).toEqual(['메모 [정보본부]', '[] 빈 이름', ''])
  })

  it('여러 부서가 협업했을 때만 총괄 비서실의 협업이다', () => {
    const both = '총괄 비서실 · 협업: 정보본부 × 개발본부'
    for (const note of ['[정보본부 × 개발본부] 주간', '[정보본부, 개발본부] 주간', '[정보본부×개발본부 협업] 주간', `[${both}] 주간`]) {
      expect([senderOf({ note, division: 'intel' }), memoOf(note)], note).toEqual([both, '주간'])
    }
    expect(senderOf({ note: '[총괄 비서실 · 협업] 주간' })).toBe(TEAMWORK)
    expect(senderOf({ note: '[정보본부] 주간', collaborators: ['정보본부', '개발본부'] })).toBe(both)
    expect(senderOf({ note: '[정보본부] 주간', collaborators: ['정보본부'] })).toBe('정보본부')
    expect([teamwork([]), teamwork(['정보본부'])]).toEqual([TEAMWORK, TEAMWORK])
  })

  it('메모를 저장할 때 앞 이름이 없으면 맡은 부서를 붙이고, 이미 있으면 그대로 둔다', () => {
    expect(withSenderPrefix('날씨 맑음', 'intel')).toBe('[정보본부] 날씨 맑음')
    expect(withSenderPrefix('[정보본부] 날씨 맑음', 'dev')).toBe('[정보본부] 날씨 맑음')
    expect(withSenderPrefix('  점검 끝  ', undefined)).toBe('[총괄 비서실] 점검 끝')
    expect([withSenderPrefix('', 'dev'), withSenderPrefix('   ', undefined)]).toEqual(['', ''])
  })
})
