import { expect, type Page } from '@playwright/test'
import { go, logIn, openBoardDetails, test } from './fixtures'

const at = '2026-12-28T01:00:00.000Z'
const POLICY = {
  version: 1,
  gate: '권한대행 ON(auto=true)일 때만 서버가 스스로 판단한다',
  tiers: [
    { id: 'green', label: '자동 실행', short: '자동', summary: '0원 조회·요약·초안·버그/CI 진단·일정 충돌·마감 확인', allowedAction: '0원 조회·요약·초안·진단까지 자동으로 준비한다.', remainingRisk: '잘못된 요약·초안일 수 있다.' },
    { id: 'yellow', label: '준비 후 1탭 대기', short: '1탭 대기', summary: 'PR 머지·외부 문의/메일 초안·공모전 제출 패키지·저장소/앱 설정 변경·리메이크 결정', allowedAction: '초안·계획만 준비한다.', remainingRisk: '승인 전에는 반영하지 않는다.' },
    { id: 'red', label: '무조건 보류', short: '보류', summary: '돈·결제·유료 크레딧·전화·삭제/취소·소속기관 승인·계정/비밀번호 변경·외부 개인정보 공유', allowedAction: '보류로 표시하고 자동 실행하지 않는다.', remainingRisk: '자동 처리 금지.' },
  ],
  intentPrinciples: ['목표 지향·실용', '0원 고수', '솔직·냉정', '짧고 순차적', '개발 위임', '소극적 정비'],
}
const REAL_LOGS = [
  {
    id: 'd1', at, actor: 'auto', commandId: 'c1', commandPreview: '안양 오늘 날씨 요약해 줘', tier: 'green', why: '요약·정리(요약) 규칙',
    inferredIntent: '의도 유추: 짧고 순차적 — 핵심만 결론부터 정리', decision: '자동 실행', actionTaken: '0원 초안·요약 준비 · 외부 부작용 없음',
    result: '준비 완료 (rule)', recommendedNext: '내용 확인 후 필요하면 진행 지시', remainingRisk: '잘못된 요약·초안일 수 있다.', provider: 'rule', source: 'auto',
  },
  {
    id: 'd2', at, actor: 'ceo', commandId: 'c2', commandPreview: 'PR #10 머지해 줘', tier: 'yellow', why: 'PR 머지(머지) 규칙',
    decision: '준비 후 1탭 대기', actionTaken: '초안·계획 준비 · 대표 1탭 승인 대기', result: '준비 완료 (rule)', recommendedNext: '대표가 1탭 승인하면 실행',
    remainingRisk: '승인 전에는 반영하지 않는다.', provider: 'rule', source: 'manual',
  },
]
const TEST_LOG = {
  id: 'd3', at, actor: 'ceo', commandPreview: '카드 결제해 줘', tier: 'red', why: '돈·결제(카드) 규칙', decision: '무조건 보류',
  actionTaken: '보류로 표시 · 자동 실행 없음', result: '대표 승인 대기', recommendedNext: '대표가 직접 확인·승인', remainingRisk: '자동 처리 금지.',
  provider: 'rule', source: 'test',
}
const SUMMARY = { total: 2, green: 1, yellow: 1, red: 0, testCount: 1, lastAt: at }
const AUTONOMY = { policy: POLICY, recentDecisions: REAL_LOGS, summary: SUMMARY }
const BASE_DUTY = {
  acting: 'pickle',
  auto: true,
  transitions: [
    { from: 'muse', to: 'pickle', at, reason: 'failback', source: 'real', detail: '피클 신호 복귀 · 인계 업무 1건' },
    { from: 'pickle', to: 'muse', at, reason: 'timeout', source: 'real', detail: '피클 신호 15분 경과 · 인계 업무 1건' },
    { from: 'pickle', to: 'muse', at, reason: 'manual_override', source: 'test', detail: 'CEO 수동 고정 · 인계 업무 0건' },
    { from: 'muse', to: 'pickle', at, reason: 'failback', source: 'test', detail: '피클 신호 복귀 · 인계 업무 0건' },
  ],
}
async function setup(page: Page, pins: unknown[]) {
  let duty: { acting: string; auto: boolean; transitions: object[] } = { acting: BASE_DUTY.acting, auto: BASE_DUTY.auto, transitions: BASE_DUTY.transitions }
  await page.route('**/api/live', (route) => route.fulfill({ json: { rev: 0, items: [], at, events: [], agents: [{ id: 'pickle', seen: at }], checks: [], acting: duty.acting, auto: duty.auto, transitions: duty.transitions, autonomy: AUTONOMY } }))
  await page.route('**/api/agent/acting', (route) => {
    const { ai } = route.request().postDataJSON() as { ai: string | null }
    pins.push(ai)
    const to = ai ?? 'pickle'
    duty = { acting: to, auto: ai === null, transitions: [{ from: duty.acting, to, at, reason: ai ? 'manual_override' : 'failback', source: 'real', detail: 'CEO 수동 고정 · 인계 업무 0건' }, ...duty.transitions] }
    return route.fulfill({ json: { ok: true, ...duty } })
  })
  await page.route('**/api/autonomy/logs*', (route) => route.fulfill({ json: { configured: true, ok: true, policy: POLICY, intentPrinciples: POLICY.intentPrinciples, summary: SUMMARY, counts: { total: 3, test: 1 }, decisions: [TEST_LOG, ...REAL_LOGS] } }))
  await page.goto('/#/security')
  await logIn(page)
  await go(page, 'overview')
  await openBoardDetails(page)
  const live = page.getByRole('region', { name: '실시간 현황' })
  const panel = live.getByRole('article', { name: '권한대행 현황' })
  await expect(panel).toBeVisible()
  return { live, panel }
}

