import { ORDER, WORK_RULES, aiName, type LeadId } from './agents'
import { commandLines } from './commands'
import { ACTING, DIVISIONS, LAWS, STATUS_LABEL, modeOf } from './data'
import { cleanText, contestDone, dday, formatDeadline, kstMinute, mergeContests, mergeProjects, sortContests } from './logic'
import type { State } from './storage'

/** 피클의 일을 이어받는 AI. 서열 순서다. */
export const DEPUTIES = [
  { id: 'claude', name: '클로드 듀엣', short: '듀엣', url: 'https://claude.ai/duet' },
  { id: 'muse', name: '뮤즈', short: '뮤즈', url: 'https://muse.ai/' },
  { id: 'dots', name: 'GPT 닷츠', short: '닷츠', url: 'https://chatgpt.com/' },
] as const

/**
 * AI에 붙여넣거나 서버 통로로 줄 글. acting이면 총괄 비서실을 이어받는 인수인계문이고, 아니면 맡은 지시만 처리하라는 글이다.
 * 메모는 넣지 않고, 사용자가 쓴 글은 한 줄로 줄여 목록 모양을 지킨다.
 */
export function handover(state: State, now: number, to: LeadId = 'claude', acting = true): string {
  const projects = mergeProjects(state.projects)
  const active = projects.filter((p) => p.status !== 'done')
  const queue = (state.commands ?? []).filter((c) => !c.done).map((c) => ({ ...c, text: cleanText(c.text, 300) }))
  const contests = sortContests(mergeContests(state.contests), now).filter((c) => !contestDone(c, state.contests.done) && dday(c.deadline, now).tone !== 'past')
  const mode = modeOf(state.mode)
  const section = (title: string, lines: string[]) => ['', `## ${title}`, ...(lines.length ? lines : ['- 없음'])]
  const line = (...parts: (string | false | undefined)[]) => `- ${parts.filter(Boolean).join(' · ')}`

  return [
    acting ? '# [피클 권한대행 인수인계]' : '# [업무 지시]',
    '',
    `- 작성: ${kstMinute(now)} KST, 범용 비서실`,
    `- 받는 AI: ${aiName(to)}`,
    `- 권한대행 서열: ${ORDER}`,
    `- 운영 모드: ${mode.name} (${mode.desc})`,
    `- 권한대행 모드: ${state.acting ? 'ON' : 'OFF'}`,
    acting ? '- 요청: 총괄 비서실의 일을 이어받아 아래 현황을 확인하고, 헌법과 대행 경계 안에서 급한 것부터 제안해 주세요.' : '- 요청: 아래 업무 지시를 헌법과 대행 경계 안에서 처리하고 결과를 보고해 주세요. 현황은 참고 자료입니다.',
    ...section(`진행 중 프로젝트 ${active.length}건`, active.map((p) => line(p.name + (p.version ? ` ${p.version}` : ''), DIVISIONS.find((d) => d.id === p.division)!.name, STATUS_LABEL[p.status], `${p.progress}%`))),
    ...section(`업무 지시 대기열(미완료) ${queue.length}건`, commandLines(queue)),
    ...section(
      `공모전 마감 임박순 ${contests.length}건`,
      contests.map((c) => line(dday(c.deadline, now).label, cleanText(c.name, 200), formatDeadline(c.deadline), c.tags.join(', '), c.status && cleanText(c.status, 200), c.nextStep && `다음: ${cleanText(c.nextStep, 300)}`)),
    ),
    ...section(
      '8부 현황',
      DIVISIONS.map((d) => {
        const count = (status: string) => projects.filter((p) => p.division === d.id && p.status === status).length
        return `- ${d.name}: 가동 중 ${count('active')}, 검수·승인 대기 ${count('review')}, 완료 ${count('done')}`
      }),
    ),
    ...section('5대 절대 헌법', LAWS.map((l, i) => `${i + 1}. ${l.title}: ${l.body}${l.exception ? ` 예외: ${l.exception}` : ''}`)),
    ...section('협업 규칙', WORK_RULES.map((r) => `- ${r}`)),
    ...section('대행 경계', ACTING.map((a) => `- ${a.title}(${a.note}): ${a.items.join(', ')}`)),
  ].join('\n')
}

/** 클립보드에 넣는다. 최신 API가 막히면 예전 방식으로 한 번 더 해 본다. */
export async function copyPlain(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    const area = Object.assign(document.createElement('textarea'), { value: text, readOnly: true })
    area.style.cssText = 'position:fixed;top:0;opacity:0'
    const focused = document.activeElement
    document.body.append(area)
    area.focus({ preventScroll: true })
    area.select()
    try {
      return document.execCommand('copy')
    } catch {
      return false
    } finally {
      area.remove()
      if (focused instanceof HTMLElement) focused.focus({ preventScroll: true })
    }
  }
}
