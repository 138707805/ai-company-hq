// 법무실의 면책 고지, 점검 항목, 초안 템플릿. 모두 이 브라우저 안에서만 쓰고, 제출하거나 보내는 기능은 없다.
import type { Command } from './commands'
import { LEGAL_DIRECT, type PartOf, type UnitId } from './data'

/** 화면과 템플릿에 그대로 적는 고지. 줄이거나 바꾸지 않는다. */
export const LEGAL_DISCLAIMER = 'AI 법무 실무 보조이며 변호사 자격이 없습니다. 공식 법적 효력·소송 대리·실제 고소/고발장 제출 대리는 불가합니다.'
export const DRAFT_NOTICE = '변호사 확인 전 초안'

/**
 * 법무실 0원 법률 허브(2026-12-27 CEO 확정).
 * 법제처 국가법령정보센터 무료 오픈 API는 준비 상태만 적고, 로톡은 무료 공개 검색·상담 직행 링크만 둔다.
 * 슈퍼로이어 MCP는 유료 구독 전용이라 0원 모드에서 제외한다.
 */
export const LAW_OPEN_API = {
  name: '법제처 국가법령정보센터 무료 오픈 API',
  status: '연동 준비됨 (미연결)',
  note: '법령·자치법규·판례를 공식 무료 API로 조회하도록 연결할 준비만 된 상태입니다. 법제처 OC 인증값(LAW_OPEN_API_OC)을 등록하면 서버에서 바로 연결합니다.',
  url: 'https://open.law.go.kr/',
} as const
export const LEGAL_HUB_LINKS = [
  { name: '로톡 무료 공개 검색·상담', url: 'https://www.lawtalk.co.kr/', note: '변호사·분야별 공개 정보와 상담 신청 창구로 바로 갑니다(로톡 첫 화면에서 검색·상담)' },
  { name: '국가법령정보센터', url: 'https://www.law.go.kr/', note: '법령·판례·행정규칙 원문 확인' },
  { name: '대한법률구조공단 132', url: 'https://www.klac.or.kr/', note: '무료 법률 상담 창구' },
] as const

export interface LegalCheck {
  id: string
  name: string
  note: string
  /** 관련 지시를 가리는 낱말과 부. 릴레이가 그 지시의 결재 전에 이 항목의 확인을 요구한다. */
  words: RegExp
  units?: readonly UnitId[]
}
interface LegalPanel {
  intro: string
  /** 앱이 답을 정하지 않으므로 어디에 물어볼지 적는다. */
  ask: string
  checks: LegalCheck[]
}

const DUTY = /겸직|공직|복무/
const RIGHTS: Pick<LegalCheck, 'words' | 'units'> = { words: /저작권|초상권|약관|워터마크|영상|광고|음원|폰트/, units: ['media'] }
const PRIVACY: Pick<LegalCheck, 'words' | 'units'> = { words: /개인정보|라이선스|저장소|safelease|오늘우주|ceo hq/, units: ['dev'] }
const DISPUTE: Pick<LegalCheck, 'words'> = { words: /(?<![가-힣])고[소발]|형사 ?고[소발]|내용증명|분쟁/ } // commands.ts처럼 ‘광고소재’를 고소로 읽지 않는다.

