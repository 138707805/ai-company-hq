import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react'
import { checkExtension, checkMailHeader, compareHash, decodeBase64, decodeHex, decodeJwt, detectType, findSecrets, hash, readMetadata, type Hashes, type Row } from '../lib/forensics'
import { Chips } from './Projects'

// shortcut: Web Crypto는 나눠서 해시할 수 없어 파일을 통째로 메모리에 올린다. 더 큰 파일이 필요하면 조각 해시를 직접 구현한다.
const MAX_FILE = 512 * 1024 * 1024
const size = (n: number) => `${n.toLocaleString('ko-KR')}바이트`

/** 파일 고르기와 끌어다 놓기. 읽은 내용은 이 화면 안에서만 쓴다. */
function FilePick({ label, onRead }: { label: string; onRead: (file: File, bytes: Uint8Array<ArrayBuffer>) => void }) {
  const [error, setError] = useState('')
  const latest = useRef<File>(null)
  async function read(file?: File) {
    if (!file) return
    latest.current = file
    setError('')
    if (file.size > MAX_FILE) return setError('512MB보다 큰 파일은 열 수 없습니다.')
    try {
      const bytes = new Uint8Array(await file.arrayBuffer())
      if (latest.current === file) onRead(file, bytes) // 먼저 고른 큰 파일이 늦게 끝나 덮어쓰지 않게 한다.
    } catch {
      setError('파일을 읽지 못했습니다. 폴더가 아닌 파일인지 확인해 주세요.')
    }
  }
  return (
    <label
      className="drop"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault()
        read(e.dataTransfer.files[0])
      }}
    >
      {label}
      <input type="file" onChange={(e) => read(e.target.files?.[0])} />
      {error && <small className="error" role="alert">{error}</small>}
    </label>
  )
}

const Rows = ({ rows }: { rows: Row[] }) => (
  <dl>
    {rows.map(([label, value], i) => (
      <div key={i}>
        <dt>{label}</dt>
        <dd>{value}</dd>
      </div>
    ))}
  </dl>
)

const Tool = ({ title, note, children }: { title: string; note: string; children: ReactNode }) => (
  <article className="card" aria-label={title}>
    <h3>{title}</h3>
    <p>{note}</p>
    {children}
  </article>
)

const COMPARE = { match: '일치합니다', mismatch: '일치하지 않습니다', invalid: 'SHA-256(64자)이나 SHA-512(128자) 값이 아닙니다' }

function HashTool() {
  const [text, setText] = useState('')
  const [result, setResult] = useState<{ name: string; hashes: Hashes } | null>(null)
  const [pasted, setPasted] = useState('')
  const run = useRef(0)
  async function compute(name: string, bytes: Uint8Array<ArrayBuffer>) {
    const id = ++run.current
    const hashes = bytes.length || name !== '텍스트' ? await hash(bytes) : null // 텍스트를 지우면 결과도 비운다.
    if (id === run.current) setResult(hashes && { name, hashes })
  }
  const verdict = result && pasted.trim() ? compareHash(pasted, result.hashes) : null
  return (
    <Tool title="해시 계산과 비교" note="텍스트나 파일의 SHA-256·SHA-512를 계산하고 받은 값과 견줍니다.">
      <label>
        텍스트
        <textarea
          rows={3}
          value={text}
          onChange={(e) => {
            setText(e.target.value)
            compute('텍스트', new TextEncoder().encode(e.target.value))
          }}
        />
      </label>
      <FilePick label="또는 파일(끌어다 놓아도 됩니다)" onRead={(file, bytes) => compute(file.name, bytes)} />
      {result && <Rows rows={[['대상', result.name], ['SHA-256', result.hashes.sha256], ['SHA-512', result.hashes.sha512]]} />}
      <label>
        비교할 해시값
        <input className="code" value={pasted} onChange={(e) => setPasted(e.target.value)} autoComplete="off" spellCheck={false} />
      </label>
      <p role="status">{verdict && <span className={verdict === 'match' ? 'badge on' : 'badge warn'}>{COMPARE[verdict]}</span>}</p>
    </Tool>
  )
}

function FileTool() {
  const [file, setFile] = useState<{ name: string; rows: Row[]; disguised: boolean; verdict: string; preview?: Blob } | null>(null)
  const [url, setUrl] = useState('')
  useEffect(() => {
    if (!file?.preview) return
    const next = URL.createObjectURL(file.preview)
    setUrl(next)
    return () => {
      URL.revokeObjectURL(next)
      setUrl('')
    }
  }, [file])

  function inspect({ name, size: length }: File, bytes: Uint8Array<ArrayBuffer>) {
    const kind = detectType(bytes)
    const verdict = checkExtension(name, kind)
    setFile({
      name,
      disguised: verdict === 'disguised',
      verdict: { match: '확장자와 일치', disguised: '위장 의심', unknown: '판별할 수 없음' }[verdict],
      rows: [['파일', name], ['크기', size(length)], ['실제 형식', kind?.name ?? '알려진 시그니처가 없습니다(텍스트일 수 있음)'], ...readMetadata(bytes, kind)],
      preview: kind?.image ? new Blob([bytes], { type: kind.image }) : undefined,
    })
  }
  return (
    <Tool title="파일 시그니처·메타데이터" note="확장자가 아니라 파일 앞부분의 바이트로 형식을 가리고, JPEG·PNG의 촬영 정보를 읽습니다.">
      <FilePick label="파일(끌어다 놓아도 됩니다)" onRead={inspect} />
      <p role="status">
        {file && <span className={file.disguised ? 'badge warn' : 'badge on'}>{file.verdict}</span>}
        {file?.disguised && ' 확장자와 실제 내용이 다릅니다. 출처를 확인하기 전에는 열지 마세요.'}
      </p>
      {file && <Rows rows={file.rows} />}
      {url && <img src={url} alt={`${file!.name} 미리보기`} />}
    </Tool>
  )
}

