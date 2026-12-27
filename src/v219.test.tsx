import { render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { signSession } from '../functions/api/hq'
import { MCP_AIS } from './agents'
import App from './App'
import { AI_STAFF, AI_STAFF_TITLE, DISPATCH, DISPATCH_TITLE } from './dispatch'
import { ANTI_AI_TEAM, CALENDAR_TEAM, LAW10, QA_DIRECT } from './data'
import { LISTEN_BADGE, QA_GATES, QA_QUEUE } from './qa'
import { TOKEN, jar, mockServer } from './test-session'
import { LIVE_PREF } from './useLive'

const at = '2026-12-27T05:00:00.000Z'
const open = (tab = 'overview') => {
  location.hash = `#/${tab}`
  return render(<App />)
}
async function openSigned(tab = 'overview') {
  jar.cookie = `hq_session=${(await signSession(TOKEN, Date.now())).value}`
  return open(tab)
}
const live = () => within(screen.getByRole('region', { name: '실시간 현황' }))
const mcpList = () => live().getByRole('list', { name: 'MCP 비서 AI' })
afterEach(() => vi.unstubAllGlobals())

function liveServer(agents: { id: string; seen: string | null }[]) {
  localStorage.setItem(LIVE_PREF, '1')
  return mockServer(
    async (url) => {
      if (url === '/api/live') return Response.json({ rev: 0, items: [], at, events: [], agents, checks: [], acting: null })
      return Response.json({ configured: true, commands: [] })
    },
    undefined,
    (url) => Response.json(url.startsWith('/api/push/') ? { configured: true, count: 0 } : { configured: true, commands: [] }),
  )
}

describe('v2.19.0 OAuth 2.1 + PKCE 안내', () => {
  it('어사이드·GPT 닷츠 설명에 OAuth 2.1 + PKCE 지원을 적고, 백틱은 없으며 안전 권한 문구를 지킨다', () => {
    expect(MCP_AIS.map((a) => a.id)).toEqual(['aside', 'dots'])
    for (const ai of MCP_AIS) {
      expect(ai.note).toContain('OAuth 2.1 + PKCE')
      expect(ai.note).not.toContain('`')
    }
    expect(MCP_AIS[0].note).toContain('Custom MCP(HTTP Header Authorization: Bearer <토큰>) 즉시 지원')
    expect(MCP_AIS[1].note).toContain('OAuth 2.1 + PKCE 지원')
    expect(MCP_AIS[1].note).toContain('결제·전화·발송·삭제 권한 없음')
    expect(MCP_AIS[1].note).not.toContain('별도 인증')
    expect(MCP_AIS[1].note).not.toContain('이 버전에는 없음')
  })

  it('AI 연결 카드: 연결 기록이 없으면 여전히 연동 준비됨 (미연결)이고 OAuth 2.1 + PKCE 지원 배지와 두 인증 절차를 보여 준다', async () => {
    liveServer([{ id: 'pickle', seen: at }])
    await openSigned()
    const cards = await screen.findByRole('list', { name: 'MCP 비서 AI' })
    const rows = cards.querySelectorAll(':scope > li')
    expect(rows).toHaveLength(2)
    for (const row of rows) {
      expect(row).toHaveTextContent('연동 준비됨 (미연결)')
      expect(row).not.toHaveTextContent('MCP 연결됨')
      expect(row).toHaveTextContent('OAuth 2.1 + PKCE 지원')
      expect(row).toHaveTextContent('OAuth 2.1 + PKCE면 인증을 OAuth로 두고 브라우저 승인 화면에서 대표 승인')
      expect(row).toHaveTextContent('Authorization: Bearer <MCP 키>')
      expect(row).toHaveTextContent('삭제·결제·발송·전화 도구는 없습니다')
    }
    expect(mcpList().textContent).not.toContain('`')
  })

  it('실제로 접속 기록(seen)이 생긴 AI만 MCP 연결됨으로 바뀐다', async () => {
    liveServer([{ id: 'pickle', seen: at }, { id: 'dots', seen: at }])
    await openSigned()
    const cards = await screen.findByRole('list', { name: 'MCP 비서 AI' })
    const rows = [...cards.querySelectorAll(':scope > li')]
    expect(rows[0]).toHaveTextContent('연동 준비됨 (미연결)')
    expect(rows[0]).not.toHaveTextContent('MCP 연결됨')
    expect(rows[1]).toHaveTextContent('GPT 닷츠 (ChatGPT Dots) MCP 연결됨')
    expect(rows[1]).not.toHaveTextContent('연동 준비됨 (미연결)')
  })

  it('권한대행 설정의 비서 AI 5종 연동 현황에도 OAuth 안내가 그대로 보이고 연결 전에는 연결됨이라고 하지 않는다', async () => {
    liveServer([{ id: 'pickle', seen: at }])
    await openSigned()
    const group = screen.getByRole('group', { name: '비서 AI 5종 연동 현황' })
    expect(group).toHaveTextContent('OAuth 2.1 + PKCE')
    expect(group).not.toHaveTextContent('연결됨')
  })
})

describe('v2.19.0 검수실 탈AI 게이트·제10조·부별 전담 AI', () => {
  const CELL = 'Cell-Scientist v3 폴리싱'
  const DAESUNG = '대성 AI 광고 4편 (D v2 · C v1 · A v4 · B v3)'
  const YUNCHO = '《윤초》 v2 1차'

  it('검수실 게이트는 다섯이고 넷째가 탈AI·자연스러움 게이트(제10조)다. 실측 항목 모두에 그 근거가 있고, 영상·음성 항목에만 청취 확인 표시가 있다', () => {
    expect(QA_GATES.map((g) => [g.id, g.name])).toEqual([
      ['rule', '규정·금지어 0건'],
      ['facts', '수치·출처·테스트 통과'],
      ['look', '화면·워터마크·양식 육안 확인'],
      ['anti', '탈AI·자연스러움 기준 통과(제10조)'],
      ['ceo', '제출/배포 전 CEO 선승인 확인'],
    ])
    expect(QA_DIRECT.parts).toEqual(['규정·금지어', '수치·출처·테스트', '화면·워터마크·양식', '탈AI·자연스러움', 'CEO 선승인'])
    expect(QA_DIRECT.parts).toHaveLength(QA_GATES.length)
    expect(QA_DIRECT.role).toContain('다섯 게이트')
    expect(QA_DIRECT.role).toContain(ANTI_AI_TEAM.name)
    for (const item of QA_QUEUE.filter((i) => i.proof)) expect([item.id, item.proof!.anti[0]]).toEqual([item.id, 'wait'])
    expect(QA_QUEUE.filter((i) => i.listen).map((i) => i.id)).toEqual(['daesung-ad', 'yuncho-v2'])
    expect(LISTEN_BADGE).toBe('청취 확인 필요')
    expect(ANTI_AI_TEAM).toEqual({ unit: 'qa', name: '탈AI·자연스러움 검수팀', reason: '독립 직속 검수실 소속 — 제작 부 셀프 통과 불가' })
  })

  it('검수실 화면: 다섯 게이트를 보여 주고, 영상·음성 검수 항목에 청취 확인 필요 배지를 붙이며 산하 탈AI·자연스러움 검수팀을 적는다', () => {
    open('qa')
    const card = (name: string) => within(screen.getByRole('article', { name }))
    expect(card(DAESUNG).getByText('청취 확인 필요')).toBeVisible()
    expect(card(YUNCHO).getByText('청취 확인 필요')).toBeVisible()
    expect(card(CELL).queryByText('청취 확인 필요')).toBeNull()
    expect(card(CELL).getByText(/^검수 게이트/)).toHaveTextContent('검수 게이트 3/5')
    expect(card(CELL).getByText(QA_GATES[3].name)).toBeVisible()
    expect(screen.getByRole('heading', { level: 2, name: '검수실' }).parentElement).toHaveTextContent('산하 탈AI·자연스러움 검수팀')
    expect(screen.getByText(/④ 탈AI·자연스러움 게이트는 검수실 산하 탈AI·자연스러움 검수팀이 제작 부와 따로 판정합니다/)).toBeVisible()
  })

  it('헌법·SOP에 제10조 탈AI(자연스러운 완성도) 의무 기준이 네 갈래(음성·영상·디자인·독립 반려 게이트)로 보인다', () => {
    expect(LAW10.no).toBe(10)
    open('charter')
    const law = screen.getByRole('listitem', { name: '제10조 탈AI(자연스러운 완성도) 의무 기준' })
    for (const part of [
      '탈AI(자연스러운 완성도) 의무 기준',
      '검수실 산하 탈AI·자연스러움 검수팀 강제 게이트',
      '① 음성(TTS·내레이션) 기준',
      '한 호흡 15~22자',
      '0.3~0.6초 자연스러운 쉼·강세 조절',
      '"안녕하세요, 오늘은 ~에 대해 알아보겠습니다" 식 AI 상투 오프닝',
      '청취 확인 필요',
      '② 영상·편집·모션 기준',
      '오프닝 훅 3초',
      '2.5~5초 컷 리듬',
      '컷 전환 없이 8초 이상 늘어짐',
      '③ 디자인·타이포그래피 기준',
      '2~3색 절제 팔레트',
      '1~2글자 고립',
      '④ 독립 반려 게이트',
      'AI 티 지적 항목이 1개라도 남으면 반려·재작업합니다.',
    ]) expect(law).toHaveTextContent(part)
    for (const heading of ['① 음성(TTS·내레이션) 기준', '② 영상·편집·모션 기준', '③ 디자인·타이포그래피 기준', '④ 독립 반려 게이트']) {
      expect(within(law).getByRole('heading', { level: 4, name: heading })).toBeVisible()
    }
    expect(law).toHaveTextContent('금지')
    expect(law).toHaveTextContent('필수')
  })

  it('조직도·업무 분배표: 검수실 산하 탈AI·자연스러움 검수팀과 일정관리부 산하 캘린더 통합팀(Google·NAVER·TimeTree 3중 통합)을 적는다', () => {
    open('org')
    const tree = screen.getByRole('list', { name: '전사 조직도' })
    expect(within(tree).getByRole('link', { name: '검수실, 화면 열기' }).parentElement).toHaveTextContent('예하 탈AI·자연스러움 검수팀')
    expect(within(tree).getByRole('link', { name: '일정관리부, 화면 열기' }).parentElement).toHaveTextContent('예하 캘린더 통합팀')
    const dispatch = screen.getByRole('table', { name: DISPATCH_TITLE })
    expect(dispatch).toHaveTextContent('검수실 (탈AI·자연스러움 검수팀)')
    expect(dispatch).toHaveTextContent('5대 게이트 · 탈AI·자연스러움 검수팀 독립 검수(제10조)')
    expect(dispatch).toHaveTextContent('일정관리부 (산하 캘린더 통합팀 · 대외협력·예약팀)')
    expect(dispatch).toHaveTextContent('Google·NAVER·TimeTree(Wonderful 3) 3중 캘린더 통합')
    expect(DISPATCH.find((d) => d.unit === 'qa')!.owner).toBe('검수실 (탈AI·자연스러움 검수팀)')
    expect(CALENDAR_TEAM.name).toBe('캘린더 통합팀')
  })

  it('부별 전담 AI 배치 현황: 일곱 부·실의 담당 AI와 0원 기준 실제 연결·준비 상태를 정직하게 나눠 적는다', () => {
    expect(AI_STAFF).toHaveLength(7)
    const first = open('org')
    const staff = screen.getByRole('region', { name: AI_STAFF_TITLE })
    const rows = [...staff.querySelectorAll('tbody tr')].map((tr) => [...tr.querySelectorAll('th, td')].map((c) => c.textContent).join(' | '))
    expect(rows).toEqual([
      '개발부 | Claude Code | 코딩·PR 전담 | 가동 · 클라우드 세션 (월정액)',
      '정보부 | Claude + Gemini(무료 티어) · RSS · Workers AI | 공개 출처 한정 조사·요약 | Workers AI 무료 바인딩 가동 · Gemini는 무료 키 연결 시',
      '영상·미디어부 | Google Flow + 내장 AI + ffmpeg | 클립·음성 생성 + 코드 기반 편집·렌더 | 수동 생성 · 자동 API 아님 (Google Flow 일 무료 50크레딧)',
      '일정 · 실익 · 커리어부 | 피클 | 메일·캘린더(Google·NAVER·TimeTree)·Drive 직접 접근 | 실시간 자동 연동 · TimeTree(Wonderful 3) 웹 세션 연동',
      '보안실 · 법무실 | 클로드 듀엣 | 코드·약관·리스크 감사 | 수동 연결 코드 · 연결 시에만 동작',
      '검수실 (탈AI·자연스러움 검수팀 포함) | GPT 닷츠 · 어사이드 · 뮤즈 | 만든 AI와 다른 뇌의 교차 검수 | 준비됨(미연결) · 실제 접속 기록(seen)이 있을 때만 연결됨',
      '비용관리부 | Cloudflare Workers AI | 0원 집계·브리핑 보조 | 무료 바인딩 · 24시간 상주 배치 없이 브리핑·요청 때 집계',
    ])
    // 헌법·SOP 화면에도 같은 두 표가 함께 보인다.
    first.unmount()
    open('charter')
    expect(screen.getByRole('region', { name: AI_STAFF_TITLE })).toBeVisible()
  })

  it('일정관리부 화면: 산하 캘린더 통합팀과 Google · NAVER · TimeTree(Wonderful 3) 3중 통합을 머리말에 적는다', () => {
    open('schedule')
    const head = screen.getByRole('heading', { level: 2, name: '일정관리부' }).parentElement!
    expect(head).toHaveTextContent('산하 캘린더 통합팀')
    expect(head).toHaveTextContent('Google · NAVER · TimeTree(Wonderful 3) 3중 통합')
    expect(head).toHaveTextContent('Google·NAVER·TimeTree(Wonderful 3) 3중 캘린더를 통합해 일정과 교대근무 충돌을 살피고 마감을 알립니다 (산하 캘린더 통합팀 · 대외협력·예약팀 · 건강관리팀)')
    expect(head).toHaveTextContent('산하 건강관리팀')
  })
})
