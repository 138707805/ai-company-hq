import { useState } from 'react'
import { RANKS } from '../agents'
import type { ViewProps } from '../App'
import AutoTriage from '../AutoTriage'
import { NO_EVENT, WEBHOOK_URL, setupOf, signalOf, storeLabel } from '../diagnose'
import { copyPlain } from '../handover'
import { At } from './Live'
import { Facts } from './Unit'

const NEEDED = '연결 필요'
const Mark = ({ text, ok }: { text: string; ok: boolean }) => <span className={ok ? 'badge on' : text === NEEDED ? 'badge' : 'badge warn'}>{text}</span>

/** 서버, 저장소, 웹훅, AI 신호를 한눈에 보고 한 번 눌러 다시 확인하는 카드. 연결하기 전에는 서버를 부르지 않는다. */
export default function Diagnosis({ live, now, announce, kv: token, setKv }: Pick<ViewProps, 'live' | 'now' | 'announce' | 'kv' | 'setKv'>) {
  const { on, at, events, agents, probes } = live
  const [running, setRunning] = useState(false)
  const connected = on && Boolean(at)
  const setup = connected ? setupOf(events, agents) : null
  const { live: last, kv } = probes

  async function run() {
    if (running) return
    setRunning(true)
    const result = await live.diagnose()
    setRunning(false)
    const failed = [result.live?.error && `실시간 응답: ${result.live.error}`, result.kv?.error && `KV: ${result.kv.error}`].filter(Boolean)
    announce(failed.length ? `진단을 마쳤습니다. ${failed.join(' · ')}` : '진단을 마쳤습니다. 서버 응답과 D1, KV가 모두 정상입니다.', failed.length > 0)
  }
  async function copy() {
    if (await copyPlain(WEBHOOK_URL)) announce('웹훅 등록 주소를 복사했습니다.')
    else announce('복사하지 못했습니다. 브라우저의 클립보드 권한을 확인해 주세요', true)
  }

  const need = <Mark text={NEEDED} ok={false} />
  return (
    <article className="card stack diagnosis" aria-label="연결 진단">
      <h3>연결·하트비트·웹훅 자가 진단</h3>
      <Facts
        rows={[
          [
            '실시간 응답',
            connected ? (
              <>
                <Mark text={last?.ok ? '정상' : '확인 필요'} ok={Boolean(last?.ok)} /> {last && `약 ${last.ms}ms`}
                {last?.error && <small className="error">{last.error}</small>}
                <small><At iso={at!} label="마지막 받은 시각" /></small>
              </>
            ) : need,
          ],
          ['D1 저장소', <Mark key="d1" text={storeLabel(connected, last)} ok={connected && Boolean(last?.ok)} />],
          [
            'KV 저장소',
            <>
              <Mark text={storeLabel(connected, kv)} ok={connected && Boolean(kv?.ok)} />
              {connected && <small className={kv?.error ? 'error' : undefined}>{kv ? kv.error ?? (kv.updatedAt ? <At iso={kv.updatedAt} label="마지막 동기화" /> : '아직 동기화한 적이 없습니다') : '진단을 돌리면 확인합니다'}</small>}
            </>,
          ],
          ['GitHub 웹훅', connected ? events[0] ? <At iso={events[0].at} label="최근 수신" /> : NO_EVENT : need],
          ...RANKS.map(({ id, short }) => {
            const { label, seen, alive } = signalOf(id, agents, now)
            return [
              `${short} 신호`,
              connected ? (
                <>
                  <span className={alive ? 'badge on' : 'badge'}>{label}</span>
                  {seen && <small><At iso={seen} label="마지막 하트비트" /></small>}
                </>
              ) : need,
            ] as const
          }),
        ]}
      />
      {setup && (
        <section className="setup" aria-labelledby="setup-title">
          <h4 id="setup-title">아직 설정이 남았어요</h4>
          <ol aria-label="남은 설정">
            <li>
              <p><b>① 웹훅 등록</b> <span className={setup.webhook ? 'badge on' : 'badge'}>{setup.webhook ? '완료' : '남음'}</span></p>
              {!setup.webhook && (
                <>
                  <div className="setup-url">
                    <code>{WEBHOOK_URL}</code>
                    <button type="button" aria-label="웹훅 등록 주소 복사" onClick={copy}>복사</button>
                  </div>
                  <small>GitHub 저장소의 Settings &gt; Webhooks &gt; Add webhook에 이 주소를 넣습니다. Content type은 application/json, Secret은 서버 비밀값과 같은 값, 개별 이벤트는 Pull requests·Check runs·Deployment statuses입니다.</small>
                </>
              )}
            </li>
            <li>
              <p><b>② AI 연결 코드</b> <span className={setup.agent ? 'badge on' : 'badge'}>{setup.agent ? '완료' : '남음'}</span></p>
              {!setup.agent && <small>위의 ‘AI 연결’에서 코드를 만들어 그 AI의 비밀값 칸에만 넣습니다.</small>}
            </li>
            <li>
              <p><b>③ 확인</b></p>
              <small>‘진단 다시 돌리기’를 눌러 소식과 신호가 들어오는지 봅니다.</small>
            </li>
          </ol>
        </section>
      )}
      <button type="button" disabled={!connected} aria-busy={running} aria-describedby="diagnose-note" onClick={() => void run()}>
        {running ? '진단하는 중' : '진단 다시 돌리기'}
      </button>
      <p id="diagnose-note" className="note">{connected ? '서버를 한 번 더 읽기만 하고, 지시나 일정은 쓰지 않습니다.' : '실시간 연결을 켠 뒤에 돌릴 수 있습니다.'}</p>
      <AutoTriage kv={token} setKv={setKv} announce={announce} />
    </article>
  )
}
