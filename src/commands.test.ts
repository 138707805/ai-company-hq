import { describe, expect, it } from 'vitest'
import { addCommand, classify, copyText, divisionName, removeCommand, screenCommand, toggleCommand, type Command } from './commands'
import { hashOf } from './history'

const run = (text: string) => {
  const command = screenCommand(text)
  return command && ('theme' in command ? command.theme : hashOf(command.go.tab, command.go))
}

describe('화면 명령', () => {
  it.each([
    ['프로젝트 열어', '#/projects'],
    ['공모전 보여줘', '#/contests'],
    ['영상 탭', '#/video'],
    ['헌법', '#/charter'],
    ['개요', '#/overview'],
    ['정보센터', '#/projects?division=intel'],
    ['보안센터', '#/projects?division=security'],
    ['정보보안센터', '#/projects?division=security'],
    ['개발본부', '#/projects?division=dev'],
    ['커리어·학습본부', '#/projects?division=career'],
    ['공모전·전략본부', '#/contests'],
    ['영상·미디어제작본부', '#/video'],
    ['승인 대기', '#/projects?status=review'],
    ['가동 중', '#/projects?status=active'],
    ['완료', '#/projects?status=done'],
    ['마감', '#/contests'],
    ['다크모드', 'dark'],
    ['라이트모드', 'light'],
  ])('“%s” → %s', (text, want) => expect(run(text)).toBe(want))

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
    ['정보 센터 화면 보여줘', '#/projects?division=intel'],
    ['보안 센터로 이동해 주세요', '#/projects?division=security'],
    ['정보 보안 센터 열어봐', '#/projects?division=security'],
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
    'IRONFRONT 프로젝트 완료', '다크모드 버그 고쳐줘', '다크모드 라이트모드', '프로젝트랑 공모전 열어줘', '공모전 완료', '정보센터 보안센터 열어줘', '가동 중 완료', '화면', '열어줘', '', '?!',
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
    ['정보센터에 자료 부탁해', 'intel'],
    ['제안서 요약해줘', 'contest'],
    ['로그인 정보 안내 문구 바꿔줘', null],
    ['점심 메뉴 골라줘', null],
  ])('“%s” → %s', (text, want) => expect(classify(text)).toBe(want))

  it('본부 이름을 붙이고, 없으면 미분류로 적는다', () => {
    expect(divisionName('contest')).toBe('공모전·전략본부')
    expect(divisionName(null)).toBe('미분류')
  })
})

describe('업무 지시 기록', () => {
  const now = Date.parse('2027-01-04T09:00:00+09:00')
  const log = addCommand(addCommand([], ' 제안서 초안 써줘 ', now), '점심 메뉴 골라줘', now)

  it('ISO 시각과 담당 본부를 붙여 뒤에 더한다', () => {
    expect(log).toMatchObject<Partial<Command>[]>([
      { at: '2027-01-04T00:00:00.000Z', text: '제안서 초안 써줘', division: 'contest', done: false },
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
      '[CEO HQ 업무 지시 2건]\n1. [공모전·전략본부] 제안서 초안 써줘 (2027-01-04 09:00 KST)\n2. [완료] [미분류] 점심 메뉴 골라줘 (2027-01-04 09:00 KST)',
    )
  })
})
