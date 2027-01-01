import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { SIGNED_OUT } from './kv'
import { callUrl, type VolunteerCall } from './volunteer'
import VolunteerCard from './VolunteerCard'

const call: VolunteerCall = { id: '10', title: '스마트폰 안내', org: '복지관', place: '2층', begin: '2027-01-09', end: '2027-01-30', close: '2027-01-20', hours: '9시~13시', days: '', want: 3, applied: null, skill: true }
const show = (session: boolean) => render(<VolunteerCard kv={{ ...SIGNED_OUT, session }} setKv={vi.fn()} announce={vi.fn()} />)

it('로그인하지 않으면 누를 수 없고, 화면을 열 때는 서버를 부르지 않는다', () => {
  const fetched = vi.spyOn(globalThis, 'fetch')
  show(false)
  expect(screen.getByRole('button', { name: '로그인하면 볼 수 있습니다' })).toBeDisabled()
  expect(fetched).not.toHaveBeenCalled()
})

it('모집과 신청 주소를 보여 주고, 지역을 바꾸면 보낸다. 못 모은 까닭도 보인다', async () => {
  const sent: unknown[] = []
  let view: object = { configured: true, area: '3740000', at: '2027-01-07T00:05:00.000Z', error: '', calls: [call] }
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (_, init) => {
    if (init?.body) sent.push(JSON.parse(String(init.body)))
    return Response.json(view)
  })
  show(true)
  fireEvent.click(screen.getByRole('button', { name: '자원봉사 보기' }))
  expect(await screen.findByText('스마트폰 안내')).toBeVisible()
  expect(screen.getByRole('listitem')).toHaveTextContent('복지관 · 요일은 1365에서 확인 · 9시~13시 · 2층')
  expect(screen.getByRole('link')).toHaveAttribute('href', callUrl('10'))
  view = { configured: true, area: '', at: '', error: 'key_missing', calls: [] }
  fireEvent.change(screen.getByLabelText('모을 지역'), { target: { value: '' } })
  expect(await screen.findByText(/인증키가 아직 없어/)).toBeVisible()
  expect(sent).toEqual([{ area: '' }])
})