test.describe('v2.26.0 3색 자율 판단·핑퐁 방지 권한대행 현황', () => {
  test('3색 기준표·최근 자율 판단 로그·테스트 이력 토글·지금 분류 테스트·고정 버튼이 동작하고 넘침 0(390·1440)', async ({ page }, info) => {
    const pins: unknown[] = []
    const { panel } = await setup(page, pins)
    await expect(panel).toContainText('자동 판단은 권한대행 ON일 때만 합니다.')

    // 3색 판단 기준표 3줄
    const tiers = panel.getByRole('list', { name: '3색 자율 판단 기준표' }).getByRole('listitem')
    await expect(tiers).toHaveCount(3)
    await expect(tiers.nth(0)).toContainText('자동 실행')
    await expect(tiers.nth(1)).toContainText('준비 후 1탭 대기')
    await expect(tiers.nth(2)).toContainText('무조건 보류')

    // 최근 전환: 실제 2건만 보이고 맥락 한 줄, 테스트 2건은 숨김
    const transitions = panel.getByRole('list', { name: '최근 전환' }).getByRole('listitem')
    await expect(transitions).toHaveCount(2)
    await expect(transitions.first()).toContainText('인계 업무 1건')
    await expect(panel.getByRole('list', { name: '최근 전환' })).not.toContainText('테스트')

    // 최근 자율 판단 로그: 누가·등급·왜·결정·남은 위험 + 의도 유추, 테스트 기록은 숨김
    const decisions = panel.getByRole('list', { name: '최근 자율 판단 로그' }).getByRole('listitem')
    await expect(decisions).toHaveCount(2)
    await expect(decisions.first()).toContainText('자동 감지')
    await expect(decisions.first()).toContainText('안양 오늘 날씨 요약해 줘')
    await expect(decisions.first()).toContainText('왜 요약·정리(요약) 규칙')
    await expect(decisions.first()).toContainText('결정 자동 실행')
    await expect(decisions.first()).toContainText('남은 위험')
    await expect(decisions.first()).toContainText('의도 유추:')
    await expect(decisions.nth(1)).toContainText('대표')
    await expect(decisions.nth(1)).toContainText('PR #10 머지해 줘')
    await expect(panel.getByRole('list', { name: '최근 자율 판단 로그' })).not.toContainText('테스트')

    // 테스트 이력 보기 토글: 켜면 테스트 전환·테스트 판단이 보이고, 다시 끄면 숨는다
    const toggle = panel.getByRole('button', { name: '테스트 이력 보기' })
    await expect(toggle).toHaveAttribute('aria-pressed', 'false')
    await toggle.click()
    await expect(toggle).toHaveAttribute('aria-pressed', 'true')
    await expect(transitions).toHaveCount(4)
    await expect(panel.getByRole('list', { name: '최근 전환' })).toContainText('테스트')
    await expect(decisions).toHaveCount(3)
    await expect(decisions.first()).toContainText('테스트')
    await expect(decisions.first()).toContainText('카드 결제해 줘')
    await toggle.click()
    await expect(toggle).toHaveAttribute('aria-pressed', 'false')
    await expect(transitions).toHaveCount(2)
    await expect(decisions).toHaveCount(2)

    // 지금 분류 테스트: source:'test'로만 보내고, 결과를 바로 보여 준다(실제 지시·알림 없음)
    const posted: unknown[] = []
    await page.route('**/api/autonomy/triage', (route) => {
      posted.push(route.request().postDataJSON())
      return route.fulfill({
        json: {
          configured: true, ok: true, skipped: false, dryRun: false, delegated: true, source: 'test', tier: 'red', label: '무조건 보류',
          reason: '돈·결제(카드) 규칙', allowedAction: '보류로 표시하고 자동 실행하지 않는다.', remainingRisk: '자동 처리 금지.',
          matchedRules: ['red:돈·결제:카드'], decision: '무조건 보류', actionTaken: '보류로 표시 · 자동 실행 없음', result: '대표 승인 대기',
          recommendedNext: '대표가 직접 확인·승인', provider: 'rule', commandPreview: '카드 결제해 줘',
        },
      })
    })
    await panel.getByRole('button', { name: '지금 분류 테스트', exact: true }).click()
    await panel.getByRole('textbox', { name: '분류 테스트 문장' }).fill('카드 결제해 줘')
    await panel.getByRole('button', { name: '분류 테스트', exact: true }).click()
    await expect(panel.locator('.autonomy-probe')).toContainText('무조건 보류 · 왜 돈·결제(카드) 규칙')
    expect(posted).toEqual([{ text: '카드 결제해 줘', source: 'test' }])

    // 수동 고정·고정 해제 버튼
    await panel.getByRole('button', { name: '뮤즈 수동 고정' }).click()
    await page.getByRole('dialog').getByRole('button', { name: '확인' }).click()
    await expect(panel).toContainText('지금 총괄: 뮤즈 (3순위) · 자동 복귀 OFF')
    await panel.getByRole('button', { name: '고정 해제' }).click()
    await expect(panel).toContainText('지금 총괄: 피클 (1순위) · 자동 복귀 ON')
    expect(pins).toEqual(['muse', null])

    // 가로 넘침 0 · 버튼 44px 이상(390 모바일, 1440 데스크톱)
    for (const width of info.project.name === 'desktop' ? [390, 1440] : [390, 320]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 })
      await openBoardDetails(page)
      const found = await panel.evaluate((el) => ({
        over: document.documentElement.scrollWidth - innerWidth,
        panelOver: el.scrollWidth - el.clientWidth,
        small: [...el.querySelectorAll('button')].filter((b) => b.getBoundingClientRect().height < 44).map((b) => b.textContent),
      }))
      expect(found, String(width)).toEqual({ over: 0, panelOver: 0, small: [] })
    }
  })
})
