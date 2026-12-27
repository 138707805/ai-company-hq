import { describe, expect, it } from 'vitest'
import { addCommand, assign, classify, copyText, divisionName, removeCommand, screenCommand, toggleCommand, type Command } from './commands'
import { UNITS } from './data'
import { DISPATCH } from './dispatch'
import { hashOf } from './history'

const run = (text: string) => {
  const command = screenCommand(text)
  return command && ('theme' in command ? command.theme : hashOf(command.go.tab, command.go))
}

describe('화면 명령', () => {
  it.each([
    ['프로젝트 열어', '#/projects'],
    ['공모전 보여줘', '#/contests'],
    ['영상 탭', '#/media'],
    ['헌법', '#/charter'],
    ['개요', '#/overview'],
    ['조직도', '#/org'],
    ['조직도 크게 보기', '#/org'],
    ['정보본부', '#/intel'],
    ['보안실', '#/security'],
    ['검수실', '#/qa'],
    ['검수실 열어줘', '#/qa'],
    ['법무실', '#/legal'],
    ['법무 열어줘', '#/legal'],
    ['법무실 직속 화면 보여줘', '#/legal'],
    ['정보보안센터', '#/security'],
    ['일정관리본부', '#/schedule'],
    ['일정', '#/schedule'],
    ['비용관리본부', '#/costs'],
    ['업무 분배', '#/org'],
    ['업무 분배표', '#/org'],
    ['전 부서 업무 분배표 보여줘', '#/org'],
    ['비용', '#/costs'],
    ['개발본부', '#/projects?division=dev'],
    ['커리어·학습본부', '#/career'],
    ['커리어본부', '#/career'],
    ['학습본부', '#/career'],
    ['공모전·전략본부', '#/contests'],
    ['영상·미디어본부', '#/media'],
    ['미디어본부', '#/media'],
    ['영상제작본부', '#/media'],
    ['승인 대기', '#/projects?status=review'],
    ['가동 중', '#/projects?status=active'],
    ['완료', '#/projects?status=done'],
    ['마감', '#/contests'],
    ['다크모드', 'dark'],
    ['라이트모드', 'light'],
  ])('“%s” → %s', (text, want) => expect(run(text)).toBe(want))

  it.each([
    ['보안센터', '#/security'],
    ['검수팀', '#/qa'],
    ['검수팀 열어줘', '#/qa'],
    ['법무팀', '#/legal'],
    ['정보센터', '#/intel'],
    ['영상제작본부', '#/media'],
    ['영상·미디어제작본부', '#/media'],
    ['미디어본부', '#/media'],
    ['토큰·API 비용관리본부', '#/costs'],
  ])('2.11까지의 이름 “%s”도 %s로 간다', (text, want) => expect(run(text)).toBe(want))

  it.each([
    ['프로젝트 화면 열어줘', '#/projects'],
    ['프로젝트 좀 보여 주시겠어요?', '#/projects'],
    ['열어줘, 프로젝트!', '#/projects'],
    ['  프 로 젝 트   열 어 줘 . ', '#/projects'],
    ['프로젝트 화면으로 바꿔줘', '#/projects'],
    ['공모전 탭으로 이동해 주세요', '#/contests'],
    ['D-7 이내 마감 보여줘', '#/contests'],
    ['공모전 마감 보여줘', '#/contests'],
    ['개요로 돌아가 줘', '#/overview'],
    ['헌법·SOP 페이지를 띄워 줘', '#/charter'],
    ['정보 센터 화면 보여줘', '#/intel'],
    ['보안 센터로 이동해 주세요', '#/security'],
    ['보안 탭 열어줘', '#/security'],
    ['일정 관리 본부 화면 보여줘', '#/schedule'],
    ['토큰 API 비용관리본부 열어줘', '#/costs'],
    ['정보 보안 센터 열어봐', '#/security'],
    ['검수·승인 대기 목록 보여줘', '#/projects?status=review'],
    ['가동 중인 프로젝트만 보여줘', '#/projects?status=active'],
    ['개발본부 완료된 프로젝트 보여줘요', '#/projects?status=done&division=dev'],
    ['다크 모드로 바꿔', 'dark'],
    ['화면을 다크 모드로 바꿔 주세요.', 'dark'],
    ['바꿔줘 라이트 모드로', 'light'],
    ['라이트 테마 켜줘', 'light'],
  ])('변형 “%s” → %s', (text, want) => expect(run(text)).toBe(want))

  it.each([
    '공모전 마감 좀 봐줘', '프로젝트 보고해줘', '프로젝트 정리해줘', '영상 만들어줘', '헌법 바꿔줘', '프로젝트 승인해줘', '마감 확인',
    'IRONFRONT 프로젝트 완료', '다크모드 버그 고쳐줘', '다크모드 라이트모드', '프로젝트랑 공모전 열어줘', '공모전 완료', '정보본부 보안실 열어줘', '보안실 완료', '법무 검토해줘', '검수실 법무실 열어줘', '보안 점검해줘', '일정 정리해줘', '일정 추가해줘', '커리어 상담해줘', '토큰 API 비용관리본부 완료된 프로젝트 보여줘', '가동 중 완료', '화면', '열어줘', '', '?!',
  ])('“%s”은 화면 명령이 아니다', (text) => expect(run(text)).toBeNull())
})

