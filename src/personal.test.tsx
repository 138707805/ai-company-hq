import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import App from './App'
import { flatten, merge } from './live'
import { badFields, isPersonal } from './personal'
import { DEFAULTS, exportJson, loadState } from './storage'
import { PERSONAL, savePersonal } from './test-personal'

const open = (path: string) => {
  location.hash = `#/${path}`
  return render(<App />)
}

describe('개인 현황', () => {
  it('형식이 맞는 것만 받고, 틀린 칸의 이름을 알려 준다', () => {
    expect([isPersonal(PERSONAL), isPersonal({})]).toEqual([true, true])
    const bad = { shift: { start: '2026-12-15', pattern: 'DDDDNNO' }, plans: [{ name: '번호 없음', at: '2026-12-26' }], jobs: [{ name: '견본', at: '내일' }], keys: 'x', typo: [] }
    expect(badFields(bad)).toEqual(['shift', 'plans', 'jobs', 'keys', 'typo'])
    expect(badFields({ shift: { start: '2026-12-14', pattern: 'DDDDNN' } })).toEqual(['shift'])
  })

  it('실시간 연결로만 오가고, 내보내기에는 담지 않는다', () => {
    const items = flatten({ ...DEFAULTS, personal: PERSONAL })
    expect(JSON.parse(items['personal:now'])).toEqual(PERSONAL)
    expect(merge(DEFAULTS, [['personal:now', items['personal:now']]]).personal).toEqual(PERSONAL)
    expect(flatten({ ...DEFAULTS, personal: {} })).not.toHaveProperty('personal:now') // 지우면 서버에서도 지운다.
    savePersonal()
    expect(exportJson(loadState().state, 0)).not.toContain('견본')
  })

  it('비었을 때는 넣는 곳을 안내하고, 보안실에서 붙여넣으면 일정과 근무표가 채워진다', async () => {
    const { unmount } = open('schedule')
    const shifts = () => within(screen.getByRole('region', { name: /교대근무$/ }))
    expect(shifts().getByRole('link', { name: '보안실' })).toHaveAttribute('href', '#/security')
    unmount()

    open('security')
    const card = within(await screen.findByRole('region', { name: '개인 현황' }))
    const box = card.getByLabelText('개인 현황 JSON')
    for (const [text, error] of [['{', 'JSON 형식이 아닙니다'], ['{"jobs":1}', 'jobs']]) {
      fireEvent.change(box, { target: { value: text } })
      fireEvent.click(card.getByRole('button', { name: '저장' }))
      expect(card.getByRole('alert')).toHaveTextContent(error)
      expect(loadState().state.personal).toBeUndefined()
    }
    fireEvent.change(box, { target: { value: JSON.stringify(PERSONAL) } })
    fireEvent.click(card.getByRole('button', { name: '저장' }))
    expect(loadState().state.personal).toEqual(PERSONAL)
    expect(card.getByText('저장됨 · 9칸')).toBeVisible()

    fireEvent.click(within(screen.getByRole('navigation')).getByRole('link', { name: '일정' }))
    expect(shifts().getByRole('table')).toBeVisible()
    expect(screen.getByRole('heading', { name: '14일 교대근무' })).toBeVisible()
    expect(screen.getByRole('checkbox', { name: '견본 여행 완료 체크' })).toBeVisible()
  })
})
