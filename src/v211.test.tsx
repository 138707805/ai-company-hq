import { PERSONAL, savePersonal } from './test-personal'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import AutoTriage from './AutoTriage'
import { OVERALL, rangeText } from './award'
import { classify, screenCommand } from './commands'
import { APPS_CHECKED, DIRECTS, DIVISIONS, MARKETING, UNITS } from './data'
import { CRITERIA, ORGS, STATES, VERDICTS, basisOf, kpiOf, kpiText } from './diagnosis'
import { CONSOLES, COST, INCIDENT_DRAFT, MEASURED, SECURITY_DONE, SECURITY_LEFT, reportOf, unitMetrics } from './ops'
import { FEEDS_OF } from './parts'
import { QA_HISTORY } from './qa'
import { SIGNED_OUT, type Kv } from './kv'
import { DEFAULTS } from './storage'
import { mockServer } from './test-session'
import { answerable, blockedNote, danger, draftNote, triageLine } from './triage'

const now = Date.parse('2026-12-26T23:40:00+09:00')
const open = (tab: string) => {
  location.hash = `#/${tab}`
  return render(<App />)
}
const region = (name: string) => screen.getByRole('region', { name })
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }))

beforeEach(() => void vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'], now }))
afterEach(() => void vi.restoreAllMocks())

describe('2.11의 자료', () => {
  it('부는 여덟, 조직은 열하나이고 실익관리부가 맨 끝이다', () => {
    expect([DIVISIONS.length, UNITS.length, DIVISIONS.at(-1)!.id]).toEqual([8, 11, 'benefits'])
    expect(DIVISIONS.at(-1)).toMatchObject({ name: '실익관리부', leader: '실익관리부장', short: '실익' })
    expect(unitMetrics(DEFAULTS, now).benefits).toEqual({ text: '만료 혜택 2·지원금 0', waiting: 0 })
    expect(reportOf('benefits', DEFAULTS, now).map((l) => l.text)[0]).toBe('만료가 정해진 무료 혜택 2건(Console 크레딧 D-9·Fable 초기화 D-73) · 지원금·학비감면 0건')
  })

  it('실측값과 검수 이력은 새로 잰 날을 기준으로 하고, 남은 조치는 그대로다', () => {
    expect([MEASURED, APPS_CHECKED, COST.claude.week]).toEqual(['2026-12-27', '2026-12-27', 27])
    expect(QA_HISTORY[5]).toMatchObject({ id: 'ceo-hq-v2.10.0', verdict: 'pass', tests: '단위 928/928 · E2E 291/291 · 라이브 13/13', at: '2026-12-26 23:21' })
    expect([SECURITY_DONE.length, SECURITY_LEFT.length]).toEqual([6, 2])
  })

  it('혜택 낱말은 실익관리부로 가지만, 앞선 담당의 낱말은 빼앗지 않는다', () => {
    for (const text of ['카드 포인트 확인', '쿠폰 정리', '멤버십 알아봐 줘']) expect(classify(text), text).toBe('benefits')
    expect(classify('공모전 상금 알려 줘')).toBe('contest')
    expect(screenCommand('실익관리부 열기')).toEqual({ go: { tab: 'benefits' } })
    expect(screenCommand('조직 진단 열기')).toEqual({ go: { tab: 'diagnosis' } })
    expect(screenCommand('조직도 열기')).toEqual({ go: { tab: 'org' } })
  })

  it('예전 이름은 코드, 테스트, README 어디에도 없다', () => {
    const files = import.meta.glob<string>(['/src/**/*', '/functions/**/*', '/e2e/**/*', '/README.md', '/index.html'], { query: '?raw', import: 'default', eager: true })
    const old = ['권한대행', '보드'].join(' ') // 그대로 적으면 이 파일이 걸린다.
    expect(Object.entries(files).filter(([, text]) => text.includes(old) || text.includes(['CEO', 'HQ'].join(' '))).map(([path]) => path)).toEqual([])
  })
})

describe('실익관리부', () => {
  it('만료 임박 혜택, 지원금, 상금 비교를 기준일과 함께 적고, 모르는 것은 미확인으로 둔다', () => {
    savePersonal()
    open('benefits')
    expect(screen.getByRole('heading', { level: 2, name: '실익관리부' }).parentElement).toHaveTextContent('2026-12-27 기준')
    const perks = region('만료 임박 무료 혜택·초기화권·크레딧')
    for (const text of ['$19.84', '2027-01-04 19:36 KST', 'D-9', 'Fable 초기화', '2027-03-09 16:59 KST', '27%', '50크레딧', '10,000뉴런', '1,000쓰기', 'Gemini API 무료 티어', '이미 소멸', '04:10 자동 실행 예약은 아직 등록되지 않았습니다']) expect(perks, text).toHaveTextContent(text)
    const grants = region('지원금·학비감면')
    for (const text of PERSONAL.grants.map((g) => g.name)) expect(grants, text).toHaveTextContent(text)
    const prizes = region('무료 공모전 상금·수상 기대값 비교')
    for (const text of [rangeText(OVERALL.odds), '공식 확률 아님', '확인 필요', '3,000만 원', '300만 원']) expect(prizes, text).toHaveTextContent(text)
    for (const name of ['할인·쿠폰·적립/포인트', '멤버십 혜택']) expect(region(name)).toHaveTextContent(/점검 필요.*미확인/)
  })

  it('마케팅팀은 예비·휴면으로 적고, 파트를 누르면 그 구역만 남는다', () => {
    open('benefits')
    press('마케팅팀 (예비)')
    expect(screen.getAllByRole('article').map((a) => a.getAttribute('aria-label'))).toEqual([MARKETING.name])
    const team = screen.getByRole('article', { name: MARKETING.name })
    for (const text of ['예비 · 휴면', '수익·영업·판매', '실전 가동', '영상·미디어부']) expect(team, text).toHaveTextContent(text)
    expect(screen.queryByRole('region', { name: '지원금·학비감면' })).toBeNull()
  })

  it('조직도에서는 실익관리부 칸 안의 한 줄일 뿐, 아홉 번째 칸이 아니다', () => {
    open('org')
    const cells = [...document.querySelectorAll('.branches .node')]
    expect(cells).toHaveLength(8)
    expect(cells.filter((n) => n.textContent!.includes('마케팅팀')).map((n) => n.querySelector('b')!.textContent)).toEqual(['실익관리부'])
    expect(cells[7]).toHaveTextContent('마케팅팀 (예비 · 휴면)')
    expect(cells[7]).toHaveTextContent('무료 증정·할인·쿠폰·청년/안양시/지원 혜택 자동 추적')
  })
})

describe('조직진단', () => {
  it('직속 셋과 부 여덟을 모두 자체 기준으로 계산한다', () => {
    expect(ORGS.map((o) => o.id)).toEqual([...DIRECTS, ...DIVISIONS].map((d) => d.id))
    for (const o of ORGS) {
      const { output, auto, verified, fresh, minus } = o.parts
      expect(STATES, o.name).toContain(o.state)
      expect(VERDICTS, o.name).toContain(o.verdict)
      expect([output <= 40, auto <= 30, verified <= 20, fresh <= 10], o.name).toEqual([true, true, true, true])
      expect(o.score, o.name).toBe(Math.max(0, output + auto + verified + fresh - minus))
      expect(o.score).toBeGreaterThanOrEqual(0)
      expect(o.score).toBeLessThanOrEqual(100)
      expect(o.verdict, o.name).toBe(o.score >= 75 ? '유지' : o.score >= 40 ? '보강' : '통폐합 후보')
      expect(o.why.length, o.name).toBeGreaterThan(10)
      expect(basisOf(o)).toMatch(new RegExp(`= ${o.score}점$`))
    }
    expect(CRITERIA.map(([name]) => name)).toEqual(['산출물 40', '자동화 30', '검증·검수 20', '최신성·사용 10', '감점', '상태', '권고'])
  })

  it('나쁜 근거를 숨기지 않는다', () => {
    const org = (id: string) => ORGS.find((o) => o.id === id)!
    expect(org('legal')).toMatchObject({ state: '점검 필요', verdict: '통폐합 후보', minus: ['점검 0/19'] })
    expect(org('intel')).toMatchObject({ state: '반자동', verdict: '보강', minus: [expect.stringContaining('미연결'), expect.any(String)] })
    expect(org('security').minus.join()).toContain('Dependabot 31개 저장소 꺼짐')
    expect(org('benefits')).toMatchObject({ state: '반자동', verdict: '통폐합 후보' })
  })

  it('화면은 열한 장의 카드와 자료에서 센 KPI를 보여 주고, 마케팅팀은 세지 않는다', () => {
    const count = (of: (o: (typeof ORGS)[number]) => boolean) => ORGS.filter(of).length
    const text = `실전 ${count((o) => o.state === '실전 가동')} · 반자동 ${count((o) => o.state === '반자동')} · 보강/주의 ${count((o) => o.verdict !== '유지')}`
    expect(kpiText(kpiOf(ORGS))).toBe(text)
    open('diagnosis')
    expect(screen.getByText(text)).toBeVisible()
    const cards = screen.getAllByRole('article')
    expect(cards.map((c) => c.getAttribute('aria-label'))).toEqual(ORGS.map((o) => `${o.name} 진단`))
    for (const [i, o] of ORGS.entries()) {
      for (const part of [o.state, `권고 ${o.verdict}`, `${o.score}점`, o.why, ...o.outputs]) expect(cards[i], o.name).toHaveTextContent(part)
      expect(within(cards[i]).getByRole('progressbar', { name: `${o.name} 기여 점수 진행률` })).toHaveAttribute('aria-valuenow', String(o.score))
    }
    expect(cards.filter((c) => c.textContent!.includes('마케팅팀'))).toEqual([cards.at(-1)])
    expect(cards.at(-1)).toHaveTextContent('마케팅팀 (예비 · 휴면), 상태 휴면·예비, 사유: 겸직 안전선')
  })

  it.each(['org', 'overview'])('#/%s에서 한 번에 연다', (tab) => {
    open(tab)
    expect(screen.getByRole('link', { name: '조직진단 보기' })).toHaveAttribute('href', '#/diagnosis')
  })
})

describe('정보부의 팀', () => {
  it('피드 네 묶음을 빠짐없이 나누고, 다루지 않는 것을 적는다', () => {
    expect(FEEDS_OF).toEqual({ 'OSINT팀': ['world', 'space', 'ai'], 'GEOINT·IMINT팀': ['space'], '재난정보팀': ['space'], '사이버방어팀': ['cyber'] })
    open('intel')
    const teams = region('예하 4팀')
    expect(within(teams).getAllByRole('article')).toHaveLength(4)
    for (const text of ['100% 공개 출처만', '방어 한정', '비공개·기밀 자료', '선제 공격·역공격', '다루지 않습니다', '분쟁·위기징후 브리프', '방어 대응 체크리스트', 'CVE/NVD', 'KISA/CISA']) expect(teams, text).toHaveTextContent(text)
  })
})

describe('보안실', () => {
  it('관리자 콘솔 일곱 곳은 새 탭 링크와 손으로 적은 상태뿐이고, 화면을 열어도 부르지 않는다', () => {
    const fetched = mockServer()
    open('security')
    const hub = region('관리자 콘솔 직행 허브')
    expect(hub).toHaveTextContent('보안상 관리자 계정은 각 서비스 공식 페이지에서 직접 본인 인증으로 제어합니다. 조회·점검·PR/패치 실행은 명령창으로 피클에 맡기세요.')
    expect(CONSOLES.map((c) => c.status)).toEqual(['웹훅 등록 완료 · Dependabot 확인 필요', 'Workers Free · Pages/D1/KV 정상', '점검 권장', '크레딧 $19.84 (1/4 만료)', 'stock-ai 오류 로그 확인', 'STS 임시 키 공지 확인 · No-IP 0원 방치', '온라인'])
    const cards = within(hub).getAllByRole('article')
    expect(cards).toHaveLength(7)
    for (const [i, c] of CONSOLES.entries()) for (const text of [c.name, c.status, c.check]) expect(cards[i]).toHaveTextContent(text)
    const links = within(hub).getAllByRole('link')
    expect(links.map((a) => a.getAttribute('href'))).toEqual([
      'https://github.com/138707805/ai-company-hq/settings/hooks', 'https://github.com/settings/security', 'https://dash.cloudflare.com/', 'https://myaccount.google.com/security',
      'https://console.anthropic.com/', 'https://dashboard.render.com/', 'https://console.ncloud.com/', 'https://my.noip.com/', 'https://remotedesktop.google.com/access',
    ])
    for (const a of links) expect([a.getAttribute('target'), a.getAttribute('rel')]).toEqual(['_blank', 'noopener noreferrer'])
    expect(hub.querySelector('input, form')).toBeNull()
    expect(fetched).not.toHaveBeenCalled()
  })

  it('침해 징후 대응 보조는 보존·교체·신고 순서와 하지 않을 일을 적고, 초안은 복사만 한다', async () => {
    const fetched = mockServer()
    const writeText = vi.fn(async () => {})
    vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { clipboard: { writeText } }))
    open('security')
    const view = region('침해 징후 대응 보조')
    for (const text of ['증거 로그 보존', '차단·키 교체', '정식 신고용 타임라인 초안', '118', '182', '법무실', '선제 공격·역공격', '공개 채널에 올리지 않습니다', '퍼뜨리지 않습니다']) expect(view, text).toHaveTextContent(text)
    expect(within(view).getByRole('link', { name: '법무실 화면 열기' })).toHaveAttribute('href', '#/legal')
    const before = { ...localStorage }
    press('타임라인 초안 복사')
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(INCIDENT_DRAFT))
    expect({ ...localStorage }).toEqual(before)
    expect(fetched).not.toHaveBeenCalled()
    vi.unstubAllGlobals()
  })
})

