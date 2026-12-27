import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { DIRECTS, LEGAL_DIRECT } from './data'
import { DRAFT_NOTICE, LEGAL_CHECKS, LEGAL_DISCLAIMER, LEGAL_PANELS, LEGAL_TEMPLATES, doneIn, relatedChecks } from './legal'
import { loadState } from './storage'
import { mockServer } from './test-session'

describe('법무실 자료', () => {
  it('셋째 직속이고, 파트와 점검 패널의 순서가 같으며, 항목 id가 겹치지 않는다', () => {
    expect(DIRECTS.map((d) => d.id)).toEqual(['security', 'qa', 'legal'])
    expect(LEGAL_DIRECT.leader).toBe('법무실장 (직속)')
    expect(Object.keys(LEGAL_PANELS)).toEqual([...LEGAL_DIRECT.parts])
    expect(LEGAL_DIRECT.parts.map((part) => LEGAL_PANELS[part].checks.length)).toEqual([4, 6, 4, 5])
    expect(new Set(LEGAL_CHECKS.map((c) => c.id)).size).toBe(LEGAL_CHECKS.length)
  })

  it('면책 고지는 정한 문장 그대로이고, 두 템플릿에 고지와 초안 표시, 자리표시자가 들어 있다', () => {
    expect(LEGAL_DISCLAIMER).toBe('AI 법무 실무 보조이며 변호사 자격이 없습니다. 공식 법적 효력·소송 대리·실제 고소/고발장 제출 대리는 불가합니다.')
    expect(LEGAL_TEMPLATES.map((t) => t.name)).toEqual(['내용증명 기본 초안', '고소장 기본 초안'])
    for (const { name, text } of LEGAL_TEMPLATES) for (const part of [name, LEGAL_DISCLAIMER, DRAFT_NOTICE, '[상대방]', '[날짜]', '[사실관계]']) expect(text).toContain(part)
  })

  it('요청한 점검 주제와 기관을 모두 안내한다', () => {
    const text = JSON.stringify(LEGAL_PANELS)
    for (const word of ['1365', '공직자윤리법', '사전 승인과 보안 검토', '사례금', '대성 4편(A·B·C·D)', 'Veo 3.1 Lite', '모사 0건', '워터마크 0건', '상업 이용 약관', '음원·폰트', 'SafeLease', '오늘우주', '범용 비서실', 'privacy.test.ts', 'Workers AI·Gemini', '타임스탬프', '접속 기록', '시효', '대한법률구조공단 132', '국민신문고', '경찰민원']) expect(text).toContain(word)
  })

  it('없어진 항목의 체크는 세지 않는다', () => {
    expect(doneIn(LEGAL_CHECKS, ['duty-contest', 'gone'])).toBe(1)
    expect(doneIn(LEGAL_CHECKS)).toBe(0)
  })

  it.each([
    ['제안서 다듬기', 'contest', ['duty-contest', 'rights-commercial']],
    ['30초 편집', 'media', ['rights-tools', 'rights-likeness', 'rights-watermark', 'rights-commercial', 'rights-sources']],
    ['버그 수정', 'dev', ['privacy-minimum', 'privacy-public', 'privacy-license', 'privacy-external']],
    ['사기 고소장 정리', null, ['dispute-original', 'dispute-capture', 'dispute-access', 'dispute-limit', 'dispute-counsel']],
    ['다음 주 일정 정리', 'schedule', []],
  ] as const)('“%s”(%s)에 관련된 항목만 고른다', (text, division, want) => {
    expect(relatedChecks({ text, division }).map((c) => c.id)).toEqual(want)
  })

  it('‘광고소재’는 고소로 읽지 않고, 법무실이 맡은 지시는 낱말이 없어도 모두 본다', () => {
    expect(relatedChecks({ text: '광고소재 정리', division: null }).some((c) => c.id.startsWith('dispute'))).toBe(false)
    expect(relatedChecks({ text: '검토 부탁', division: 'legal' })).toEqual(LEGAL_CHECKS)
  })
})

describe('#/legal', () => {
  beforeEach(() => {
    location.hash = '#/legal'
  })
  const checks = () => screen.getAllByRole('checkbox').map((el) => el.getAttribute('aria-label'))

  it('제목 바로 아래에 면책 고지를 두고, 그다음에 요약 보고와 네 파트가 온다', () => {
    render(<App />)
    const head = screen.getAllByRole('heading', { level: 2 })[0].parentElement!
    expect(within(head).getByRole('note')).toHaveTextContent(LEGAL_DISCLAIMER)
    expect(head.nextElementSibling).toHaveAccessibleName('법무실장 (직속) 요약 보고')
    expect(checks()).toEqual(LEGAL_CHECKS.map((c) => c.name))
  })

  it('파트를 누르면 그 점검표만 열리고, 체크는 저장되어 보고에 이어지며, 히스토리와 서버 요청은 없다', () => {
    const push = vi.spyOn(history, 'pushState')
    const fetched = mockServer()
    const { unmount } = render(<App />)
    for (const part of LEGAL_DIRECT.parts) {
      fireEvent.click(screen.getByRole('button', { name: part }))
      expect(checks()).toEqual(LEGAL_PANELS[part].checks.map((c) => c.name))
      expect(screen.queryAllByRole('button', { name: /초안 복사$/, hidden: true })).toHaveLength(part === '분쟁·고소·고발 초안' ? 2 : 0)
    }
    fireEvent.click(screen.getByRole('button', { name: '공무원 복무·겸직' }))
    for (const { name } of LEGAL_PANELS['공무원 복무·겸직'].checks) fireEvent.click(screen.getByRole('checkbox', { name }))
    const report = () => screen.getByRole('region', { name: '법무실장 (직속) 요약 보고' })
    expect(report()).toHaveTextContent('법무 점검 4/19 · 공무원 복무 4/4')
    expect(report()).toHaveTextContent('CEO 결재 요청없음')
    fireEvent.click(screen.getByRole('checkbox', { name: LEGAL_CHECKS[0].name }))
    expect(loadState().state.legal).toEqual(LEGAL_CHECKS.slice(1, 4).map((c) => c.id))
    expect(push).not.toHaveBeenCalled()
    expect(fetched).not.toHaveBeenCalled()
    unmount()
    render(<App />)
    expect(screen.getByRole('checkbox', { name: LEGAL_CHECKS[1].name })).toBeChecked()
  })

  it('[복사]는 템플릿 전문을 클립보드에 넣고, 막히면 알린다', async () => {
    const writeText = vi.fn(async (_: string) => {})
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    render(<App />)
    for (const { name, text } of LEGAL_TEMPLATES) {
      fireEvent.click(screen.getByRole('button', { name: `${name} 복사`, hidden: true }))
      await waitFor(() => expect(writeText).toHaveBeenLastCalledWith(text))
      expect(await screen.findByText(new RegExp(`‘${name}’을 복사했습니다`))).toBeVisible()
    }
    writeText.mockRejectedValue(new Error('denied'))
    fireEvent.click(screen.getByRole('button', { name: `${LEGAL_TEMPLATES[0].name} 복사`, hidden: true }))
    expect(await screen.findByText(/복사하지 못했습니다/)).toBeVisible()
  })
})
