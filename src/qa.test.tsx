import { fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { DEFAULTS, PREFIX, exportJson, loadState, parseImport, saveKey, type State } from './storage'
import { QA_DIRECT } from './data'
import { reportOf, unitMetrics } from './ops'
import { MAX_REASON, QA_GATES, QA_QUEUE, checkGate, isCleared, isQa, judged, qaItems, qaWaiting, rejection, requested, statusAfter, type QaState } from './qa'

const now = Date.parse('2026-12-25T17:10:00+09:00')
const at = '2026-12-25T08:10:00.000Z'
const all = QA_GATES.map((g) => g.id)
const find = (qa: QaState | undefined, id: string) => qaItems(qa).find((i) => i.id === id)!
const passed = (id: string): QaState => ({ requests: [], marks: { [id]: { gates: all, verdict: 'pass', at } } })
const rejected = (id: string, reason: string): QaState => ({ requests: [], marks: { [id]: { gates: [], verdict: 'reject', at, reason } } })
const extra = { id: 'ironfront', name: 'IRONFRONT', division: 'dev' as const, note: '3D 거점전', linkedProject: 'ironfront' }

describe('검수 규칙', () => {
  it('큐는 실측한 여섯 항목으로 시작하고, 게이트는 모두 미확인이다', () => {
    expect(QA_QUEUE.map((i) => [i.id, i.division, i.at, i.linkedProject])).toEqual([
      ['cell-scientist-v3', 'contest', '2027-01-07T18:00', 'cell-scientist'],
      ['orbit-scientist', 'contest', '2027-01-07T18:00', undefined],
      ['sangju-v3', 'contest', '2027-01-15T18:00', 'sangju'],
      ['lovefruit-ab', 'contest', '2027-01-15', undefined],
      ['daesung-ad', 'media', '2027-01-17T23:59', 'daesung-ad'],
      ['yuncho-v2', 'media', '2027-01-30T23:59', undefined],
    ])
    expect(qaItems().every((i) => i.gates.length === 0 && !i.verdict)).toBe(true)
    expect(QA_GATES).toHaveLength(QA_DIRECT.parts.length)
  })

  it('네 게이트를 모두 확인해야 통과할 수 있고, 다시 누르면 확인이 풀린다', () => {
    let qa: QaState | undefined
    for (const [i, gate] of all.entries()) {
      expect(isCleared(find(qa, 'yuncho-v2'))).toBe(false)
      qa = checkGate(qa, find(qa, 'yuncho-v2'), gate)
      expect(find(qa, 'yuncho-v2').gates).toHaveLength(i + 1)
    }
    expect(isCleared(find(qa, 'yuncho-v2'))).toBe(true)
    expect(isCleared(find(checkGate(qa, find(qa, 'yuncho-v2'), 'ceo'), 'yuncho-v2'))).toBe(false)
  })

  it('판정은 시각을 남기고, 반려 사유는 다듬어 200자까지만 둔다', () => {
    const item = find(undefined, 'sangju-v3')
    const qa = judged(undefined, item, 'reject', now, `  줄\n바꿈 ${'가'.repeat(300)}`, 'review')
    expect(find(qa, 'sangju-v3')).toMatchObject({ verdict: 'reject', judgedAt: at, at: '2027-01-15T18:00', from: 'review' })
    expect(find(qa, 'sangju-v3').reason).toHaveLength(MAX_REASON)
    expect(find(qa, 'sangju-v3').reason).toMatch(/^줄 바꿈 가/)
    expect(judged(undefined, item, 'pass', now, '무시').marks['sangju-v3']).toEqual({ gates: [], verdict: 'pass', at })
  })

  it('요청은 한 번만 더하고, 이미 있는 항목은 확인과 판정을 지워 다시 검수한다', () => {
    const once = requested(undefined, extra)
    expect(once.requests).toEqual([extra])
    expect(requested(once, extra).requests).toEqual([extra])
    const again = requested(rejected('sangju-v3', '여백'), find(rejected('sangju-v3', '여백'), 'sangju-v3'))
    expect(again).toEqual({ requests: [], marks: {} })
  })

  it('통과는 연결 프로젝트를 결재 대기로 올리고, 반려는 결재 대기일 때만 내린다', () => {
    expect([statusAfter('pass', 'active'), statusAfter('pass', 'done'), statusAfter('reject', 'review'), statusAfter('reject', 'done')]).toEqual(['review', 'review', 'active', 'done'])
  })

  it('CEO 결재 대기는 통과한 항목 가운데 연결 프로젝트가 아직 결재 전인 것만 센다', () => {
    expect(qaWaiting(passed('cell-scientist-v3'), {})).toHaveLength(1)
    expect(qaWaiting(passed('cell-scientist-v3'), { 'cell-scientist': { status: 'done' } })).toHaveLength(0)
    expect(qaWaiting(passed('orbit-scientist'), {})).toHaveLength(1) // 연결된 프로젝트가 없으면 결재 대기로 남는다.
    expect(qaWaiting(rejected('cell-scientist-v3', '수치'), {})).toHaveLength(0)
  })

  it('반려 문구는 맡은 본부에만 붙고, 여러 건이면 수를 함께 적는다', () => {
    const one = rejected('sangju-v3', '서식 여백')
    expect([rejection(one, 'contest'), rejection(one, 'media'), rejection(undefined, 'contest')]).toEqual(['반려: 서식 여백', undefined, undefined])
    expect(rejection({ requests: [], marks: { ...one.marks, ...rejected('orbit-scientist', '출처 누락').marks } }, 'contest')).toBe('반려 2건: 출처 누락')
  })

  it('조직도의 승인 대기와 비서실·검수팀 보고가 판정을 따른다', () => {
    const state = (qa: QaState): State => ({ ...DEFAULTS, qa })
    const metrics = (qa: QaState) => unitMetrics(state(qa), now)
    expect(metrics(passed('orbit-scientist'))).toMatchObject({ contest: { waiting: 3 }, qa: { text: '검수 큐 5건', waiting: 1 } })
    expect(metrics(passed('cell-scientist-v3'))).toMatchObject({ contest: { waiting: 2 }, qa: { waiting: 1 } }) // 연결 프로젝트로 이미 센 것은 두 번 세지 않는다.
    expect(metrics(passed('yuncho-v2')).media.waiting).toBe(3)
    const lines = (id: 'qa' | 'secretary', qa: QaState) => reportOf(id, state(qa), now).map((l) => l.text)
    expect(lines('qa', passed('orbit-scientist'))).toEqual(['검수 큐 6건 · 검수 중 5 · 통과 1 · 반려 0', 'CEO 선승인 대기 5건 · 가장 가까운 마감 D-13 Cell-Scientist v3 폴리싱', '검수 통과 1건 승인 결재: Orbit-Scientist 폴리싱'])
    expect(lines('qa', rejected('sangju-v3', '여백'))[1]).toMatch(/ · 반려 1건\(상주 삼백야 v3 서식2·3\)$/)
    expect(lines('secretary', passed('orbit-scientist'))[2]).toMatch(/^검수·승인 대기 3건: .+ · 검수 통과 1건: Orbit-Scientist 폴리싱$/)
  })
})

describe('검수 기록의 저장', () => {
  const qa: QaState = { requests: [extra], marks: { ...passed('ironfront').marks, 'sangju-v3': { gates: ['rule'], verdict: 'reject', at, reason: '서식 여백', from: 'review' } } }

  it('자기 키에 저장하고 파일로 옮기며, 없던 예전 데이터와 파일도 그대로 받는다', () => {
    const next: State = { ...DEFAULTS, theme: 'dark', acting: true, mode: 'duet', schedule: [], commands: [], qa, blind: ['photo'] }
    saveKey('qa', qa)
    saveKey('blind', ['photo'])
    expect(localStorage.getItem(`${PREFIX}blind`)).toBe('["photo"]')
    expect(loadState()).toEqual({ state: { ...DEFAULTS, qa, blind: ['photo'] }, corrupted: [] })
    expect(parseImport(exportJson(next, now))).toEqual(next)
    const { qa: _qa, blind: _blind, ...old } = next
    expect(parseImport(exportJson(old, now))).toEqual(old)
  })

  it.each<[string, unknown]>([
    ['배열', []],
    ['요청이 없는 기록', { marks: {} }],
    ['모르는 본부', { requests: [{ ...extra, division: 'zzz' }], marks: {} }],
    ['모르는 게이트', { requests: [], marks: { a: { gates: ['x'] } } }],
    ['게이트를 덜 채운 통과', { requests: [], marks: { a: { gates: ['rule', 'facts', 'look'], verdict: 'pass', at } } }],
    ['시각이 없는 통과', { requests: [], marks: { a: { gates: all, verdict: 'pass' } } }],
    ['사유가 없는 반려', { requests: [], marks: { a: { gates: [], verdict: 'reject', at } } }],
    ['공백뿐인 반려 사유', { requests: [], marks: { a: { gates: [], verdict: 'reject', at, reason: ' \n ' } } }],
    ['모르는 판정', { requests: [], marks: { a: { gates: all, verdict: 'maybe', at } } }],
  ])('%s은 거절하고 기본값으로 연다', (_, value) => {
    expect(isQa(value)).toBe(false)
    localStorage.setItem(`${PREFIX}qa`, JSON.stringify(value))
    expect(loadState()).toEqual({ state: DEFAULTS, corrupted: ['qa'] })
    expect(() => parseImport(exportJson({ ...DEFAULTS, qa: value as QaState }, now))).toThrow('qa')
  })

  it('형식이 다른 블라인드 체크도 거절한다', () => {
    localStorage.setItem(`${PREFIX}blind`, '[1]')
    expect(loadState()).toEqual({ state: DEFAULTS, corrupted: ['blind'] })
  })
})

const open = (path: string) => {
  location.hash = `#/${path}`
  return render(<App />)
}
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }))
/** 조직도로 돌아갈 때는 history.go()를 쓰므로 주소가 바뀔 때까지 기다린다. */
const go = async (name: string) => {
  const link = within(screen.getByRole('navigation')).getByRole('link', { name })
  fireEvent.click(link)
  await vi.waitFor(() => expect(location.hash).toBe(link.getAttribute('href')))
}
const card = (name: string) => within(screen.getByRole('article', { name }))
const check = (item: string, gates: readonly { name: string }[] = QA_GATES) => {
  for (const g of gates) fireEvent.click(screen.getByRole('checkbox', { name: `${item} ${g.name}` }))
}
/** 닫힌 양식의 히스토리 엔트리가 되돌려질 때까지 기다린다. */
const settled = () => vi.waitFor(() => expect(history.state?.layer ?? 0).toBe(0))
const reject = async (item: string, reason: string) => {
  click(`${item} 반려`)
  fireEvent.change(screen.getByLabelText(/^반려 사유/), { target: { value: reason } })
  click('반려 확정')
  await settled()
}
const cell = (name: string) => screen.getByRole('link', { name: `${name}, 화면 열기` }).parentElement!
const CELL = 'Cell-Scientist v3 폴리싱'

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'], now })
})