export const LEGAL_PANELS: Record<PartOf<'legal'>, LegalPanel> = {
  '복무·겸직': {
    intro: '허가가 필요한지를 앱이 정하지 않습니다. 확인을 마친 것만 체크하세요.',
    ask: '소속기관의 복무·감사 담당 부서',
    checks: [
      { id: 'duty-volunteer', name: '무보수 활동의 겸직 허가 기준', note: '무보수 일도 정기적이거나 이어지면 겸직 허가 대상인지 확인 필요', words: /봉사|겸직|공직|복무/ },
      { id: 'duty-retire', name: '퇴직 후 앱 판매 사업의 제한 확인', note: '퇴직 뒤 취업·업무 제한에 걸리는지 사전 확인 필요. 재직 중에 시작하면 영리 업무·겸직 확인도 필요', words: /퇴직|앱 ?판매|창업|겸직|공직|복무/ },
      { id: 'duty-contest', name: '공모전 출품의 소속기관 승인 확인', note: '소속기관의 사전 승인과 보안 검토가 필요한지 확인 필요', words: new RegExp(`공모전|출품|${DUTY.source}`), units: ['contest'] },
      { id: 'duty-lecture', name: '외부 강의·자문의 신고 확인', note: '사례금 한도와 사전·사후 신고 대상인지 확인 필요', words: new RegExp(`외부 ?강의|강연|자문|사례금|${DUTY.source}`) },
    ],
  },
  'AI 약관·저작권·초상권': {
    intro: '대성 광고 4편과 앞으로 만드는 영상·이미지를 내보내기 전에 봅니다.',
    ask: '도구마다의 이용 약관 원문, 공모전 공고의 저작권 조항, 한국저작권위원회 상담',
    checks: [
      { id: 'rights-daesung', name: '대성 4편(A·B·C·D)의 생성 도구와 원본 기록', note: '편마다 어떤 도구로 만들었는지 적고 원본과 프롬프트를 보관', words: /대성/ },
      { id: 'rights-tools', name: 'Google Flow(Veo 3.1 Lite)와 내장 무료 생성의 약관', note: '무료 등급에서 만든 결과물의 권리와 쓸 수 있는 범위를 원문으로 확인', ...RIGHTS },
      { id: 'rights-likeness', name: '실존 인물·아이돌 모사 0건', note: '얼굴, 목소리, 이름, 무대 의상이 특정인을 떠올리게 하지 않는지 확인', ...RIGHTS },
      { id: 'rights-watermark', name: '워터마크 0건', note: '화면 네 모서리와 첫·마지막 장면 확인. 약관이 지우는 것을 막으면 지우지 말고 다시 만들기', ...RIGHTS },
      { id: 'rights-commercial', name: '상업 이용 약관 확인', note: '상금이 있는 공모전과 광고도 상업 이용에 드는지 확인 필요', words: RIGHTS.words, units: ['media', 'contest'] },
      { id: 'rights-sources', name: '음원·폰트 라이선스 확인', note: '영상 삽입, 광고, 웹 배포가 각각 허용되는지 확인', ...RIGHTS },
    ],
  },
  '개인정보·라이선스': {
    intro: 'SafeLease, 오늘우주, 범용 비서실 세 앱을 모두 확인한 항목만 체크하세요.',
    ask: '개인정보보호위원회의 개인정보 포털, 저장소마다의 LICENSE 파일, Cloudflare와 Google의 이용 약관',
    checks: [
      { id: 'privacy-minimum', name: '수집 항목 최소화', note: '꼭 필요한 것만 받는지, 서버와 브라우저 가운데 어디에 얼마나 남는지 확인', ...PRIVACY },
      { id: 'privacy-public', name: '공개 저장소에 개인정보·비밀값 0건', note: '범용 비서실은 privacy.test.ts가 봅니다. 다른 저장소는 커밋 이력까지 직접 확인', ...PRIVACY },
      { id: 'privacy-license', name: '오픈소스 라이선스 표기', note: '배포물에 저작권 표시와 라이선스 전문이 들어가는지 확인', ...PRIVACY },
      { id: 'privacy-external', name: 'Workers AI·Gemini 등 외부 처리 고지', note: '보내는 내용, 받는 회사, 학습에 쓰이는지를 보내기 전에 알리는지 확인', ...PRIVACY },
    ],
  },
  '분쟁·고소·고발 초안': {
    intro: '감정보다 기록이 먼저입니다. 증거와 시효를 확인한 뒤에 초안을 쓰세요.',
    ask: '대한법률구조공단 132(무료 법률 상담), 국민신문고(민원·신고), 경찰민원(고소·고발 접수 안내)',
    checks: [
      { id: 'dispute-original', name: '증거의 원본 보존', note: '파일, 대화, 녹음을 고치지 않고 사본을 따로 둠', ...DISPUTE },
      { id: 'dispute-capture', name: '화면 캡처와 타임스탬프', note: '주소와 날짜·시각이 함께 보이게 캡처', ...DISPUTE },
      { id: 'dispute-access', name: '접속 기록 확보', note: '로그인·접속 기록은 보관 기간이 지나면 사라지므로 먼저 내려받기', ...DISPUTE },
      { id: 'dispute-limit', name: '시효 확인', note: '공소시효, 고소할 수 있는 기간, 손해배상 소멸시효는 사건마다 다르니 상담으로 확인 필요', ...DISPUTE },
      { id: 'dispute-counsel', name: '기관 상담', note: '아래의 확인할 곳에서 상담하고 상담한 날과 답을 적어 둠', ...DISPUTE },
    ],
  },
}
export const LEGAL_CHECKS = LEGAL_DIRECT.parts.flatMap((part) => LEGAL_PANELS[part].checks)
export const doneIn = (checks: LegalCheck[], done: string[] = []) => checks.filter((c) => done.includes(c.id)).length

