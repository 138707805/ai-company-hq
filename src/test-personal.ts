// 테스트용으로 지어낸 개인 현황. 실제 값은 공개 저장소에 적지 않는다.
import type { Personal } from './personal'

export const PERSONAL = {
  // 12/25 야간, 12/26~27 비번, 12/28~31 주간, 1/1~2 야간, 1/7~8 야간, 1/15~16 야간
  shift: { start: '2026-12-14', pattern: 'DDDDNNOODDNNOO' },
  plans: [
    { id: 'sample-visit', name: '견본 방문', at: '2026-12-26T15:00', note: '우산 챙기기' },
    { id: 'sample-paper', name: '견본 서류 마감', at: '2026-12-31T11:00', note: '견본 원본 준비' },
    { id: 'sample-trip', name: '견본 여행', at: '2027-01-02', end: '2027-01-05' },
    { id: 'sample-move', name: '견본 이사 가능일', short: '견본 이사', at: '2027-01-16' },
    { id: 'sample-exam', name: '견본 시험 원서접수', short: '견본 시험 접수', at: '2027-01-19T09:00', end: '2027-01-20T18:00' },
  ],
  perks: [{ name: '견본 포인트', note: '소멸 여부 미확인', short: '견본 포인트 미사용', ask: '견본 포인트 사용 여부 확인' }],
  grants: [{ name: '견본 지원금 가', note: '견본 조건 · 미확인' }, { name: '견본 지원금 나', at: '2027-01-02', end: '2027-01-05' }],
  jobs: [{ name: '견본 회사 가', at: '2027-01-06' }, { name: '견본 회사 나' }, { name: '견본 회사 다', note: '견본 도시' }],
  exams: [{ name: '견본 시험 원서접수', short: '견본 시험 접수', at: '2027-01-19T09:00', end: '2027-01-20T18:00' }],
  keys: [{ name: 'sample-key', note: '교체 시 대표 승인 필요', at: '2026-12-29' }, { name: 'spare-key', note: '비활성 유지' }],
  notes: [{ title: '견본 메모', source: '견본 결정', body: '견본 본문입니다.', verdict: '견본 확정' }],
  desktop: 'SAMPLE-PC',
} satisfies Personal

export const savePersonal = () => localStorage.setItem('ai-company-hq:v1:personal', JSON.stringify(PERSONAL))
