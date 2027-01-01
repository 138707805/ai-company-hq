// 업무 흐름: 여러 단계를 차례로 잇고, 앞 단계의 결과를 다음 단계가 이어받는다. 서버(functions/api/flows.ts)와 화면(FlowsCard.tsx)이 함께 쓴다.
import { classifyAutonomy } from './autonomy'
import type { UnitId } from './data'

export const FLOW_MAX = 3
export const STEP_MAX = 5
export const STEP_TEXT_MAX = 500

/** 사람이 없어도 실제로 단계를 해낼 수 있는 쪽만 둔다. 피클은 토큰을 아끼고, 뮤즈·닷츠는 지시를 스스로 가져가지 않아서 뺐다. */
export const WORKERS = [
  { id: 'claude', name: '클로드 듀엣', hint: '인터넷을 찾아볼 수 있어요. 한 시간에 한 단계씩 해요' },
  { id: 'app', name: '앱 안 AI', hint: '5분 안에 해요. 글만 쓰고 인터넷은 못 봐요' },
] as const
export type Worker = (typeof WORKERS)[number]['id']
export const isWorker = (v: unknown): v is Worker => WORKERS.some((w) => w.id === v)
export const workerName = (id: Worker) => WORKERS.find((w) => w.id === id)!.name

export interface FlowStep {
  who: Worker
  /** 맡은 부서. null이면 총괄 비서실 */
  division: UnitId | null
  text: string
}
export interface FlowRun {
  /** 시작한 시각(ISO) */
  at: string
  /** waiting은 대표의 승인을 기다리는 중, stopped는 멈춤(까닭은 note) */
  state: 'running' | 'waiting' | 'stopped' | 'done'
  /** 지금 단계의 번호(0부터). 끝나면 단계 수와 같다 */
  step: number
  /** 대표가 지금 단계를 승인했는지 */
  approved: boolean
  /** 듀엣에게 보낸 지시의 id */
  sent: string | null
  /** 지금 단계를 몇 번 실패했는지 */
  tries: number
  note: string
  /** 끝난 단계의 결과. by는 실제로 쓴 모델이나 AI */
  results: { at: string; by: string; text: string }[]
}
export interface Flow {
  id: string
  name: string
  /** 매일 시작할 한국 시각(0~23). null이면 눌렀을 때만 */
  hour: number | null
  steps: FlowStep[]
  /** 스스로 시작한 마지막 날(KST) */
  day: string
  run: FlowRun | null
}
export const isActive = (run: FlowRun | null): run is FlowRun => run?.state === 'running' || run?.state === 'waiting'

/** 밖으로 보내거나 무언가를 바꾸는 단계는 대표가 승인해야 시작한다. 돈·삭제 같은 빨강은 등록할 때 거절한다. */
export const needsApproval = (step: Pick<FlowStep, 'text'>) => classifyAutonomy(step.text).tier !== 'green'

/** 바로 넣어 쓸 수 있는 첫 흐름 */
export const CONTEST_FLOW: Pick<Flow, 'name' | 'hour' | 'steps'> = {
  name: '공모전 찾아서 초안과 검토까지',
  hour: 5,
  steps: [
    {
      who: 'claude',
      division: 'contest',
      text: '오늘 실익관리부 레이더 보고에 있는 공모전 소식을 먼저 읽고, 개인이 무료로 나갈 수 있고 마감까지 열흘 넘게 남은 공모전을 찾아 주세요. 이미 준비하거나 끝낸 공모전은 빼고, 공식 페이지에서 요강을 직접 읽은 뒤 나에게 가장 맞는 하나를 고르세요. 이름, 마감, 상금, 참가 자격, 낼 것, 심사 방식, 고른 까닭, 확인하지 못한 것을 적으세요. 새로 나갈 만한 것이 없으면 보류로 보고하세요.',
    },
    {
      who: 'claude',
      division: 'contest',
      text: '앞 단계에서 고른 공모전에 낼 초안을 써 주세요. 첫 줄에 작품을 한 문장으로 소개하고, 요강이 요구하는 내용을 차례로 채우세요. 확인하지 못한 수치나 사실은 쓰지 말고, 1,800자 안으로 쓰세요.',
    },
    {
      who: 'app',
      division: 'qa',
      text: '초안을 쓰지 않은 심사위원의 눈으로 초안을 검토해 주세요. 요강과 어긋나는 점, 근거가 없는 주장, 약한 곳을 중요한 순서로 다섯 개까지 짚고, 약한 문장은 이렇게 쓰면 좋겠다는 문장도 함께 적으세요.',
    },
    {
      who: 'app',
      division: 'contest',
      text: '검토에서 나온 점을 반영해 초안을 새로 작성해 주세요. 새 초안 전체만 쓰고, 앞 단계에 없는 수치나 사실은 더하지 마세요. 아직 모르는 것은 괄호로 빈칸을 남기세요. 1,800자 안으로 쓰세요.',
    },
    {
      who: 'app',
      division: null,
      text: '대표가 휴대폰에서 1분 안에 읽을 수 있게 한 장으로 정리해 주세요. 공모전 이름, 마감, 상금, 나에게 맞는 까닭, 새 초안의 핵심, 검토에서 나온 약점, 대표만 할 수 있는 일을 차례로 쓰고, 마지막 줄에 추천하는지 적으세요.',
    },
  ],
}
