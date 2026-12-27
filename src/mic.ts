// 음성인식이 실패한 까닭을 가린다. Web Speech API는 권한 거부와 서비스 거부를 같은 오류로 알려서, 실패한 뒤에 마이크를 직접 열어 본다.

const KEYBOARD = '아래 입력칸을 누르고 키보드의 마이크로 말해도 돼요.'
const HEARD: Record<string, string> = {
  'no-speech': '말소리가 들리지 않았어요. 다시 눌러 말해 주세요.',
  network: `브라우저의 음성인식 서버에 연결하지 못했어요. 잠시 뒤 다시 누르세요. ${KEYBOARD}`,
  'language-not-supported': `이 브라우저는 한국어 음성인식을 지원하지 않아요. ${KEYBOARD}`,
  aborted: '음성인식이 중간에 멈췄어요. 다시 눌러 말해 주세요.',
  start: `음성인식을 시작하지 못했어요. 다시 누르거나 Chrome에서 열어 주세요. ${KEYBOARD}`,
}
/** 마이크를 열어 봐야 까닭을 알 수 있는 오류 */
const UNCLEAR = ['not-allowed', 'service-not-allowed', 'audio-capture']

const OPENED: Record<string, string> = {
  ok: `마이크는 켜지는데 브라우저의 음성인식이 작동하지 않아요. ‘말하기’를 한 번 더 누르고, 그래도 안 되면 Chrome에서 열어 주세요. ${KEYBOARD}`,
  NotAllowedError: `마이크 권한이 꺼져 있어요. 주소창 왼쪽 아이콘(설치한 앱이면 Chrome 설정의 사이트 설정)에서 마이크를 허용해 주세요. ${KEYBOARD}`,
  NotFoundError: `마이크를 찾지 못했어요. 이어폰이나 블루투스 연결을 확인해 주세요. ${KEYBOARD}`,
  NotReadableError: `마이크를 열지 못했어요. 통화나 녹음 중인 앱을 끄고 다시 눌러 주세요. ${KEYBOARD}`,
}
/** 사이트에서는 허용했는데 막혔으면 휴대폰이 브라우저 앱을 막은 것이다. */
const BLOCKED = `사이트 권한은 허용인데 기기가 마이크를 막고 있어요. 휴대폰 설정의 앱 권한에서 이 브라우저의 마이크를 허용하고, 빠른 설정에서 마이크가 꺼져 있지 않은지 봐 주세요. ${KEYBOARD}`

async function openMic() {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
    for (const track of stream.getTracks()) track.stop()
    return 'ok'
  } catch (error) {
    return error instanceof Error || error instanceof DOMException ? error.name : 'unknown'
  }
}
const permission = async () => {
  try {
    return (await navigator.permissions.query({ name: 'microphone' })).state
  } catch {
    return 'unknown' // 마이크 권한을 물을 수 없는 브라우저
  }
}

/** 안내 글과, 원인을 가릴 때 읽을 오류 코드. 권한을 아직 묻지 않았으면 여기서 권한 창이 뜬다. */
export async function micProblem(error: string): Promise<string> {
  const say = (text: string, ...codes: string[]) => `${text} (오류 코드: ${codes.join(' / ')})`
  if (!UNCLEAR.includes(error)) return say(HEARD[error] ?? `음성을 알아듣지 못했어요. 다시 눌러 말해 주세요. ${KEYBOARD}`, error)
  const opened = await openMic()
  const state = await permission()
  return say(opened === 'NotAllowedError' && state === 'granted' ? BLOCKED : (OPENED[opened] ?? `마이크를 확인하지 못했어요. Chrome에서 열어 주세요. ${KEYBOARD}`), error, opened, state)
}
