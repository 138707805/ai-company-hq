import { useEffect, useState } from 'react'
import { signalLeft } from '../acting'
import { AIS, MCP_AIS, MCP_PATH, MUSE_LIMIT, aiName, guide, isMcpAi, mcpGuide, owners, taskReports, type AssistantId, type Report } from '../agents'
import type { ViewProps } from '../App'
import Artifacts from '../Artifacts'
import { divisionName } from '../commands'
import { focusSoon } from '../focus'
import { copyPlain } from '../handover'
import { PROVIDERS, VENICE_NOTE, VENICE_URL } from '../providers'
import { qaItemOf } from '../relay'
import { memoOf, senderOf } from '../sender'
import { useProviders } from '../useProviders'
import { dutyOf } from './Acting'
import { At } from './Live'
import { External } from './Projects'
import RelayBar, { AutoRelaySwitch } from './Relay'
import { QaRequest, Realtime } from './Unit'

const SHOWN = 10
const STATES: Record<Report['state'], string> = { doing: '진행 중', done: '보고됨', failed: '실패' }
const TIMES: Record<Report['state'], string> = { doing: '시작한 시각', done: '보고 받은 시각', failed: '실패한 시각' }

/** 보고 글. 부서 이름(`[정보부] …`)으로 시작하면 이름만 발신자 칩으로 뗀다. */
function Memo({ text }: { text: string }) {
  const memo = memoOf(text)
  return <p>{memo !== text && <><span className="badge">[{senderOf({ note: text })}]</span> </>}{memo}</p>
}

/** 설명 속 `Authorization: Bearer <…>` 부분만 코드 모양으로 보여 준다. 백틱 문자는 글에 남기지 않는다. */
export function NoteText({ note }: { note: string }) {
  return <>{note.split(/(Authorization: Bearer <[^>]+>)/).map((part, i) => (i % 2 ? <code key={i}>{part}</code> : part))}</>
}

/** 서버가 직접 부르는 무료 AI 5곳의 독립 연동 상태. 등록 여부만 보여 주고 키 값은 담지 않는다. */
function FreeProviders(props: ViewProps) {
  const providers = useProviders(props.kv)
  const stateOf = (id: (typeof PROVIDERS)[number]['id']) => (providers ? (providers[id] ? 'on' : 'off') : 'wait')
  const labelOf = (id: (typeof PROVIDERS)[number]['id']) => (providers ? (providers[id] ? '독립 연동됨' : '미연결') : '확인 전')
  return (
    <article className="card stack" aria-label="0원 무료 AI 독립 연동">
      <h3>
        0원 무료 AI 독립 연동 <small>Cloudflare Pages 서버 시크릿 · 피클 볼트와 따로</small>
      </h3>
      <p className="note">피클이 멈추거나 볼트가 없어도 범용 비서실 서버가 자체적으로 부르는 무료 AI입니다. 시크릿 등록 여부만 불리언으로 보여 주고 키 값은 화면·응답 어디에도 담지 않습니다.</p>
      <ul className="orders provider-list" aria-label="무료 AI 독립 연동 상태">
        {PROVIDERS.map((p) => (
          <li key={p.id} data-provider={p.id}>
            <div>
              <b>{p.name}</b> <span className={`badge ${stateOf(p.id)}`}>{labelOf(p.id)}</span>{' '}
              {p.chat && <span className="badge">채팅 폴백 {p.chat}순위</span>}
              <small>
                {p.unit} — {p.role}
              </small>
              <small className="provider-secret">{p.secret ? `Cloudflare 시크릿 ${p.secret}` : 'Workers AI 바인딩 (시크릿 없음)'}</small>
            </div>
          </li>
        ))}
      </ul>
      <div className="venice-box" role="group" aria-label="Venice AI 비로그인 보조">
        <p>
          <b>Venice AI</b> <span className="badge wait">비로그인 전용 · 공개 정보만</span> <span className="badge">로그인·API 연동 없음</span>
        </p>
        <p className="note">{VENICE_NOTE} 이 앱은 Venice 계정·쿠키·API 키를 저장하거나 전송하지 않습니다.</p>
        <External href={VENICE_URL} label="Venice 열기 (비로그인 · 공개 정보 전용)">
          Venice 열기 (비로그인 · 공개 정보 전용)
        </External>
      </div>
    </article>
  )
}

