import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import DutiesCard from './DutiesCard'
import { SIGNED_OUT } from './kv'

const duty = { id: 'a1', text: '공개 소식 요약하기', hour: 9, division: 'intel', status: 'done' }
const show = (session: boolean) => {
  const announce = vi.fn()
  render(<DutiesCard kv={{ ...SIGNED_OUT, session }} setKv={vi.fn()} announce={announce} />)
  return announce
}

it('로그인하지 않으면 누를 수 없고, 화면을 열 때는 서버를 부르지 않는다', () => {
  const fetched = vi.spyOn(globalThis, 'fetch')
  show(false)
  expect(screen.getByRole('button', { name: '로그인하면 볼 수 있습니다' })).toBeDisabled()
  expect(fetched).not.toHaveBeenCalled()
})

it('목록과 스위치를 보여 주고, 더하고 끈다. 거절되면 까닭을 알린다', async () => {
  const sent: unknown[] = []
  let view: object = { configured: true, on: true, duties: [duty], last: { at: '2026-12-30T00:05:00.000Z', started: 1, judged: 0 } }
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (_, init) => {
    if (init?.body) sent.push(JSON.parse(String(init.body)))
    return Response.json(view)
  })
  const announce = show(true)
  fireEvent.click(screen.getByRole('button', { name: '되풀이할 일 보기' }))
  expect(await screen.findByText(/마지막으로 깨어남 2026-12-30 09:05 · 시작한 지시 1건/)).toBeVisible()
  expect(screen.getByRole('listitem')).toHaveTextContent('매일 9시 공개 소식 요약하기정보부 · 최근 지시 완료')

  view = { configured: true, refused: '혼자 시작할 수 없는 일입니다' }
  fireEvent.change(screen.getByLabelText('매일 시킬 일'), { target: { value: '요금 결제하기' } })
  fireEvent.change(screen.getByLabelText('시작할 시각'), { target: { value: '10' } })
  fireEvent.click(screen.getByRole('button', { name: '더하기' }))
  await vi.waitFor(() => expect(announce).toHaveBeenLastCalledWith('혼자 시작할 수 없는 일입니다', true))
  expect(screen.getByLabelText('매일 시킬 일')).toHaveValue('요금 결제하기')

  view = { configured: true, on: false, duties: [duty], last: null }
  await vi.waitFor(() => expect(screen.getByRole('button', { name: '모두 끄기' })).toBeEnabled())
  fireEvent.click(screen.getByRole('button', { name: '모두 끄기' }))
  expect(await screen.findByText('꺼짐')).toBeVisible()
  expect(sent).toEqual([{ add: { text: '요금 결제하기', hour: 10, division: null } }, { on: false }])
})