describe('검수팀 화면', () => {
  it('여섯 항목을 보여 주고, 네 게이트를 모두 확인해야 [검수 통과]가 켜진다', () => {
    open('qa')
    expect(screen.getAllByRole('article').map((a) => a.getAttribute('aria-label'))).toEqual(QA_QUEUE.map((i) => i.name))
    const pass = () => screen.getByRole('button', { name: `${CELL} 검수 통과` })
    expect(pass()).toBeDisabled()
    expect(card(CELL).getByText('CEO 선승인 대기')).toBeVisible()
    check(CELL, QA_GATES.slice(0, 3))
    expect(pass()).toBeDisabled()
    expect(card(CELL).getByText('CEO 선승인 대기')).toBeVisible()
    check(CELL, QA_GATES.slice(3))
    expect(pass()).toBeEnabled()
    expect(card(CELL).queryByText('CEO 선승인 대기')).toBeNull()
    expect(loadState().state.qa!.marks['cell-scientist-v3'].gates).toEqual(all)
  })

  it('통과하면 시각과 결재 대기를 적고, 연결 프로젝트와 조직도, 본부 보고를 함께 바꾼다', async () => {
    saveKey('projects', { sangju: { status: 'active' } })
    open('qa')
    const name = '상주 삼백야 v3 서식2·3'
    check(name)
    click(`${name} 검수 통과`)
    expect(card(name).getByText('CEO 결재(승인 대기)')).toBeVisible()
    expect(card(name).getByText(/2026-12-25 17:10 KST · 연결 프로젝트 상주시 대표축제 HWPX 검수·승인 대기/)).toBeVisible()
    expect(loadState().state.projects.sangju.status).toBe('review')
    await go('조직도')
    expect(cell('검수팀')).toHaveTextContent('검수 큐 5건 승인 대기 1')
    expect(cell('공모전·전략본부')).toHaveTextContent('승인 대기 2')
    await go('공모전')
    expect(within(screen.getByRole('list', { name: '검수 결과' })).getByRole('listitem')).toHaveTextContent(`${name} CEO 결재 승인 대기`)

    // 프로젝트 보드에서 결재하면 대기가 사라진다.
    await go('프로젝트')
    click('상주시 대표축제 HWPX 승인')
    await go('조직도')
    expect(cell('검수팀')).not.toHaveTextContent('승인 대기')
  })

  it('반려는 사유가 있어야 하고, 본부 화면과 조직도에 배지로 뜨며, 결재 대기이던 프로젝트를 내린다', async () => {
    open('qa')
    click(`${CELL} 반려`)
    const box = screen.getByLabelText(/^반려 사유/)
    expect(box).toBeRequired()
    expect(box).toHaveAttribute('maxlength', '200')
    for (const blank of ['', '   ']) {
      fireEvent.change(box, { target: { value: blank } })
      fireEvent.submit(box.closest('form')!)
      expect(loadState().state.qa).toBeUndefined()
    }
    fireEvent.change(box, { target: { value: ' 출처 2건 누락 ' } })
    fireEvent.submit(box.closest('form')!)
    await settled()
    expect(card(CELL).getByText('반려: 출처 2건 누락')).toBeVisible()
    expect(loadState().state.projects['cell-scientist'].status).toBe('active')
    await go('조직도')
    expect(cell('공모전·전략본부')).toHaveTextContent('승인 대기 1반려: 출처 2건 누락')
    expect(cell('영상·미디어제작본부')).not.toHaveTextContent('반려')
    await go('공모전')
    expect(screen.getByRole('list', { name: '검수 결과' })).toHaveTextContent(`${CELL} 반려: 출처 2건 누락`)
    await go('영상·미디어')
    expect(screen.queryByRole('list', { name: '검수 결과' })).toBeNull()
  })

  it('영상 항목의 반려는 영상·미디어제작본부에 뜬다', async () => {
    open('qa')
    await reject('《윤초》 v2 1차', '음량 미달')
    await go('영상·미디어')
    expect(screen.getByRole('list', { name: '검수 결과' })).toHaveTextContent('《윤초》 v2 1차 반려: 음량 미달')
  })

  it('[재검수]는 확인과 판정을 지우고 프로젝트를 되돌리되, 그 뒤에 따로 바꾼 상태는 지킨다', async () => {
    open('qa')
    await reject(CELL, '출처 누락')
    click(`${CELL} 재검수`)
    expect(card(CELL).getByText('검수 중')).toBeVisible()
    expect(card(CELL).getByRole('button', { name: `${CELL} 검수 통과` })).toBeDisabled()
    expect(loadState().state.projects['cell-scientist'].status).toBe('review')

    await reject(CELL, '출처 누락')
    await go('프로젝트')
    fireEvent.change(screen.getByLabelText('Cell-Scientist 상태'), { target: { value: 'done' } })
    await go('검수팀')
    click(`${CELL} 재검수`)
    expect(loadState().state.projects['cell-scientist'].status).toBe('done')
  })

  it('게이트 파트를 누르면 그 게이트만 한 번에 확인하고, 큐와 같은 값을 쓴다', () => {
    open('qa')
    click('규정·금지어')
    expect(screen.queryByRole('article')).toBeNull()
    const panel = within(screen.getByRole('region', { name: '규정·금지어 실무 패널' }))
    expect(panel.getAllByRole('checkbox')).toHaveLength(6)
    fireEvent.click(panel.getByRole('checkbox', { name: `${CELL} ${QA_GATES[0].name}` }))
    expect(panel.getByText(/6건 가운데 1건 확인/)).toBeVisible()
    click('전체 보기')
    expect(screen.getByRole('checkbox', { name: `${CELL} ${QA_GATES[0].name}` })).toBeChecked()
  })

  it('KV에 연결돼 있으면 요청과 판정을 서버에도 남긴다', async () => {
    const fetched = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ configured: true, ok: true }))
    open('security')
    fireEvent.change(screen.getByLabelText(/CEO 토큰/), { target: { value: 'test-only-value' } })
    click('지금 동기화')
    await screen.findByText('KV 연결됨')
    await go('검수팀')
    await reject(CELL, '출처 누락')
    click(`${CELL} 재검수`)
    await go('프로젝트')
    click('IRONFRONT 검수 요청')
    await vi.waitFor(() => expect(fetched).toHaveBeenCalledTimes(4))
    expect(fetched.mock.calls.slice(1).map((c) => JSON.parse(String(c[1]!.body)))).toEqual([
      { action: 'qa', itemId: 'cell-scientist-v3', name: CELL, division: 'contest', verdict: 'reject', reason: '출처 누락' },
      { action: 'qa_request', itemId: 'cell-scientist-v3', name: CELL, division: 'contest' },
      { action: 'qa_request', itemId: 'ironfront', name: 'IRONFRONT', division: 'dev' },
    ])
  })
})