describe('본부 분류', () => {
  it.each([
    ['로그인 버그 고쳐줘', 'dev'],
    ['공모전 마감 좀 봐줘', 'contest'],
    ['제안서 초안 써줘', 'contest'],
    ['광고 영상 자막 넣어줘', 'media'],
    ['영어 공부 계획 세워줘', 'career'],
    ['웹앱 보안 점검해줘', 'security'],
    ['저장소 취약점이랑 헤더 확인해줘', 'security'],
    ['접속 로그 살펴봐', 'security'],
    ['계정 방어 설정 정리해줘', 'security'],
    ['CVE 새 소식 모아줘', 'intel'],
    ['AI 뉴스 요약해줘', 'intel'],
    ['보안 뉴스 모아줘', 'intel'],
    ['OSINT 자료 정리해줘', 'intel'],
    ['정책 바뀐 것 정리해줘', 'intel'],
    ['정보본부에 자료 부탁해', 'intel'],
    ['제안서 요약해줘', 'contest'],
    ['검수실에 넘겨줘', 'qa'],
    ['반려 사유 정리해줘', 'qa'],
    ['영상 음원 라이선스 확인해줘', 'legal'],
    ['공모전 저작권 조항 봐줘', 'legal'],
    ['봉사활동 겸직 확인해줘', 'legal'],
    ['고소장 초안 써줘', 'legal'],
    ['사기 형사고발 절차 알려줘', 'legal'],
    ['광고소재 만들어줘', 'media'],
    ['광고발행 준비해줘', 'media'],
    ['개인정보 유출 점검해줘', 'security'],
    ['제안서 검수해줘', 'contest'],
    ['이번 주 재난 알림 정리해줘', 'intel'],
    ['기상 특보 확인해줘', 'intel'],
    ['지진 소식 알려줘', 'intel'],
    ['태풍 경로 정리해줘', 'intel'],
    ['호우랑 폭설 상황 요약해줘', 'intel'],
    ['산불·미세먼지 상황 알려줘', 'intel'],
    ['공개 지형 자료 찾아줘', 'intel'],
    ['지구관측 영상 요약해줘', 'intel'],
    ['분쟁 징후 브리프 써줘', 'intel'],
    ['드론 비행 전 브리핑해줘', 'intel'],
    ['사이버 위협 브리프 만들어줘', 'intel'],
    ['원격 데스크톱 상태 봐줘', 'security'],
    ['웹훅 등록 확인해줘', 'security'],
    ['침해 신고 준비해줘', 'security'],
    ['품질 확인해줘', 'qa'],
    ['금지어 확인해줘', 'qa'],
    ['워터마크 확인해줘', 'qa'],
    ['유지보수', 'dev'],
    ['장애', 'dev'],
    ['버그', 'dev'],
    ['패치', 'dev'],
    ['에러', 'dev'],
    ['Render', 'dev'],
    ['Render 서버 장애 확인해줘', 'dev'],
    ['라이브러리 패치해줘', 'dev'],
    // 앞선 담당의 낱말은 빼앗지 않는다.
    ['보안 패치 적용해줘', 'security'],
    ['보안 패치', 'security'],
    ['영상 렌더링 에러 봐줘', 'media'],
    ['장애인 지원금 찾아줘', 'benefits'],
    ['장애인 등록 안내 찾아줘', null],
    ['로그인 정보 안내 문구 바꿔줘', null],
    ['점심 메뉴 골라줘', null],
  ])('“%s” → %s', (text, want) => expect(classify(text)).toBe(want))

  it('업무 분배표의 낱말은 모두 표에 적힌 담당으로 간다', () => {
    for (const d of DISPATCH) for (const word of d.keywords) expect(classify(word), `${d.no} ${word}`).toBe(d.unit)
  })

  it('본부 이름을 붙이고, 없으면 미분류로 적는다', () => {
    expect(divisionName('contest')).toBe('공모전·전략본부')
    expect(divisionName(null)).toBe('미분류')
  })
})