/** 그 지시를 결재하기 전에 확인할 항목. 낱말이나 담당 부로 고르고, 법무실이 맡았는데 고른 것이 없으면 모두 본다. */
export function relatedChecks({ text, division }: Pick<Command, 'text' | 'division'>): LegalCheck[] {
  const words = text.normalize('NFC').toLowerCase()
  const found = LEGAL_CHECKS.filter((c) => c.words.test(words) || c.units?.some((id) => id === division))
  return found.length || division !== 'legal' ? found : LEGAL_CHECKS
}

const draft = (title: string, body: string[]) => [`[${title}] ${DRAFT_NOTICE}`, LEGAL_DISCLAIMER, '대괄호 자리를 사실대로 채우고, 보내거나 제출하기 전에 변호사나 대한법률구조공단(132)에 확인받으세요.', '', ...body].join('\n')

/** 복사해서 쓰는 기본 초안. [상대방]·[날짜]·[사실관계]는 두 초안이 함께 쓴다. */
export const LEGAL_TEMPLATES = [
  {
    id: 'notice',
    name: '내용증명 기본 초안',
    text: draft('내용증명 기본 초안', [
      '제목: [요구 사항 한 줄]',
      '',
      '수신: [상대방] / [상대방 주소]',
      '발신: [보내는 사람] / [보내는 사람 주소]',
      '',
      '1. 사실관계',
      '- [날짜]: [사실관계]',
      '- 근거 자료: [계약서·대화·입금 내역 등]',
      '',
      '2. 요구 사항',
      '- [날짜]까지 [요구하는 이행 내용]을 이행해 주시기 바랍니다.',
      '',
      '3. 이행하지 않을 때',
      '- 위 기한까지 이행이나 답변이 없으면 법률 상담을 거쳐 필요한 절차를 검토하겠습니다.',
      '',
      '작성일: [날짜]',
      '발신인: [보내는 사람] (서명 또는 인)',
    ]),
  },
  {
    id: 'complaint',
    name: '고소장 기본 초안',
    text: draft('고소장 기본 초안', [
      '고소인: [이름] / [연락 방법]',
      '피고소인: [상대방] / [알고 있는 정보, 모르면 ‘성명불상’]',
      '',
      '1. 고소 취지',
      '- 피고소인을 [죄명, 상담으로 확인]의 혐의로 고소하니 조사해 주시기 바랍니다.',
      '',
      '2. 범죄 사실',
      '- 일시: [날짜]',
      '- 장소 또는 주소(URL): [장소]',
      '- 내용: [사실관계]',
      '',
      '3. 고소 이유와 피해',
      '- [피해 내용과 금액]',
      '',
      '4. 증거 자료',
      '- [원본 파일, 캡처(시각 포함), 접속 기록]',
      '',
      '5. 확인한 것',
      '- 같은 내용의 다른 고소나 민사 소송: [있음·없음]',
      '- 아는 사실만 적었고 추측은 추측이라고 적었습니다.',
      '',
      '작성일: [날짜]',
      '고소인: [이름] (서명 또는 인)',
    ]),
  },
] as const