describe('서버 자동 대행의 규칙', () => {
  it.each([
    ['돈', ['결제', '구매', '주문', '입금', '송금', '환불', '유료', '카드', '구독', '충전', '지출', '납부', '이체', '가격', '요금', '크레딧']],
    ['전화', ['전화', '통화', '발신', '콜백', '문자 보내기']],
    ['소속기관 승인', ['승인', '결재', '겸직', '소속기관', '복무', '공무원', '상사']],
    ['삭제', ['삭제', '지우기', '폐기', '탈퇴', '취소', '해지']],
    ['최종 제출', ['제출', '출품', '접수', '응모', '지원서', '업로드']],
    ['외부 발송', ['발송', '전송', '보내기', '메일', '회신', '답장', '게시', '공유', '초대', 'DM']],
    ['개인정보', ['생년', '주민', '주소', '계좌', '비밀번호', '토큰', 'API 키', '여권', '신분증', '실명']],
  ])('%s 낱말은 하나도 빠짐없이 막는다', (category, words) => {
    for (const word of words) {
      expect(danger(`목록에서 ${word} 요약`), word).toContain(`${category}(`)
      expect(answerable(`목록에서 ${word} 요약`), word).toBe(false)
    }
  })

  it('띄어쓰기, 기호, 전각 글자로 돌려 써도 막고, 메일과 긴 번호는 낱말이 없어도 막는다', () => {
    for (const text of ['결 제 해줘 요약', '결-제 내역 정리', '파일을 지워 줘', '자료를 보낼 목록 정리', 'ＤＭ 문구 초안']) expect(danger(text), text).toBeTruthy()
    for (const text of [`${['a', 'example.com'].join('@')} 확인`, `${['010', '1234', '5678'].join('-')} 확인`, `${'12'.repeat(6)} 조회`]) expect(danger(text)).toBe('개인정보(메일·번호 모양)')
  })

  it('조회·정리·초안·요약만 통과시키고, 실제로 고치는 일은 맡기지 않는다', () => {
    for (const text of ['이번 주 마감 정리', '오늘 소식 요약해 줘', '회의 안건 초안', '다음 일정 언제야?']) expect([danger(text), answerable(text)], text).toEqual([undefined, true])
    for (const text of ['버그 고쳐 줘', '배포 계획을 실행해 줘', '안녕']) expect([danger(text), answerable(text)], text).toEqual([undefined, false])
  })

  it('메모는 머리말까지 200자 안이고, 결과 한 줄은 수를 그대로 적는다', () => {
    for (const by of ['workers-ai', 'gemini'] as const) expect(draftNote(by, '가'.repeat(500)).note).toHaveLength(200)
    expect(draftNote('workers-ai', '짧은 초안')).toEqual({ note: '서버 자동 대행 초안 (Workers AI · 0원): 짧은 초안', draft: '짧은 초안' })
    expect(blockedNote('돈(결제)')).toBe('서버 자동 대행 차단: 돈(결제) · 대표 승인 필요')
    expect(triageLine({ pending: 0, counts: { blocked: 0, drafted: 0, failed: 0 } })).toBe('서버 자동 대행: 대기 0건 · 차단 0 · 초안 0')
    expect(triageLine({ pending: 5, counts: { blocked: 1, drafted: 2, failed: 1 } })).toBe('서버 자동 대행: 대기 5건 · 차단 1 · 초안 2 · 대기 유지 4(AI 실패 1)')
    expect(triageLine({})).toBe('서버 자동 대행: 대기 0건 · 차단 0 · 초안 0')
  })
})