describe('AI 배정기', () => {
  it.each([
    ['로그인 화면 PR 만들어줘', 'dev', 'Claude Code Opus 5.6 엑스트라'],
    ['결제 모듈 리팩터링해줘', 'dev', 'Claude Code Opus 5.6 엑스트라'],
    ['공모전 출품 자료 써줘', 'contest', 'Claude Code Opus 5.6 엑스트라'],
    ['숏폼 하나 만들어줘', 'media', '클로드 코드 (기획·모션그래픽·ffmpeg 편집 조립) + 내장 AI·Google Flow (클립·음성·음악 생성)'],
    ['광고 키프레임 뽑아줘', 'media', '클로드 코드 (기획·모션그래픽·ffmpeg 편집 조립) + 내장 AI·Google Flow (클립·음성·음악 생성)'],
    ['국제안보 흐름 정리해줘', 'intel', 'Claude (Opus 5.6 엑스트라 · 심층 공개출처 종합 분석) + RSS · Cloudflare Workers AI · Gemini'],
    ['우주 발사 정리해줘', 'intel', 'Claude (Opus 5.6 엑스트라 · 심층 공개출처 종합 분석) + RSS · Cloudflare Workers AI · Gemini'],
    ['시크릿 점검해줘', 'security', '브라우저 100% 로컬 분석'],
    ['파일 포렌식 해줘', 'security', '브라우저 100% 로컬 분석'],
    ['교대근무 충돌 확인해줘', 'schedule', 'Google·NAVER·TimeTree(Wonderful 3) 3중 캘린더 통합 + 스케줄 자동화'],
    ['마감 알림 걸어줘', 'schedule', 'Google·NAVER·TimeTree(Wonderful 3) 3중 캘린더 통합 + 스케줄 자동화'],
    ['내일 일정 정리해줘', 'schedule', 'Google·NAVER·TimeTree(Wonderful 3) 3중 캘린더 통합 + 스케줄 자동화'],
    ['API 한도 얼마나 남았어', 'cost', 'Claude 콘솔·GitHub Actions·Cloudflare KV·Google Flow'],
    ['0원 방어 상태 알려줘', 'cost', 'Claude 콘솔·GitHub Actions·Cloudflare KV·Google Flow'],
    ['토큰 남은 양 알려줘', 'cost', 'Claude 콘솔·GitHub Actions·Cloudflare KV·Google Flow'],
    ['영어 포트폴리오 다듬어줘', 'career', 'Claude Code Opus 5.6 엑스트라'],
  ])('“%s” → %s, %s', (text, division, tool) => expect(assign(text)).toEqual({ division, tool }))

  it.each([
    ['공모전 일정 정리해줘', 'contest'],
    ['영어 공부 일정 짜줘', 'career'],
    ['일정 앱 버그 고쳐줘', 'dev'],
    ['오늘우주 앱 배포해줘', 'dev'],
    ['토큰 유출 점검해줘', 'security'],
    ['0원 광고 영상 만들어줘', 'media'],
  ])('새 낱말이 섞여도 1.1의 담당을 지킨다: “%s” → %s', (text, want) => expect(classify(text)).toBe(want))

  it('담당을 정하지 못하면 도구도 없고, 배정표의 작업 이름은 제 담당으로 간다', () => {
    expect(assign('점심 메뉴 골라줘')).toEqual({ division: null, tool: undefined })
    for (const u of UNITS) expect(classify(u.work), u.work).toBe(u.id)
  })
})

describe('업무 지시 기록', () => {
  const now = Date.parse('2027-01-04T09:00:00+09:00')
  const log = addCommand(addCommand([], ' 제안서 초안 써줘 ', now), '점심 메뉴 골라줘', now)

  it('ISO 시각과 담당 본부를 붙여 뒤에 더한다', () => {
    expect(log).toMatchObject<Partial<Command>[]>([
      { at: '2027-01-04T00:00:00.000Z', text: '제안서 초안 써줘', division: 'contest', tool: 'Claude Code Opus 5.6 엑스트라', done: false },
      { text: '점심 메뉴 골라줘', division: null, done: false },
    ])
    expect(new Set(log.map((c) => c.id)).size).toBe(2)
  })

  it('한 건만 완료하거나 되돌리고 지운다', () => {
    const done = toggleCommand(log, log[0].id)
    expect(done.map((c) => c.done)).toEqual([true, false])
    expect(toggleCommand(done, log[0].id)).toEqual(log)
    expect(removeCommand(log, log[0].id)).toEqual([log[1]])
  })

  it('비서 채팅에 붙여넣을 글을 한국 시간으로 만든다', () => {
    expect(copyText(toggleCommand(log, log[1].id))).toBe(
      '[범용 비서실 업무 지시 2건]\n1. [공모전·전략본부 · Claude Code Opus 5.6 엑스트라] 제안서 초안 써줘 (2027-01-04 09:00 KST)\n2. [완료] [미분류] 점심 메뉴 골라줘 (2027-01-04 09:00 KST)',
    )
  })
  it('대상을 정한 지시는 낱말과 상관없이 그 본부와 프로젝트로 남긴다', () => {
    const [saved] = addCommand([], '[IRONFRONT] 광고 영상 만들어줘', now, { name: 'IRONFRONT', division: 'dev', projectId: 'ironfront' })
    expect(saved).toMatchObject({ division: 'dev', tool: 'Claude Code Opus 5.6 엑스트라', projectId: 'ironfront' })
  })

  it('도구가 없는 1.1 지시도 배정표의 도구를 붙여 복사한다', () => {
    const old: Command = { id: '1', at: '2027-01-04T00:00:00.000Z', text: '헤더 점검', division: 'security', done: false }
    expect(copyText([old])).toContain('1. [보안실 · 브라우저 100% 로컬 분석] 헤더 점검')
  })
})
