import { fireEvent, render, screen, within } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { CONTEST_FLOW, type Flow } from './flows'
import FlowsCard from './FlowsCard'
import { SIGNED_OUT } from './kv'

const at = '2026-12-29T20:05:00.000Z'
const results = ['찾은 공모전', '초안 본문', '검토 의견', '고친 초안', '한 장 정리'].map((text, i) => ({ at, by: i < 2 ? '클로드 듀엣' : 'GPT', text }))
const flow = (run: Partial<Flow['run']> | null): Flow => ({ id: 'a1', ...CONTEST_FLOW, day: '', run: run && { at, state: 'running', step: 0, approved: false, sent: null, tries: 0, note: '', results: [], ...run } })
const show = (session = true) => {
  const announce = vi.fn()
  render(<FlowsCard kv={{ ...SIGNED_OUT, session }} setKv={vi.fn()} announce={announce} />)
  return announce
}
/** 서버가 돌려줄 흐름을 바꿔 가며 보낸 것을 모은다. */
const server = (first: object) => {
  const box = { view: first, sent: [] as unknown[] }
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (_, init) => {
    if (init?.body) box.sent.push(JSON.parse(String(init.body)))
    return Response.json({ configured: true, on: true, ...box.view })
  })
  return box
}
const open = () => fireEvent.click(screen.getByRole('button', { name: '업무 흐름 보기' }))

it('로그인하지 않으면 누를 수 없고, 화면을 열 때는 서버를 부르지 않는다', () => {
  const fetched = vi.spyOn(globalThis, 'fetch')
  show(false)
  expect(screen.getByRole('button', { name: '로그인하면 볼 수 있습니다' })).toBeDisabled()
  expect(fetched).not.toHaveBeenCalled()
})

it('공모전 흐름을 한 번에 넣고, 끝나면 마지막 결과와 단계별 결과를 보여 준다', async () => {
  const box = server({ flows: [] })
  show()
  open()
  const put = await screen.findByRole('button', { name: '공모전 흐름 넣기' })
  box.view = { flows: [flow({ state: 'done', step: 5, results })] }
  fireEvent.click(put)
  const card = await screen.findByRole('region', { name: CONTEST_FLOW.name })
  expect(box.sent).toEqual([{ save: CONTEST_FLOW }])
  expect(within(card).getByText('완료')).toBeVisible()
  expect(card.querySelector(':scope > .detail-note')).toHaveTextContent('한 장 정리')
  const steps = within(card).getAllByRole('listitem')
  expect(steps).toHaveLength(5)
  expect(steps[2]).toHaveTextContent('3. 검수실 GPT · 완료')
  expect(steps[2]).toHaveTextContent('검토 의견')
  expect(screen.queryByRole('button', { name: '공모전 흐름 넣기' })).toBeNull()
})

it('승인 대기와 멈춤에는 알맞은 버튼을 주고, 거절되면 까닭을 알리며 새 상태를 보여 준다', async () => {
  const box = server({ flows: [flow({ state: 'waiting', step: 1, results: results.slice(0, 1) })] })
  const announce = show()
  open()
  const approve = await screen.findByRole('button', { name: '2단계 승인' })
  expect(screen.queryByRole('button', { name: '고치기' })).toBeNull()
  box.view = { refused: '방금 진행 상태가 바뀌었습니다. 다시 눌러 주세요', flows: [flow({ state: 'stopped', step: 1, note: '새 공모전 없음' })] }
  fireEvent.click(approve)
  expect(await screen.findByText('새 공모전 없음')).toBeVisible()
  expect(announce).toHaveBeenLastCalledWith('방금 진행 상태가 바뀌었습니다. 다시 눌러 주세요', true)
  box.view = { flows: [flow({ step: 1, sent: 'x' })] }
  fireEvent.click(screen.getByRole('button', { name: '멈춘 곳부터 다시' }))
  expect(await screen.findByText(/듀엣에게 맡김/)).toBeVisible()
  expect(box.sent).toEqual([{ id: 'a1', act: 'approve' }, { id: 'a1', act: 'retry' }])
})

it('새 흐름을 만들고, 뺄 때는 한 번 더 묻는다', async () => {
  const box = server({ flows: [flow(null)] })
  show()
  open()
  fireEvent.click(await screen.findByRole('button', { name: '새로 만들기' }))
  fireEvent.change(screen.getByLabelText('흐름 이름'), { target: { value: '소식 정리' } })
  fireEvent.change(screen.getByLabelText('언제 시작할까요'), { target: { value: '7' } })
  fireEvent.change(screen.getByLabelText('할 일'), { target: { value: '소식 찾기' } })
  expect(screen.getByRole('button', { name: '저장' })).toBeEnabled()
  fireEvent.click(screen.getByRole('button', { name: '단계 더하기' }))
  expect(screen.getByRole('button', { name: '저장' })).toBeDisabled()
  fireEvent.change(screen.getAllByLabelText('할 일')[1], { target: { value: '요약하기' } })
  fireEvent.click(screen.getByRole('button', { name: '저장' }))
  await vi.waitFor(() => expect(screen.queryByLabelText('흐름 이름')).toBeNull())
  fireEvent.click(screen.getByRole('button', { name: `${CONTEST_FLOW.name} 빼기` }))
  expect(box.sent).toHaveLength(1)
  box.view = { flows: [] }
  fireEvent.click(screen.getByRole('button', { name: '확인' }))
  await vi.waitFor(() => expect(box.sent).toHaveLength(2))
  expect(box.sent).toEqual([
    { save: { name: '소식 정리', hour: 7, steps: [{ who: 'claude', division: null, text: '소식 찾기' }, { who: 'app', division: null, text: '요약하기' }] } },
    { id: 'a1', act: 'remove' },
  ])
})
