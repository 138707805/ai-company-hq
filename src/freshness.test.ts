import { describe, expect, it } from 'vitest'
import { APPS_CHECKED } from './data'
import { SNAPSHOT_STALE_MS, freshnessOf, measuredOf, unitFreshness } from './freshness'
import { MEASURED } from './ops'

const HOUR = 3600_000
const start = Date.parse('2026-12-25T00:00:00+09:00')

describe('freshnessOf', () => {
  it('기준 날짜는 한국 시간 그날 0시로 읽는다', () => {
    expect(SNAPSHOT_STALE_MS).toBe(24 * HOUR)
    expect(freshnessOf('2026-12-25', start)).toEqual({ at: start, ageMs: 0, stale: false, label: '최신' })
  })

  it.each([
    ['23시간', 23 * HOUR, false],
    ['24시간에서 1ms 전', 24 * HOUR - 1, false],
    ['정확히 24시간', 24 * HOUR, true],
    ['25시간', 25 * HOUR, true],
  ])('%s 지나면 stale은 %#', (_, age, stale) => {
    expect(freshnessOf('2026-12-25', start + age)).toMatchObject({ ageMs: age, stale, label: stale ? '갱신 필요' : '최신' })
  })

  it('읽을 수 없는 날짜는 갱신이 필요한 것으로, 시계가 늦어 앞날로 보이는 날짜는 최신으로 본다', () => {
    expect(freshnessOf('어제', start).stale).toBe(true)
    expect(freshnessOf('2026-12-26', start).stale).toBe(false)
  })
})

describe('unitFreshness', () => {
  it('일곱 화면마다 확인한 날과 동기화 시각을 주고, 동기화했다고 새로워지지는 않는다', () => {
    const at = '2026-12-26T01:00:00.000Z'
    const measured = Date.parse(`${MEASURED}T00:00:00+09:00`)
    const units = unitFreshness(measured + 24 * HOUR, at)
    expect(Object.keys(units)).toEqual(['overview', 'schedule', 'cost', 'contest', 'security', 'intel', 'legal'])
    expect(units.cost).toEqual({ measured: MEASURED, updatedAt: at, stale: true })
    expect(units.security.measured).toBe(APPS_CHECKED)
    expect(unitFreshness(measured + 24 * HOUR - 1).overview).toEqual({ measured: MEASURED, updatedAt: null, stale: false })
  })

  it('목록에 없는 화면은 실측 날짜를 따른다', () => {
    expect([measuredOf('secretary'), measuredOf('security')]).toEqual([MEASURED, APPS_CHECKED])
  })
})