/** 여러 AI가 맡은 지시와 보고, 그리고 AI마다의 연결. 실시간 연결을 켠 동안에만 있다. */
export default function Agents(props: ViewProps) {
  const { state, live, ask, announce, link, requestQa, now } = props
  const [made, setMade] = useState<{ ai: AssistantId; code: string } | null>(null)
  const [calling, setCalling] = useState('')
  const [refreshing, setRefreshing] = useState(false)
  const { commands = [], reports = [] } = state
  const { acting, queue } = dutyOf(props)
  const board = commands
    .toReversed()
    .filter((c) => !c.done || reports.some((r) => r.command === c.id))
    .slice(0, SHOWN)

  async function connect(ai: AssistantId) {
    const code = await live.setAgent(ai, true)
    if (!code) return
    setMade({ ai, code })
  }
  // 코드 입력칸이 실제로 그려진 뒤에 초점을 옮긴다(느린 기기에서 rAF가 먼저 끝나 초점이 빠지는 것을 막는다).
  useEffect(() => {
    if (made) focusSoon('agent-code')
  }, [made])
  async function cut(ai: AssistantId) {
    if ((await live.setAgent(ai, false)) === null) return
    setMade(null)
    announce(`${aiName(ai)} 연결을 끊었습니다. 그 코드로는 더 읽거나 보고할 수 없습니다.`)
  }
  async function call(path: 'review' | 'research', body: { id: string; text?: string }) {
    setCalling(body.id)
    await live.call(path, body)
    setCalling('')
  }
  async function refresh() {
    setRefreshing(true)
    await live.refresh()
    setRefreshing(false)
  }
  const copy = async (text: string, what: string) => ((await copyPlain(text)) ? announce(`${what} 복사했습니다.`) : announce('복사하지 못했습니다. 브라우저의 클립보드 권한을 확인해 주세요', true))
  const mcpUrl = `${location.origin}${MCP_PATH}`
  const madeMcp = made !== null && isMcpAi(made.ai)

  return (
    <div className="tools">
      <article className="card stack" aria-label="AI 업무 게시판">
        <div className="board-head">
          <h3>AI 업무 게시판</h3>
          <button type="button" aria-label="AI 업무 게시판 새로고침" aria-busy={refreshing} onClick={() => refreshing || void refresh()}>새로고침</button>
          <small>{refreshing ? '새로 받는 중입니다' : live.at && <At iso={live.at} label="마지막 동기화" />}</small>
        </div>
        <p className="note">보고가 오면 GPT가 자동으로 한 번 검수합니다. ‘보완 필요’나 ‘확인 필요’면 CEO 결재 앞에서 막히고, 다시 검수받거나 대표가 사유를 적어 예외로 넘깁니다.</p>
        <AutoRelaySwitch {...props} />
        {board.length ? (
          <ul className="jobs" aria-label="맡긴 지시">
            {board.map((c) => {
              const done = taskReports(c.id, reports).filter((r) => r.state === 'done')
              const review = reports.find((r) => r.command === c.id && r.ai === 'gpt')
              return (
                <li key={c.id}>
                  <p>
                    <b>{c.text}</b> <span className="badge">{divisionName(c.division)}</span>
                  </p>
                  <ul className="results" aria-label={`‘${c.text}’ 결과`}>
                    {owners(c, reports, queue).map((ai) => {
                      const r = reports.find((x) => x.command === c.id && x.ai === ai)
                      return (
                        <li key={ai}>
                          <b>{aiName(ai)}</b> <span className={r ? `badge ${r.state === 'failed' ? 'warn' : 'on'}` : 'badge'}>{r ? STATES[r.state] : '대기'}</span>
                          {r && <small><At iso={r.at} label={TIMES[r.state]} /></small>}
                          {r?.text && <Memo text={r.text} />}
                          {r?.artifacts && r.artifacts.length > 0 && <Artifacts artifacts={r.artifacts} />}
                          {ai === 'gemini' && (!r || r.state === 'failed') && (
                            <button
                              type="button"
                              disabled={calling === c.id}
                              aria-label={`${c.text} Gemini에 보내기`}
                              onClick={() => ask(`이 글을 조사 방법 안내와 함께 구글 Gemini에 보낼까요? ‘${c.text}’ 무료 키로 보낸 글은 구글이 서비스 개선에 쓰고 사람이 읽을 수도 있습니다. 개인정보나 공개하지 않은 내용이 있으면 취소하세요.`, () => void call('research', { id: c.id, text: c.text }))}
                            >
                              {r ? '다시 보내기' : 'Gemini에 보내기'}
                            </button>
                          )}
                        </li>
                      )
                    })}
                    {review && (
                      <li>
                        <b>GPT 검수</b> <span className="badge">참고 의견</span>
                        <small><At iso={review.at} label="검수한 시각" /></small>
                        <p>{review.text}</p>
                      </li>
                    )}
                  </ul>
                  {done.length > 0 && (
                    <button type="button" disabled={calling === c.id} aria-label={`${c.text} GPT 검수 받기`} onClick={() => void call('review', { id: c.id })}>
                      {calling === c.id ? 'GPT가 보는 중' : review ? 'GPT 다시 검수' : 'GPT 검수 받기'}
                    </button>
                  )}
                  {done.length > 0 && <QaRequest item={qaItemOf(c, `${done.map((r) => aiName(r.ai)).join('·')} 보고`)} state={state} link={link} requestQa={requestQa} />}
                  <RelayBar command={c} {...props} />
                </li>
              )
            })}
          </ul>
        ) : (
          <p className="empty">맡긴 지시가 없습니다. 명령창에서 업무 지시를 쓰고 맡길 AI를 고르세요.</p>
        )}
      </article>
      <article className="card stack" aria-label="AI 연결">
        <h3>AI 연결 <Realtime live={live} /></h3>
        <p className="note">위에서부터 권한대행 서열(1~3순위)입니다. 4순위 GPT 닷츠는 아래 MCP 목록에서 OAuth로 연결합니다. 연결한 AI는 맡은 지시와 현황을 읽고 결과와 인수인계 메모만 남길 수 있습니다. 그 내용은 AI를 만든 회사로 전달됩니다.</p>
        <ul className="orders" aria-label="연결할 AI">
          {AIS.map(({ id, name, rank }) => {
            const agent = live.agents.find((a) => a.id === id)
            const left = signalLeft(agent?.seen, now)
            return (
              <li key={id}>
                <div>
                  <span className={id === acting ? 'badge on' : 'badge'}>{rank}순위{id === acting && ' · 지금 총괄'}</span> <b>{name}</b> <span className={agent?.seen ? 'badge on' : 'badge'}>{agent ? (agent.seen ? '다녀감' : '코드만 만듦') : '연결 전'}</span>
                  {agent?.seen && <small><At iso={agent.seen} label="마지막 접속" /> · {left! >= 0 ? `신호 유효 ${Math.ceil(left! / 60_000)}분 남음` : '신호 끊김'}</small>}
                  {id === 'muse' && <small>{MUSE_LIMIT}</small>}
                </div>
                <button type="button" aria-label={`${name} 연결 코드 ${agent ? '다시 ' : ''}만들기`} onClick={() => (agent ? ask(`${name}의 연결 코드를 다시 만들까요? 지금 쓰는 코드는 바로 막힙니다.`, () => void connect(id)) : void connect(id))}>
                  {agent ? '새 코드' : '코드 만들기'}
                </button>
                {agent && <button type="button" aria-label={`${name} 연결 끊기`} onClick={() => ask(`${name} 연결을 끊을까요? 이미 받은 보고는 남습니다.`, () => void cut(id))}>끊기</button>}
              </li>
            )
          })}
        </ul>
        <h4 className="mcp-title">MCP로 연결하는 비서 AI 2종 <small>공용 원격 MCP · GPT 닷츠 4순위 / 어사이드 서열 밖</small></h4>
        <ul className="orders mcp-list" aria-label="MCP 비서 AI">
          {MCP_AIS.map(({ id, name, title, note }) => {
            const agent = live.agents.find((a) => a.id === id)
            const left = signalLeft(agent?.seen, now)
            return (
              <li key={id} className="mcp-ai">
                <div>
                  <p>
                    <span className="badge">MCP</span> <b>{title}</b>{' '}
                    <span className={agent?.seen ? 'badge on' : 'badge wait'}>{agent?.seen ? 'MCP 연결됨' : '연동 준비됨 (미연결)'}</span>{' '}
                    <span className={id === 'dots' ? 'badge on' : 'badge'}>{id === 'dots' ? '4순위 · 서열' : '서열 밖'}</span>{' '}
                    <span className="badge">OAuth 2.1 + PKCE 지원</span>
                  </p>
                  {agent?.seen && <small><At iso={agent.seen} label="마지막 접속" /> · {left! >= 0 ? `신호 유효 ${Math.ceil(left! / 60_000)}분 남음` : '신호 끊김'}</small>}
                  <small className="mcp-url">
                    MCP URL: <code>{mcpUrl}</code>
                    <button type="button" aria-label={`${name} MCP URL 복사`} onClick={() => copy(mcpUrl, 'MCP URL을')}>복사</button>
                  </small>
                  <small><NoteText note={note} /></small>
                  <small>연결 절차: 그 AI의 MCP(커스텀 커넥터)에 위 주소를 넣습니다. OAuth 2.1 + PKCE면 인증을 OAuth로 두고 브라우저 승인 화면에서 대표 승인, Bearer면 HTTP 헤더 Authorization: Bearer &lt;MCP 키&gt;를 넣습니다. 도구는 지시 목록·상태·인수인계 패킷 읽기와 보고 기록·인수인계 메모 5개뿐이고 삭제·결제·발송·전화 도구는 없습니다.</small>
                </div>
                <div className="mcp-actions">
                  <button type="button" aria-label={`${name} MCP 키 ${agent ? '다시 ' : ''}만들기`} onClick={() => (agent ? ask(`${name}의 MCP 키를 다시 만들까요? 지금 쓰는 키는 바로 막힙니다.`, () => void connect(id)) : void connect(id))}>
                    {agent ? '새 키' : 'MCP 키 만들기'}
                  </button>
                  {agent && <button type="button" aria-label={`${name} 연결 끊기`} onClick={() => ask(`${name}의 MCP 키를 끊을까요? 이미 받은 보고는 남습니다.`, () => void cut(id))}>끊기</button>}
                </div>
              </li>
            )
          })}
        </ul>
        {made && (
          <div className="agent-code">
            <label>
              {aiName(made.ai)} {madeMcp ? 'MCP 키' : '연결 코드'}
              <input id="agent-code" readOnly value={made.code} onFocus={(e) => e.target.select()} />
            </label>
            <p className="note">
              {madeMcp
                ? `지금 한 번만 보입니다. 이 키를 ${aiName(made.ai)}의 MCP 설정 HTTP 헤더 Authorization: Bearer 값에 넣고, 키는 대화에 남기지 마세요.`
                : `지금 한 번만 보입니다. 안내문은 ${aiName(made.ai)} 대화에 붙여넣고, 코드는 대화가 아니라 그 AI가 비밀값을 받는 칸에만 넣으세요.`}
            </p>
            <div className="form-actions">
              <button type="button" className="primary" onClick={() => copy(isMcpAi(made.ai) ? mcpGuide(location.origin, made.ai) : guide(location.origin), '안내문을')}>안내문 복사</button>
              <button type="button" onClick={() => copy(made.code, madeMcp ? 'MCP 키를' : '연결 코드를')}>{madeMcp ? '키 복사' : '코드 복사'}</button>
              <button type="button" onClick={() => { setMade(null); focusSoon('live-title') }}>닫기</button>
            </div>
          </div>
        )}
      </article>
      <FreeProviders {...props} />
    </div>
  )
}
