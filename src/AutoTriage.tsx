import { useId, useState } from 'react'
import type { ViewProps } from './App'
import { api, linkAfter, signedIn } from './kv'
import { triageLine } from './triage'

/** 서버 자동 대행의 상태와 1회 실행 버튼. 개요, 실시간 현황, 자가 진단이 함께 쓴다. 화면을 열 때는 부르지 않는다. */
export default function AutoTriage({ kv, setKv, announce }: Pick<ViewProps, 'kv' | 'setKv' | 'announce'>) {
  const hint = useId()
  const [running, setRunning] = useState(false)

  async function run() {
    if (running) return
    setRunning(true)
    const { data, error } = await api('agent/auto-triage', kv.token, { force: true })
    setRunning(false)
    setKv(linkAfter(error))
    announce(data ? triageLine(data) : error, !data)
  }

  return (
    <div className="triage" role="group" aria-label="서버 자동 대행">
      <p>
        <b>서버 자동 대행 (Workers AI · 0원)</b> <span className={kv.connected ? 'badge on' : 'badge'}>{kv.connected ? '준비' : '대기'}</span>
      </p>
      <button type="button" disabled={!signedIn(kv)} aria-busy={running} aria-describedby={hint} onClick={() => void run()}>
        서버 자동 대행 1회 실행
      </button>
      <p id={hint} className="note">
        {signedIn(kv) ? '대기 지시를 오래된 순으로 최대 5건 봅니다. 돈·전화·승인·삭제·제출·발송·개인정보는 막고, 조회·정리·초안·요약에는 초안 메모만 남깁니다. 초안을 남긴 지시도 끝난 것이 아니라 대기로 둡니다.' : '보안실에서 로그인하면 누를 수 있습니다.'}
      </p>
    </div>
  )
}
