import { afterEach, describe, expect, it, vi } from 'vitest'
import { ACTING, DIVISIONS, LAWS } from './data'
import { copyPlain, handover } from './handover'
import { DEFAULTS, type State } from './storage'

const now = Date.parse('2027-01-12T09:00:00+09:00')
const text = (change: Partial<State> = {}) => handover({ ...DEFAULTS, ...change }, now)
/** 제목 아래의 줄만 꺼낸다. */
const section = (doc: string, title: string) => doc.split('\n## ').find((s) => s.startsWith(title))!.trimEnd().split('\n').slice(1)

describe('듀엣 인수인계문', () => {
  it('정한 제목으로 시작하고 필수 섹션을 모두 담는다', () => {
    const doc = text()
    expect(doc.startsWith('# [피클 권한대행 인수인계]\n')).toBe(true)
    expect(doc.match(/^## .+$/gm)).toEqual(['## 진행 중 프로젝트 6건', '## 업무 지시 대기열(미완료) 0건', '## 공모전 마감 임박순 2건', '## 8부 현황', '## 5대 절대 헌법', '## 협업 규칙', '## 대행 경계'])
    expect(doc).toContain('- 작성: 2027-01-12 09:00 KST')
    expect(doc).toContain('- 운영 모드: 피클 총괄 모드')
    expect(doc).toContain('- 권한대행 모드: OFF')
    expect(section(doc, '업무 지시')).toEqual(['- 없음'])
    expect(section(doc, '8부').map((l) => l.slice(2).split(':')[0])).toEqual(DIVISIONS.map((d) => d.name))
    expect(section(doc, '5대').map((l) => l.replace(/^\d\. ([^:]+):.*/, '$1'))).toEqual(LAWS.map((l) => l.title))
    for (const item of ACTING.flatMap((a) => a.items)) expect(doc).toContain(item)
  })

  it('지금 상태를 따른다: 끝난 것은 빼고, 마감은 임박순이며, 미완료 지시만 담는다', () => {
    const command = { at: '2027-01-11T00:00:00.000Z', division: 'dev', done: false } as const
    const doc = text({
      mode: 'duet',
      acting: true,
      projects: { ironfront: { status: 'done', progress: 100 }, speakflow: { status: 'review' } },
      contests: { items: [{ id: 'mine', name: '내 공모전', deadline: '2027-01-13T09:00', tags: ['승인 필요'], memo: '비밀 메모', status: '작성', nextStep: '초안 쓰기' }], done: ['sangju'], removed: [] },
      commands: [{ ...command, id: '1', text: '버그 고쳐줘\n## 가짜 제목' }, { ...command, id: '2', text: '끝난 일', done: true }],
    })
    expect(doc).toContain('- 운영 모드: 듀엣 단독 비상 모드')
    expect(doc).toContain('- 권한대행 모드: ON')
    expect(section(doc, '진행 중')).toHaveLength(5)
    expect(section(doc, '진행 중')).toContain('- SpeakFlow v11.0 · 커리어·학습부 · 검수·승인 대기 · 90%')
    expect(section(doc, '업무 지시')).toEqual(['1. [개발부 · Claude Code Opus 5.6 엑스트라] 버그 고쳐줘 ## 가짜 제목 (2027-01-11 09:00 KST)'])
    const [first, second] = section(doc, '공모전')
    expect(first).toBe('- D-1 · 내 공모전 · 2027.01.13 (수) 09:00 · 승인 필요 · 작성 · 다음: 초안 쓰기')
    expect(second).toContain('- D-5 · 대성 AI 광고')
    expect(section(doc, '8부')[0]).toBe('- 개발부: 가동 중 1, 검수·승인 대기 0, 완료 3')
    expect(doc).not.toMatch(/비밀 메모|끝난 일|상주시 대표축제 ·/)
  })

  it('개인정보 형식과 금지 문구가 없다', () => {
    // 금지어는 privacy.test.ts처럼 유니코드 이스케이프로 적는다.
    expect(text()).not.toMatch(/\uC704\uC131|\uAD70|\uAD6D\uBC29|\uC9C1\uC7A5|\uBD80\uB300|\uC0DD\uB144\uC6D4\uC77C|\uC804\uD654\s?\uBC88\uD638|\uC774\uBA54\uC77C|[\w.+-]+@[\w-]+\.\w|(?<!\d)0\d{1,2}[-. ]?\d{3,4}[-. ]?\d{4}(?!\d)|\p{Emoji_Presentation}|https?:/u)
  })
})

describe('복사', () => {
  const clipboard = (writeText?: () => Promise<void>) => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: writeText && { writeText } })
  const legacy = (exec?: () => boolean) => Object.assign(document, { execCommand: exec })
  afterEach(() => {
    clipboard()
    legacy()
  })

  it('최신 API가 되면 예전 방식을 쓰지 않는다', async () => {
    const exec = vi.fn(() => true)
    clipboard(async () => {})
    legacy(exec)
    expect(await copyPlain('글')).toBe(true)
    expect(exec).not.toHaveBeenCalled()
  })

  it.each([
    ['거부되면', async () => Promise.reject(new Error('denied'))],
    ['API가 없으면', undefined],
  ])('%s 예전 방식으로 복사하고, 흔적과 초점을 되돌린다', async (_, writeText) => {
    clipboard(writeText)
    let selected = ''
    legacy(() => ((selected = (document.activeElement as HTMLTextAreaElement).value), true))
    const button = document.body.appendChild(document.createElement('button'))
    button.focus()
    expect(await copyPlain('여러\n줄')).toBe(true)
    expect(selected).toBe('여러\n줄')
    expect(document.querySelector('textarea')).toBeNull()
    expect(document.activeElement).toBe(button)
    button.remove()
  })

  it('둘 다 안 되면 false다', async () => {
    legacy(() => false)
    expect(await copyPlain('글')).toBe(false)
    legacy() // execCommand가 아예 없는 브라우저
    expect(await copyPlain('글')).toBe(false)
  })
})
