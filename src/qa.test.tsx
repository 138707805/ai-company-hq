import { fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { DEFAULTS, PREFIX, exportJson, loadState, parseImport, saveKey, type State } from './storage'
import { logIn, mockServer } from './test-session'
import { QA_DIRECT } from './data'
import { reportOf, unitMetrics } from './ops'
import { MAX_REASON, QA_GATES, QA_HISTORY, QA_QUEUE, REJECT_PRESETS, checkGate, isCleared, isQa, judged, qaItems, qaLog, qaWaiting, rejection, requested, statusAfter, type QaState } from './qa'

const now = Date.parse('2026-12-25T17:10:00+09:00')
const at = '2026-12-25T08:10:00.000Z'
const all = QA_GATES.map((g) => g.id)
const find = (qa: QaState | undefined, id: string) => qaItems(qa).find((i) => i.id === id)!
const passed = (id: string): QaState => ({ requests: [], marks: { [id]: { gates: all, verdict: 'pass', at } } })
const rejected = (id: string, reason: string): QaState => ({ requests: [], marks: { [id]: { gates: [], verdict: 'reject', at, reason } } })
const extra = { id: 'ironfront', name: 'IRONFRONT', division: 'dev' as const, note: '3D 거점전', linkedProject: 'ironfront' }

describe('검수 규칙', () => {
  it('큐는 실측한 여섯 항목으로 시작하고, 실측을 마친 게이트만 미리 확인돼 있으며, 저장한 확인이 있으면 그것을 따른다', () => {
    expect(QA_QUEUE.map((i) => [i.id, i.division, i.at, i.linkedProject])).toEqual([
      ['cell-scientist-v3', 'contest', '2027-01-07T18:00', 'cell-scientist'],
      ['orbit-scientist', 'contest', '2027-01-07T18:00', undefined],
      ['sangju-v3', 'contest', '2027-01-15T18:00', 'sangju'],
      ['lovefruit-ab', 'contest', '2027-01-15', undefined],
      ['daesung-ad', 'media', '2027-01-17T23:59', 'daesung-ad'],
      ['yuncho-v2', 'media', '2027-01-30T23:59', undefined],
    ])
    const done = all.slice(0, 3)
    expect(qaItems().map((i) => [i.gates, i.verdict])).toEqual([done, done, done, done, ['rule', 'look'], []].map((gates) => [gates, undefined]))
    expect(find({ requests: [], marks: { 'cell-scientist-v3': { gates: [] } } }, 'cell-scientist-v3').gates).toEqual([])
    expect(checkGate(undefined, find(undefined, 'cell-scientist-v3'), 'facts').marks).toEqual({ 'cell-scientist-v3': { gates: ['rule', 'look'] } })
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
    expect(judged(undefined, item, 'pass', now, '무시').marks['sangju-v3']).toEqual({ gates: all.slice(0, 3), verdict: 'pass', at })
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

  it('반려 문구는 맡은 부에만 붙고, 여러 건이면 수를 함께 적는다', () => {
    const one = rejected('sangju-v3', '서식 여백')
    expect([rejection(one, 'contest'), rejection(one, 'media'), rejection(undefined, 'contest')]).toEqual(['반려: 서식 여백', undefined, undefined])
    expect(rejection({ requests: [], marks: { ...one.marks, ...rejected('orbit-scientist', '출처 누락').marks } }, 'contest')).toBe('반려 2건: 출처 누락')
  })

  it('이력은 저장된 판정을 최근 것부터 놓고, 그 아래에 끝난 검수 열한 건을 잇는다', () => {
    expect(qaLog()).toEqual(QA_HISTORY)
    expect(QA_HISTORY.map((l) => [l.name, l.division, l.verdict, l.at])).toEqual([
      ['범용 비서실 v2.15.0', 'dev', 'pass', '2026-12-27 11:42'],
      ['범용 비서실 v2.14.0', 'dev', 'pass', '2026-12-27 10:23'],
      ['범용 비서실 v2.13.0', 'dev', 'pass', '2026-12-27 08:59'],
      ['범용 비서실 v2.12.0', 'dev', 'pass', '2026-12-27 04:55'],
      ['범용 비서실 v2.11.0', 'dev', 'pass', '2026-12-27 00:25'],
      ['범용 비서실 v2.10.0', 'dev', 'pass', '2026-12-26 23:21'],
      ['범용 비서실 v2.9.0', 'dev', 'pass', '2026-12-26 17:42'],
      ['SafeLease 수정본', 'dev', 'pass', '2026-12-26 07:08'],
      ['범용 비서실 v2.3.1', 'dev', 'pass', '2026-12-25 20:42'],
      ['오늘우주 PR #5', 'dev', 'pass', '2026-12-25 16:58'],
      ['IRONFRONT v0.4.0+PR #6', 'dev', 'pass', '2026-12-25 16:47'],
      ['SpeakFlow v11', 'career', 'pass', '2026-12-25 16:17'],
    ])
    const first = judged(undefined, find(undefined, 'sangju-v3'), 'reject', now, '여백')
    const qa = judged(first, { ...find(first, 'yuncho-v2'), gates: all }, 'pass', now + 60_000, '')
    expect(qaLog(qa).slice(0, 2)).toEqual([
      { id: 'yuncho-v2', name: '《윤초》 v2 1차', division: 'media', verdict: 'pass', note: '스토리리그 AI 예고편 112초 22컷 1차 컷', tests: '아직 실측 검수 전', at: '2026-12-25 17:11', by: '검수실' },
      { id: 'sangju-v3', name: '상주 삼백야 v3 서식2·3', division: 'contest', verdict: 'reject', note: '반려: 여백', tests: '방문객 12만 명 · 예산 11억 원 현실화', at: '2026-12-25 17:10', by: '검수실(피클)' },
    ])
    expect(qaLog(requested(qa, find(qa, 'yuncho-v2'))).map((l) => l.id)).toEqual(['sangju-v3', ...QA_HISTORY.map((l) => l.id)])
  })

  it('조직도의 승인 대기와 비서실·검수실 보고가 판정을 따른다', () => {
    const state = (qa: QaState): State => ({ ...DEFAULTS, qa })
    const metrics = (qa: QaState) => unitMetrics(state(qa), now)
    expect(metrics(passed('orbit-scientist'))).toMatchObject({ contest: { waiting: 3 }, qa: { text: '검수 큐 5건', waiting: 1 } })
    expect(metrics(passed('cell-scientist-v3'))).toMatchObject({ contest: { waiting: 2 }, qa: { waiting: 1 } }) // 연결 프로젝트로 이미 센 것은 두 번 세지 않는다.
    expect(metrics(passed('yuncho-v2')).media.waiting).toBe(5)
    const lines = (id: 'qa' | 'secretary', qa: QaState) => reportOf(id, state(qa), now).map((l) => l.text)
    expect(lines('qa', passed('orbit-scientist'))).toEqual(['검수 큐 6건 · 검수 중 5 · 통과 1 · 반려 0', 'CEO 선승인 대기 5건 · 가장 가까운 마감 D-13 Cell-Scientist v3 폴리싱', '검수 통과 1건 승인 결재: Orbit-Scientist 폴리싱'])
    expect(lines('qa', rejected('sangju-v3', '여백'))[1]).toMatch(/ · 반려 1건\(상주 삼백야 v3 서식2·3\)$/)
    expect(lines('secretary', passed('orbit-scientist'))[2]).toMatch(/^검수·승인 대기 3건: .+ · 검수 통과 1건: Orbit-Scientist 폴리싱$/)
    // 연결 프로젝트가 이미 결재 대기여도 통과가 보고에 드러나고, 이름은 하나만 적는다.
    const two: QaState = { requests: [], marks: { ...passed('cell-scientist-v3').marks, ...passed('yuncho-v2').marks } }
    expect(lines('secretary', two)[2]).toMatch(/^검수·승인 대기 3건: .+ · 검수 통과 2건: Cell-Scientist v3 폴리싱 외 1건$/)
    expect(lines('secretary', rejected('sangju-v3', '여백'))[1]).toMatch(/ · 검수 반려 1건$/)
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
    ['모르는 부', { requests: [{ ...extra, division: 'zzz' }], marks: {} }],
    ['근거를 끼워 넣은 요청', { requests: [{ ...extra, proof: { rule: ['ok', {}] } }], marks: {} }],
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
  for (const g of gates) {
    const box = screen.getByRole<HTMLInputElement>('checkbox', { name: `${item} ${g.name}` })
    if (!box.checked) fireEvent.click(box)
  }
}
/** 검수 큐의 필터를 고른다. */
const show = (name: string) => click(new RegExp(`^${name} \\d+$`))
const filters = () => within(screen.getByRole('group', { name: '검수 필터' })).getAllByRole('button').map((b) => `${b.textContent}${b.getAttribute('aria-pressed') === 'true' ? '*' : ''}`)
const cards = () => screen.queryAllByRole('article').map((a) => a.getAttribute('aria-label'))
const log = () => within(screen.getByRole('list', { name: '검수 완료·반려 이력' })).getAllByRole('listitem')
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
const DAESUNG = '대성 AI 광고 4편 (D v2 · C v1 · A v4 · B v3)'
const YUNCHO = '《윤초》 v2 1차'

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'], now })
})

describe('검수실 화면', () => {
  it('여섯 항목을 보여 주고, 다섯 게이트를 모두 확인해야 [검수 통과]가 켜지며, 미리 확인된 게이트도 풀 수 있다', () => {
    open('qa')
    expect(screen.getAllByRole('article').map((a) => a.getAttribute('aria-label'))).toEqual(QA_QUEUE.map((i) => i.name))
    const pass = () => screen.getByRole('button', { name: `${CELL} 검수 통과` })
    expect(pass()).toBeDisabled()
    expect(card(CELL).getByText('CEO 선승인 대기')).toBeVisible()
    expect(card(CELL).getAllByRole('checkbox').map((b) => (b as HTMLInputElement).checked)).toEqual([true, true, true, false, false])
    check(CELL)
    expect(pass()).toBeEnabled()
    expect(card(CELL).queryByText('CEO 선승인 대기')).toBeNull()
    const facts = screen.getByRole('checkbox', { name: `${CELL} ${QA_GATES[1].name}` })
    fireEvent.click(facts)
    expect(facts).not.toBeChecked()
    expect(pass()).toBeDisabled()
    expect(loadState().state.qa!.marks['cell-scientist-v3'].gates).toEqual(['rule', 'look', 'anti', 'ceo'])
    fireEvent.click(facts)
    expect(pass()).toBeEnabled()
    expect(new Set(loadState().state.qa!.marks['cell-scientist-v3'].gates)).toEqual(new Set(all))
  })

  it('게이트마다 실측 근거를 체크박스 이름과 따로 적고, 남은 것은 부분 확인이나 대기로, 실측 전이면 그렇게만 적는다', () => {
    open('qa')
    const proofs = (name: string) => card(name).getAllByRole('checkbox').map((b) => document.getElementById(b.getAttribute('aria-describedby') ?? '')?.textContent)
    expect(cards().map((name) => card(name!).getByText(/^검수 게이트/).textContent)).toEqual(['3/5', '3/5', '3/5', '3/5', '2/5', '0/5'].map((n) => `검수 게이트 ${n}`))
    expect(proofs(CELL)).toEqual(['금지어·소속 문구 0건 · 블라인드 유지', 'pytest 35/35 · 모의심사 84.5/100 · 순열검정 p<0.01', '공식 6쪽 PDF · 9.5pt/140% · 5장·참고문헌 분리 육안 확인', '대기: 문서 탈AI 검수 전 — 번역투·1~2글자 고립 줄바꿈·템플릿 문구 확인 대기', '대기: 익명 팀명 확정 · 소속 승인 · 최종 제출 승인 필요'])
    expect(proofs(DAESUNG)).toEqual(['워터마크 0건 · 공식 CI·제품 이미지 반영 · 복수 출품 제한 없음', '부분 확인: D v2 81.8 · C v1 81.5 · A v4 77.8 · B v3 76.8 · 1920×1080 30fps · 30초 이상', '4편 규격·CI·고지·각주·워터마크 FAIL 0건', '대기: 청취 확인 필요 · TTS 낭독체·컷 리듬 2.5~5초·색 보정 탈AI 검수 대기', '대기: 청취 확인·상업적 약관 확인 후 유튜브 + Google Form 최종 제출 승인'])
    expect(proofs(YUNCHO)).toEqual([undefined, undefined, undefined, undefined, undefined])
    expect(card(YUNCHO).getByText('아직 실측 검수 전')).toBeVisible()
    check(CELL)
    expect(proofs(CELL)[4]).toBe('익명 팀명 확정 · 소속 승인 · 최종 제출 승인 필요') // 확인하면 ‘대기’가 떨어진다.
  })

  it('[보고서 보기]는 카드 안에서 펴고 접히며 히스토리를 쌓지 않고, 실측 근거와 지금의 체크, 판정을 적는다', async () => {
    open('qa')
    const push = vi.spyOn(history, 'pushState')
    const report = (name: string) => screen.queryByRole('region', { name: `${name} 검수 보고서` })
    const rows = (name: string) => Object.fromEntries([...report(name)!.querySelectorAll(':scope > dl > div')].map((row) => [row.querySelector('dt')!.textContent, [...row.querySelectorAll('li')].map((li) => li.textContent).join(' / ') || row.querySelector('dd')!.textContent]))
    expect(report(CELL)).toBeNull()
    expect(screen.getByRole('button', { name: `${CELL} 보고서 보기` })).toHaveAttribute('aria-expanded', 'false')
    for (const name of [CELL, DAESUNG, YUNCHO]) click(`${name} 보고서 보기`)
    expect(screen.getByRole('button', { name: `${CELL} 보고서 접기` })).toHaveAttribute('aria-expanded', 'true')
    expect(rows(CELL)).toEqual({
      강점: '금지어·소속 문구 0건 · 블라인드 유지 / pytest 35/35 · 모의심사 84.5/100 · 순열검정 p<0.01 / 공식 6쪽 PDF · 9.5pt/140% · 5장·참고문헌 분리 육안 확인',
      '약점/리스크': '게이트 4 대기(문서 탈AI 검수 전 — 번역투·1~2글자 고립 줄바꿈·템플릿 문구 확인 대기) / CEO 선승인 미완 — 익명 팀명 확정 · 소속 승인 · 최종 제출 승인 필요',
      '테스트·실측 수치': 'pytest 35/35 · 모의심사 84.5/100 · 순열검정 p<0.01',
      '남은 필수 확인': '문서 탈AI 검수 전 — 번역투·1~2글자 고립 줄바꿈·템플릿 문구 확인 대기 / 익명 팀명 확정 / 소속 승인 / 최종 제출 승인 필요',
      '검수 시각': '2026-12-26 실측',
      검수자: '검수실(피클)',
    })
    expect(rows(DAESUNG)).toMatchObject({
      '약점/리스크': '게이트 2 부분 확인(D v2 81.8 · C v1 81.5 · A v4 77.8 · B v3 76.8 · 1920×1080 30fps · 30초 이상) / 게이트 4 대기(청취 확인 필요 · TTS 낭독체·컷 리듬 2.5~5초·색 보정 탈AI 검수 대기) / CEO 선승인 미완 — 청취 확인·상업적 약관 확인 후 유튜브 + Google Form 최종 제출 승인',
      '남은 필수 확인': '수치·출처·테스트 통과(부분 확인) / 청취 확인 필요 / TTS 낭독체·컷 리듬 2.5~5초·색 보정 탈AI 검수 대기 / 청취 확인·상업적 약관 확인 후 유튜브 + Google Form 최종 제출 승인',
      '청취 확인': '청취 확인 필요 — 귀에 들리는 어색함·발음은 AI가 다 확인하지 못해 대표 청취가 필요합니다',
    })
    expect(rows(YUNCHO)).toEqual({ '실측 검수': '아직 실측 검수 전', '남은 필수 확인': '5대 게이트 전체', '청취 확인': '청취 확인 필요 — 귀에 들리는 어색함·발음은 AI가 다 확인하지 못해 대표 청취가 필요합니다' })
    fireEvent.click(screen.getByRole('checkbox', { name: `${CELL} ${QA_GATES[0].name}` }))
    expect(rows(CELL)['약점/리스크']).toMatch(/^게이트 1 확인 해제\(금지어·소속 문구 0건 · 블라인드 유지\) \/ 게이트 4 대기\(문서 탈AI 검수 전 — 번역투·1~2글자 고립 줄바꿈·템플릿 문구 확인 대기\) \/ CEO 선승인 미완/)
    check(CELL)
    expect(rows(CELL)).toMatchObject({ '약점/리스크': '없음', '남은 필수 확인': '없음' })
    expect(push).not.toHaveBeenCalled()

    await reject(YUNCHO, '음량 미달')
    show('전체')
    expect(rows(YUNCHO)['판정']).toBe('반려: 음량 미달 · 2026-12-25 17:10 KST')
    click(`${CELL} 보고서 접기`)
    expect(report(CELL)).toBeNull()
  })

  it('필터는 대기에서 시작해 판정한 카드를 옮기고, 수를 함께 적으며, 히스토리와 주소를 바꾸지 않는다', async () => {
    open('qa')
    expect(filters()).toEqual(['대기 6*', '통과 0', '반려 0', '전체 6'])
    check(CELL)
    click(`${CELL} 검수 통과`)
    await reject(YUNCHO, '음량 미달')
    const push = vi.spyOn(history, 'pushState')
    expect(filters()).toEqual(['대기 4*', '통과 1', '반려 1', '전체 6'])
    expect(cards()).toEqual(QA_QUEUE.slice(1, 5).map((i) => i.name))
    show('통과')
    expect(cards()).toEqual([CELL])
    show('반려')
    expect(cards()).toEqual([YUNCHO])
    show('전체')
    expect(cards()).toEqual(QA_QUEUE.map((i) => i.name))
    show('반려')
    click(`${YUNCHO} 재검수`)
    expect(filters()).toEqual(['대기 5', '통과 1', '반려 0*', '전체 6'])
    expect(screen.getByText('여기에 해당하는 검수 항목이 없습니다.')).toBeVisible()
    await vi.waitFor(() => expect(screen.getByRole('region', { name: '검수 큐' })).toHaveFocus())
    expect(push).not.toHaveBeenCalled()
    expect(location.hash).toBe('#/qa')
  })

  it('필터를 바꾸면 열어 둔 반려 양식을 닫는다', async () => {
    open('qa')
    click(`${CELL} 반려`)
    show('통과')
    await settled()
    show('대기')
    expect(screen.queryByLabelText(/^반려 사유/)).toBeNull()
  })

  it('이력은 끝난 열한 건에서 시작해 판정할 때마다 맨 위에 더하고, 새로 열어도 남으며, 재검수하면 빠진다', async () => {
    const { unmount } = open('qa')
    expect(log().map((li) => li.querySelector('b')!.textContent)).toEqual(QA_HISTORY.map((l) => l.name))
    expect(log()[0]).toHaveTextContent('통과범용 비서실 v2.15.00원 Web Push(BY 알림) · 홈 최상단 비서실 보고 · AI 업무 게시판 반영 수리 · 정보부 Claude · PR #29 · main 7861177 배포단위 1187/1187 · E2E 357/357 · 라이브 15/15개발부 · 2026-12-27 11:42 KST · 검수실(피클)')
    check(CELL)
    click(`${CELL} 검수 통과`)
    await vi.waitFor(() => expect(log()[0]).toHaveFocus())
    vi.setSystemTime(now + 60_000)
    await reject(DAESUNG, '자막 여백')
    expect(log()).toHaveLength(QA_HISTORY.length + 2)
    expect(log()[0]).toHaveTextContent(`반려${DAESUNG}반려: 자막 여백D v2 81.8 · C v1 81.5 · A v4 77.8 · B v3 76.8 · 1920×1080 30fps · 30초 이상영상·미디어부 · 2026-12-25 17:11 KST · 검수실(피클)`)
    expect(log()[1]).toHaveTextContent(`통과${CELL}CEO 결재(승인 대기)금지어·소속 문구 0건 · 블라인드 유지pytest 35/35`)
    unmount()
    open('qa')
    expect(log().slice(0, 2).map((li) => li.querySelector('b')!.textContent)).toEqual([DAESUNG, CELL])
    show('통과')
    click(`${CELL} 재검수`)
    expect(log().map((li) => li.querySelector('b')!.textContent)).toEqual([DAESUNG, ...QA_HISTORY.map((l) => l.name)])
  })

  it.each(REJECT_PRESETS)('사유 칩 ‘%s’은 한 번 눌러 바로 반려한다', async (reason) => {
    open('qa')
    click(`${CELL} 반려`)
    expect(within(screen.getByRole('group', { name: '자주 쓰는 사유' })).getAllByRole('button').map((b) => b.textContent)).toEqual([...REJECT_PRESETS, '직접 입력'])
    click(reason)
    await settled()
    expect(screen.queryByLabelText(/^반려 사유/)).toBeNull()
    expect(loadState().state.qa!.marks['cell-scientist-v3']).toMatchObject({ verdict: 'reject', reason })
    expect(log()[0]).toHaveTextContent(`반려: ${reason}`)
    expect(document.querySelector('nav .count')).toHaveTextContent(/^5 대기 5건$/)
    await go('조직도')
    expect(cell('공모전·전략부')).toHaveTextContent(`반려: ${reason}`)
  })

  it('‘직접 입력’ 칩은 반려하지 않고 입력칸에 초점을 둔다', () => {
    open('qa')
    click(`${CELL} 반려`)
    const chip = screen.getByRole('button', { name: '직접 입력' })
    chip.focus()
    fireEvent.click(chip)
    expect(screen.getByLabelText('반려 사유(필수, 200자까지)')).toHaveFocus()
    expect(loadState().state.qa).toBeUndefined()
  })

  it('통과하면 시각과 결재 대기를 적고, 연결 프로젝트와 조직도, 부 보고를 함께 바꾼다', async () => {
    saveKey('projects', { sangju: { status: 'active' } })
    open('qa')
    const name = '상주 삼백야 v3 서식2·3'
    check(name)
    click(`${name} 검수 통과`)
    expect(screen.queryByRole('article', { name })).toBeNull()
    show('통과')
    expect(card(name).getByText('CEO 결재(승인 대기)')).toBeVisible()
    expect(card(name).getByText(/2026-12-25 17:10 KST · 연결 프로젝트 상주시 대표축제 HWPX 검수·승인 대기/)).toBeVisible()
    expect(loadState().state.projects.sangju.status).toBe('review')
    await go('조직도')
    expect(cell('검수실')).toHaveTextContent('검수 큐 5건 승인 대기 1')
    expect(cell('공모전·전략부')).toHaveTextContent('승인 대기 2')
    await go('공모전')
    expect(within(screen.getByRole('list', { name: '검수 결과' })).getByRole('listitem')).toHaveTextContent(`${name} CEO 결재 승인 대기`)

    // 프로젝트 보드에서 결재하면 대기가 사라진다.
    await go('프로젝트')
    click('상주시 대표축제 HWPX 승인')
    await go('조직도')
    expect(cell('검수실')).not.toHaveTextContent('승인 대기')
  })

  it('반려는 사유가 있어야 하고, 부 화면과 조직도에 배지로 뜨며, 결재 대기이던 프로젝트를 내린다', async () => {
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
    show('반려')
    expect(card(CELL).getByText('반려: 출처 2건 누락')).toBeVisible()
    expect(loadState().state.projects['cell-scientist'].status).toBe('active')
    await go('조직도')
    expect(cell('공모전·전략부')).toHaveTextContent('승인 대기 1반려: 출처 2건 누락')
    expect(cell('영상·미디어부')).not.toHaveTextContent('반려')
    await go('공모전')
    expect(screen.getByRole('list', { name: '검수 결과' })).toHaveTextContent(`${CELL} 반려: 출처 2건 누락`)
    await go('영상·미디어부')
    expect(screen.queryByRole('list', { name: '검수 결과' })).toBeNull()
  })

  it('영상 항목의 반려는 영상·미디어부에 뜬다', async () => {
    open('qa')
    await reject(YUNCHO, '음량 미달')
    await go('영상·미디어부')
    expect(screen.getByRole('list', { name: '검수 결과' })).toHaveTextContent(`${YUNCHO} 반려: 음량 미달`)
  })

  it('[재검수]는 확인과 판정을 지우고 프로젝트를 되돌리되, 그 뒤에 따로 바꾼 상태는 지킨다', async () => {
    open('qa')
    show('전체')
    await reject(CELL, '출처 누락')
    click(`${CELL} 재검수`)
    expect(card(CELL).getByText('검수 중')).toBeVisible()
    expect(card(CELL).getByRole('button', { name: `${CELL} 검수 통과` })).toBeDisabled()
    expect(loadState().state.projects['cell-scientist'].status).toBe('review')

    await reject(CELL, '출처 누락')
    await go('프로젝트')
    fireEvent.change(screen.getByLabelText('Cell-Scientist 상태'), { target: { value: 'done' } })
    await go('검수실')
    show('반려')
    click(`${CELL} 재검수`)
    expect(loadState().state.projects['cell-scientist'].status).toBe('done')
  })

  it('게이트 파트를 누르면 그 게이트만 한 번에 확인하고, 큐와 같은 값을 쓴다', () => {
    open('qa')
    click('규정·금지어')
    expect(screen.queryByRole('article')).toBeNull()
    const panel = within(screen.getByRole('region', { name: '규정·금지어 실무 패널' }))
    expect(panel.getAllByRole('checkbox')).toHaveLength(6)
    expect(panel.getByText(/6건 가운데 5건 확인/)).toBeVisible()
    fireEvent.click(panel.getByRole('checkbox', { name: `${YUNCHO} ${QA_GATES[0].name}` }))
    expect(panel.getByText(/6건 가운데 6건 확인/)).toBeVisible()
    click('전체 보기')
    expect(screen.getByRole('checkbox', { name: `${YUNCHO} ${QA_GATES[0].name}` })).toBeChecked()
  })

  it('KV에 연결돼 있으면 요청과 판정을 서버에도 남긴다', async () => {
    const fetched = mockServer(async () => Response.json({ configured: true, ok: true }))
    open('security')
    await logIn()
    await go('검수실')
    show('전체')
    await reject(CELL, '출처 누락')
    click(`${CELL} 재검수`)
    click(`${DAESUNG} 반려`)
    click(REJECT_PRESETS[1])
    await settled()
    await go('프로젝트')
    click('IRONFRONT 검수 요청')
    const posted = () => fetched.mock.calls.filter(([url]) => url === '/api/command').map((c) => JSON.parse(String(c[1]!.body)))
    await vi.waitFor(() => expect(posted()).toHaveLength(4))
    expect(posted()).toEqual([
      { action: 'qa', itemId: 'cell-scientist-v3', name: CELL, division: 'contest', verdict: 'reject', reason: '출처 누락' },
      { action: 'qa_request', itemId: 'cell-scientist-v3', name: CELL, division: 'contest' },
      { action: 'qa', itemId: 'daesung-ad', name: DAESUNG, division: 'media', verdict: 'reject', reason: '수치·근거 보완' },
      { action: 'qa_request', itemId: 'ironfront', name: 'IRONFRONT', division: 'dev' },
    ])
  })
})

describe('검수 요청', () => {
  it.each(['칸반', '리스트'])('%s의 [검수 요청]은 큐에 한 번만 더하고, 검수실로 가는 링크로 바뀐다', (view) => {
    open('projects?division=dev')
    click(view)
    click('IRONFRONT 검수 요청')
    expect(screen.getByText('‘IRONFRONT’ 검수를 요청했습니다. 검수실 큐에 더했습니다.')).toBeVisible()
    expect(screen.queryByRole('button', { name: 'IRONFRONT 검수 요청' })).toBeNull()
    expect(loadState().state.qa!.requests).toMatchObject([{ id: 'ironfront', division: 'dev', linkedProject: 'ironfront' }])
    fireEvent.click(screen.getByRole('link', { name: 'IRONFRONT 검수 요청됨, 검수실 열기' }))
    expect(location.hash).toBe('#/qa')
    expect(screen.getAllByRole('article')).toHaveLength(7)
    check('IRONFRONT')
    click('IRONFRONT 검수 통과')
    expect(loadState().state.projects.ironfront.status).toBe('review')
  })

  it('이미 큐에 있는 프로젝트는 요청됨으로 보이고, 문서는 반려된 뒤에 다시 요청할 수 있다', async () => {
    saveKey('qa', rejected('lovefruit-ab', '서명 누락'))
    open('projects')
    expect(screen.getByRole('link', { name: 'Cell-Scientist 검수 요청됨, 검수실 열기' })).toBeVisible()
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