describe('검수 요청', () => {
  it.each(['칸반', '리스트'])('%s의 [검수 요청]은 큐에 한 번만 더하고, 검수팀으로 가는 링크로 바뀐다', (view) => {
    open('projects?division=dev')
    click(view)
    click('IRONFRONT 검수 요청')
    expect(screen.getByText('‘IRONFRONT’ 검수를 요청했습니다. 검수팀 큐에 더했습니다.')).toBeVisible()
    expect(screen.queryByRole('button', { name: 'IRONFRONT 검수 요청' })).toBeNull()
    expect(loadState().state.qa!.requests).toMatchObject([{ id: 'ironfront', division: 'dev', linkedProject: 'ironfront' }])
    fireEvent.click(screen.getByRole('link', { name: 'IRONFRONT 검수 요청됨, 검수팀 열기' }))
    expect(location.hash).toBe('#/qa')
    expect(screen.getAllByRole('article')).toHaveLength(7)
    check('IRONFRONT')
    click('IRONFRONT 검수 통과')
    expect(loadState().state.projects.ironfront.status).toBe('review')
  })

  it('이미 큐에 있는 프로젝트는 요청됨으로 보이고, 문서는 반려된 뒤에 다시 요청할 수 있다', async () => {
    saveKey('qa', rejected('lovefruit-ab', '서명 누락'))
    open('projects')
    expect(screen.getByRole('link', { name: 'Cell-Scientist 검수 요청됨, 검수팀 열기' })).toBeVisible()
    await go('공모전')
    click('제안서·HWPX')
    const docs = within(screen.getByRole('list', { name: '문서 폴리싱 현황' }))
    expect(docs.getAllByRole('listitem')).toHaveLength(5)
    expect(docs.getAllByText('반려: 서명 누락')).toHaveLength(2)
    click('사랑의열매 A 「복지 누락 영수증」 검수 요청')
    expect(docs.queryByText('반려: 서명 누락')).toBeNull()
    expect(docs.getAllByRole('link', { name: /검수 요청됨/ })).toHaveLength(5)
    expect(loadState().state.qa).toEqual({ requests: [], marks: {} })
  })
})