describe('서버 자동 대행의 화면', () => {
  const mount = (kv: Kv) => {
    const [setKv, announce] = [vi.fn(), vi.fn()]
    render(<AutoTriage kv={kv} setKv={setKv} announce={announce} />)
    return { setKv, announce, button: screen.getByRole('button', { name: '서버 자동 대행 1회 실행' }), box: screen.getByRole('group', { name: '서버 자동 대행' }) }
  }
  const respond = (body: object, status = 200) => vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json(body, { status }))

  it('개요의 권한대행 설정, 실시간 현황, 자가 진단에 두고, 화면을 열 때는 부르지 않는다', () => {
    const fetched = mockServer()
    open('overview')
    for (const group of screen.getAllByRole('group', { name: '서버 자동 대행' })) {
      expect(group).toHaveTextContent('대기')
      const button = within(group).getByRole('button')
      expect(button).toBeDisabled()
      expect(button).toHaveAccessibleDescription(/보안실에서 로그인하면/)
    }
    expect(screen.getAllByRole('group', { name: '서버 자동 대행' })).toHaveLength(3)
    expect(within(region('권한대행 설정')).getByRole('group', { name: '서버 자동 대행' })).toBeVisible()
    expect(fetched).not.toHaveBeenCalled()
  })

  it('누르면 force: true로 한 번 부르고 결과를 한 줄로 알린다', async () => {
    const fetched = respond({ configured: true, ok: true, pending: 0, counts: { blocked: 0, drafted: 0, failed: 0 } })
    const { button, box, announce, setKv } = mount({ connected: true, token: '', session: true })
    expect(box).toHaveTextContent('준비')
    fireEvent.click(button)
    fireEvent.click(button) // 도는 동안 다시 눌러도 한 번이다.
    await waitFor(() => expect(announce).toHaveBeenCalledWith('서버 자동 대행: 대기 0건 · 차단 0 · 초안 0', false))
    expect(fetched).toHaveBeenCalledOnce()
    const [url, init] = fetched.mock.calls[0]
    expect([url, init?.method, init?.body]).toEqual(['/api/agent/auto-triage', 'POST', '{"force":true}'])
    expect(init?.headers).toEqual({ 'Content-Type': 'application/json' }) // 토큰 없이 로그인 쿠키로 부른다.
    expect(setKv).toHaveBeenCalledWith({ connected: true })
  })

  it.each([
    ['401이면 로그인하라고 알리고 로그인 표시까지 푼다', { error: 'unauthorized' }, 401, /^로그인이 필요합니다/, SIGNED_OUT],
    ['KV가 없으면 로컬 모드라고 알리고 연결을 푼다', { configured: false }, 200, /^KV가 연결되지 않아/, { connected: false }],
    ['서버가 받지 않으면 사유만 알린다', { error: 'kv_failed' }, 503, /503/, {}],
  ])('%s', async (_, body, status, message, change) => {
    respond(body, status)
    const { button, announce, setKv } = mount({ connected: true, token: '', session: true })
    fireEvent.click(button)
    await waitFor(() => expect(announce).toHaveBeenCalledWith(expect.stringMatching(message), true))
    expect(setKv.mock.calls).toEqual([[change]])
  })
})