/** 입력이 비어 있으면 null, 읽지 못하면 사유를 돌려준다. */
function attempt<T>(input: string, read: () => T): { value?: T; error?: string } | null {
  if (!input.trim()) return null
  try {
    return { value: read() }
  } catch (error) {
    return { error: (error as Error).message }
  }
}

const LEVEL = { pass: ['on', '통과'], warn: ['warn', '주의'], info: ['', '정보'] } as const

function MailTool() {
  const [raw, setRaw] = useState('')
  const result = attempt(raw, () => checkMailHeader(raw))
  return (
    <Tool title="메일 헤더 간이 판별" note="간이 판정이며 보증이 아닙니다. 헤더는 꾸밀 수 있어, 통과해도 안전하다는 뜻은 아닙니다.">
      <label>
        메일 헤더 원문
        <textarea className="code" rows={5} value={raw} onChange={(e) => setRaw(e.target.value)} spellCheck={false} />
      </label>
      {result?.error && <p className="error" role="alert">{result.error}</p>}
      {result?.value && (
        <ul className="findings">
          {result.value.map((f, i) => (
            <li key={i}>
              <span className={`badge ${LEVEL[f.level][0]}`}>{LEVEL[f.level][1]}</span>
              <p>
                <b>{f.label}</b> {f.detail}
              </p>
            </li>
          ))}
        </ul>
      )}
    </Tool>
  )
}

const MODES = ['Base64', 'Hex', 'JWT'] as const

function DecodeTool({ now }: { now: number }) {
  const [mode, setMode] = useState<(typeof MODES)[number]>('Base64')
  const [input, setInput] = useState('')
  const bytes = mode === 'JWT' ? null : attempt(input, () => (mode === 'Hex' ? decodeHex(input) : decodeBase64(input)))
  const jwt = mode === 'JWT' ? attempt(input, () => decodeJwt(input, now)) : null
  const error = bytes?.error ?? jwt?.error
  return (
    <Tool title="디코더" note="Base64·Hex·JWT의 구조만 풉니다. 서명을 검증하거나 암호를 풀지 않습니다.">
      <Chips label="디코더 형식" value={mode} onChange={(v) => v && setMode(v)} options={MODES.map((m) => [m, m])} />
      <label>
        디코드할 값
        <textarea className="code" rows={4} value={input} onChange={(e) => setInput(e.target.value)} spellCheck={false} />
      </label>
      {error && <p className="error" role="alert">{error}</p>}
      {bytes?.value && (
        <>
          <pre tabIndex={0}>{bytes.value.text ?? bytes.value.hex}</pre>
          <p>{size(bytes.value.size)}{bytes.value.text === null && ' · 글자가 아니어서 앞부분을 Hex로 보여 줍니다'}</p>
        </>
      )}
      {jwt?.value && (
        <>
          <p>
            <span className={jwt.value.state === '만료됨' ? 'badge warn' : 'badge'}>{jwt.value.state}</span> 서명은 검증하지 않았습니다
          </p>
          <Rows rows={jwt.value.times} />
          <h4>header</h4>
          <pre tabIndex={0}>{jwt.value.header}</pre>
          <h4>payload</h4>
          <pre tabIndex={0}>{jwt.value.payload}</pre>
        </>
      )}
    </Tool>
  )
}

function SecretTool() {
  const [text, setText] = useState('')
  const found = findSecrets(text)
  return (
    <Tool title="텍스트 시크릿 탐지" note="올리거나 보내기 전에 글이나 코드에 키·토큰이 섞였는지 봅니다. 알려진 꼴만 찾으므로 0건이 안전을 보증하지는 않습니다.">
      <label>
        검사할 텍스트
        <textarea className="code" rows={5} value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} />
      </label>
      <p role="status">{text.trim() && <span className={found.length ? 'badge warn' : 'badge on'}>시크릿 의심 {found.length}건</span>}</p>
      {found.length > 0 && <Rows rows={found} />}
    </Tool>
  )
}

export default function Lab({ now, panel }: { now: number; panel: ComponentProps<'section'> }) {
  return (
    <section {...panel} aria-labelledby="lab-title">
      <div className="head">
        <h2 id="lab-title">로컬 포렌식·암호학 분석실</h2>
        <p>이 브라우저 밖으로 아무것도 보내지 않습니다. 넣은 값은 저장하지 않고 화면을 떠나면 사라집니다.</p>
      </div>
      <div className="lab">
        <HashTool />
        <SecretTool />
        <FileTool />
        <MailTool />
        <DecodeTool now={now} />
      </div>
    </section>
  )
}
