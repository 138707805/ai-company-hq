// 보안센터 분석실의 순수 함수. 네트워크를 쓰지 않고, 비밀번호를 추측하거나 해시를 되돌리는 기능은 두지 않는다.
import { kstMinute } from '../logic'

export type Row = [label: string, value: string]

/** 바이트 하나를 글자 하나로 옮긴다. TextDecoder의 latin1은 windows-1252라서 0x80~0x9f가 달라진다. */
const ascii = (bytes: Uint8Array) => bytes.reduce((text, byte) => text + String.fromCharCode(byte), '')
const toHex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
/** 잘못된 UTF-8이면 null */
function toText(bytes: Uint8Array): string | null {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return null
  }
}
const kst = (ms: number) => (Math.abs(ms) <= 8.64e15 - 9 * 3_600_000 ? `${kstMinute(ms)} KST` : '시각으로 읽을 수 없는 값')

/* 해시 */

export interface Hashes {
  sha256: string
  sha512: string
}
export async function hash(data: Uint8Array<ArrayBuffer>): Promise<Hashes> {
  const [sha256, sha512] = await Promise.all(['SHA-256', 'SHA-512'].map(async (name) => toHex(new Uint8Array(await crypto.subtle.digest(name, data)))))
  return { sha256, sha512 }
}

/** 붙여넣은 값의 공백과 대소문자를 정리해 견준다. 값의 길이로 SHA-256인지 SHA-512인지 가린다. */
export function compareHash(pasted: string, { sha256, sha512 }: Hashes): 'match' | 'mismatch' | 'invalid' {
  const value = pasted.replace(/\s/g, '').toLowerCase()
  if (!/^([\da-f]{64}|[\da-f]{128})$/.test(value)) return 'invalid'
  return value === (value.length === 64 ? sha256 : sha512) ? 'match' : 'mismatch'
}

/* 파일 시그니처 */

export interface FileKind {
  name: string
  /** 이 형식에 어울리는 확장자. 첫 번째가 대표다. */
  ext: string[]
  /** 브라우저가 미리 보여 줄 수 있는 이미지의 형식 */
  image?: string
}
const PNG: FileKind = { name: 'PNG 이미지', ext: ['png', 'apng'], image: 'image/png' }
const JPEG: FileKind = { name: 'JPEG 이미지', ext: ['jpg', 'jpeg', 'jpe', 'jfif'], image: 'image/jpeg' }

/** [시작 위치, latin1로 본 앞부분, 형식]. 위에서부터 먼저 맞는 것을 쓴다. */
const SIGNATURES: [number, string, FileKind][] = [
  [0, '\x89PNG\r\n\x1a\n', PNG],
  [0, '\xff\xd8\xff', JPEG],
  [0, 'GIF87a', { name: 'GIF 이미지', ext: ['gif'], image: 'image/gif' }],
  [0, 'GIF89a', { name: 'GIF 이미지', ext: ['gif'], image: 'image/gif' }],
  [8, 'WEBP', { name: 'WebP 이미지', ext: ['webp'], image: 'image/webp' }],
  [8, 'WAVE', { name: 'WAV 음성', ext: ['wav'] }],
  [0, '%PDF-', { name: 'PDF 문서', ext: ['pdf', 'ai'] }],
  [0, 'HWP Document File', { name: 'HWP 3 문서', ext: ['hwp'] }],
  [0, '{\\rtf', { name: 'RTF 문서', ext: ['rtf', 'doc'] }],
  [0, '\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1', { name: 'OLE 문서(HWP 5·옛 오피스)', ext: ['hwp', 'hwt', 'doc', 'xls', 'ppt', 'msg', 'msi', 'dot', 'xlt', 'pps', 'db'] }],
  [0, 'MZ', { name: 'Windows 실행 파일(EXE·DLL)', ext: ['exe', 'dll', 'sys', 'scr', 'com', 'cpl', 'ocx', 'efi', 'drv'] }],
  [0, '\x7fELF', { name: 'Linux 실행 파일(ELF)', ext: ['elf', 'so', 'o', 'bin', 'ko'] }],
  [0, '\xcf\xfa\xed\xfe', { name: 'macOS 실행 파일(Mach-O)', ext: ['dylib', 'bundle', 'o', 'macho'] }],
  [0, '#!', { name: '실행 스크립트', ext: ['sh', 'bash', 'zsh', 'py', 'pl', 'rb', 'js', 'mjs', 'command'] }],
  [4, 'ftypqt', { name: 'QuickTime 영상', ext: ['mov', 'qt'] }],
  [4, 'ftypheic', { name: 'HEIC 이미지', ext: ['heic', 'heif'] }],
  [4, 'ftypmif1', { name: 'HEIF 이미지', ext: ['heic', 'heif', 'avif'] }],
  [4, 'ftypavif', { name: 'AVIF 이미지', ext: ['avif'], image: 'image/avif' }],
  [4, 'ftyp', { name: 'MP4 영상·음성', ext: ['mp4', 'm4a', 'm4v', 'm4b', '3gp', 'mov'] }],
  [0, '\x1a\x45\xdf\xa3', { name: 'WebM·MKV 영상', ext: ['webm', 'mkv', 'mka'] }],
  [0, 'ID3', { name: 'MP3 음성', ext: ['mp3'] }],
  [0, '\x1f\x8b', { name: 'GZIP 압축', ext: ['gz', 'tgz', 'svgz'] }],
  [0, '7z\xbc\xaf\x27\x1c', { name: '7z 압축', ext: ['7z'] }],
  [0, 'Rar!\x1a\x07', { name: 'RAR 압축', ext: ['rar'] }],
]
/** ZIP 안의 이름으로 문서 형식을 가린다. 맞는 것이 없으면 그냥 ZIP이다. 확장자가 zip이면 그대로 둔다. */
const ZIPS: [string, FileKind][] = [
  ['application/hwp+zip', { name: 'HWPX 문서', ext: ['hwpx', 'hwtx', 'zip'] }],
  ['word/document.xml', { name: 'DOCX 문서', ext: ['docx', 'docm', 'dotx', 'zip'] }],
  ['xl/workbook.xml', { name: 'XLSX 문서', ext: ['xlsx', 'xlsm', 'xltx', 'zip'] }],
  ['ppt/presentation.xml', { name: 'PPTX 문서', ext: ['pptx', 'pptm', 'ppsx', 'zip'] }],
  ['AndroidManifest.xml', { name: 'Android 앱(APK)', ext: ['apk', 'zip'] }],
  ['META-INF/MANIFEST.MF', { name: 'Java 묶음(JAR)', ext: ['jar', 'war', 'zip'] }],
]
const ZIP: FileKind = { name: 'ZIP 압축', ext: ['zip', 'odt', 'ods', 'odp', 'epub', 'xpi', 'ipa', 'kmz', 'cbz'] }

export function detectType(bytes: Uint8Array): FileKind | null {
  const head = ascii(bytes.subarray(0, 4096))
  if (/^PK(\x03\x04|\x05\x06|\x07\x08)/.test(head)) {
    // 파일 이름은 맨 앞 항목과 끝의 목록(중앙 디렉터리)에 압축되지 않은 채로 있다.
    const names = head + ascii(bytes.subarray(-65_536))
    return ZIPS.find(([name]) => names.includes(name))?.[1] ?? ZIP
  }
  return SIGNATURES.find(([at, magic]) => head.startsWith(magic, at))?.[2] ?? null
}

const KNOWN_EXT = new Set([...SIGNATURES.map(([, , kind]) => kind), ...ZIPS.map(([, kind]) => kind), ZIP].flatMap((kind) => kind.ext))
/** 시그니처가 있을 수도, 없을 수도 있는 확장자. 없다고 의심하지 않는다. */
const LOOSE_EXT = new Set(['sh', 'bash', 'zsh', 'py', 'pl', 'rb', 'js', 'mjs', 'command', 'mp3', 'com', 'bin', 'db', 'sys', 'drv', 'o', 'bundle', 'ai', 'mov', 'qt'])

export type Verdict = 'match' | 'disguised' | 'unknown'
/** 실제 형식과 확장자를 견준다. 형식을 몰라도 확장자에 시그니처가 있어야 하면 의심한다. */
export function checkExtension(fileName: string, kind: FileKind | null): Verdict {
  const ext = /\.([^.]+)$/.exec(fileName)?.[1].toLowerCase() ?? ''
  if (!kind) return KNOWN_EXT.has(ext) && !LOOSE_EXT.has(ext) ? 'disguised' : 'unknown'
  return kind.ext.includes(ext) ? 'match' : 'disguised'
}

/* 이미지 메타데이터 */

const EXIF_TAGS: Record<number, string> = {
  0x010f: '카메라 제조사', 0x0110: '카메라 모델', 0x0131: '소프트웨어', 0x0132: '수정일시', 0x013b: '작성자', 0x8298: '저작권',
  0x9003: '촬영일시', 0x9004: '디지털화일시', 0xa434: '렌즈',
}
const EXIF_IFD = 0x8769
const GPS_IFD = 0x8825
const clip = (text: string) => text.replace(/\p{Cc}+/gu, ' ').trim().slice(0, 300)

/** TIFF 머리에서 시작하는 EXIF. 문자열 태그와 위치 정보가 있는지만 읽는다. */
function readExif(data: Uint8Array): Row[] {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  const little = view.getUint16(0) === 0x4949
  const rows: Row[] = []
  const readIfd = (at: number, nested: boolean) => {
    const count = Math.min(view.getUint16(at, little), 200)
    for (let i = 0; i < count; i++) {
      const entry = at + 2 + i * 12
      const tag = view.getUint16(entry, little)
      const value = view.getUint32(entry + 8, little)
      if (tag === EXIF_IFD && !nested) readIfd(value, true)
      if (tag === GPS_IFD) rows.push(['위치 정보(GPS)', '들어 있음. 공개하기 전에 지우세요'])
      if (!EXIF_TAGS[tag] || view.getUint16(entry + 2, little) !== 2) continue
      const size = view.getUint32(entry + 4, little)
      const start = size <= 4 ? entry + 8 : value
      const text = clip(new TextDecoder().decode(data.subarray(start, start + Math.min(size, 1000))))
      if (text) rows.push([EXIF_TAGS[tag], text])
    }
  }
  readIfd(view.getUint32(4, little), false)
  return rows
}

/** 깨진 파일은 범위를 벗어난 읽기에서 멈추고, 그때까지 읽은 것만 남긴다. */
function safely(read: () => void) {
  try {
    read()
  } catch (error) {
    if (!(error instanceof RangeError)) throw error
  }
}

function readJpeg(bytes: Uint8Array, rows: Row[]) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  for (let at = 2; view.getUint8(at) === 0xff && rows.length < 40; ) {
    const marker = view.getUint8(at + 1)
    if (marker === 0xff) {
      at++ // 표식 앞의 채움 바이트
      continue
    }
    if (marker === 0xda) return // 여기부터 압축된 그림이다.
    const size = view.getUint16(at + 2)
    const body = bytes.subarray(at + 4, at + 2 + size)
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) rows.push(['이미지 크기', `${view.getUint16(at + 7)}×${view.getUint16(at + 5)}px`])
    if (marker === 0xe1 && ascii(body.subarray(0, 6)) === 'Exif\0\0') safely(() => rows.push(...readExif(body.subarray(6))))
    at += 2 + size
  }
}

function readPng(bytes: Uint8Array, rows: Row[]) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  for (let at = 8; at < bytes.length && rows.length < 40; ) {
    const size = view.getUint32(at)
    const type = ascii(bytes.subarray(at + 4, at + 8))
    const body = bytes.subarray(at + 8, at + 8 + Math.min(size, 65_536))
    if (type === 'IHDR') rows.push(['이미지 크기', `${view.getUint32(at + 8)}×${view.getUint32(at + 12)}px`])
    if (type === 'tIME') rows.push(['수정일시', kst(Date.UTC(view.getUint16(at + 8), view.getUint8(at + 10) - 1, view.getUint8(at + 11), view.getUint8(at + 12), view.getUint8(at + 13)))])
    if (type === 'eXIf') safely(() => rows.push(...readExif(body)))
    if (type === 'tEXt' || type === 'iTXt') {
      const [key, ...rest] = (type === 'tEXt' ? ascii(body) : new TextDecoder().decode(body)).split('\0')
      rows.push([clip(key), clip(rest.join(' ')) || '빈 값'])
    }
    if (type === 'IEND') return
    at += 12 + size
  }
}

/** PNG와 JPEG에서 읽을 수 있는 크기, 촬영 정보, 글자 정보를 꺼낸다. */
export function readMetadata(bytes: Uint8Array, kind: FileKind | null): Row[] {
  const rows: Row[] = []
  if (kind === PNG) safely(() => readPng(bytes, rows))
  if (kind === JPEG) safely(() => readJpeg(bytes, rows))
  return rows
}

/* 메일 헤더 */

export interface Finding {
  level: 'pass' | 'warn' | 'info'
  label: string
  detail: string
}

/** 접힌 줄을 펴고, 본문이 시작되는 빈 줄에서 멈춘다. */
function parseHeaders(raw: string): [name: string, value: string][] {
  const head = raw.replace(/\r\n?/g, '\n').trimStart().split(/\n[ \t]*\n/)[0]
  return head
    .replace(/\n[ \t]+/g, ' ')
    .split('\n')
    .flatMap((line) => {
      const at = line.indexOf(':')
      return at > 0 && !/\s/.test(line.slice(0, at)) ? [[line.slice(0, at).toLowerCase(), line.slice(at + 1).trim().slice(0, 4000)] as [string, string]] : []
    })
}
const ADDRESS = /[^\s<>"'(),;:]+@([^\s<>"'(),;:]+)/
/** 꺾쇠 안의 주소를 먼저 보고, 없으면 처음 나오는 주소를 쓴다. */
function addressOf(value: string) {
  const angled = /<([^<>]*)>[^<>]*$/.exec(value)
  const [address, domain] = ADDRESS.exec(angled ? angled[1] : value) ?? []
  return address ? { address, domain: domain.toLowerCase(), name: angled ? value.slice(0, angled.index) : '' } : null
}
/** 조직 도메인. shortcut: 공용 접미사 목록 없이 co.kr 같은 두 단계만 안다. 틀리는 도메인이 나오면 목록을 넣는다. */
function orgOf(domain: string) {
  const parts = domain.split('.')
  return parts.slice(/^(co|or|go|ac|ne|re|com|net|org|gov|edu)$/.test(parts.at(-2) ?? '') && parts.at(-1)!.length === 2 ? -3 : -2).join('.')
}

/** 간이 판정이다. 헤더는 꾸밀 수 있으므로 통과가 안전을 뜻하지 않는다. */
export function checkMailHeader(raw: string): Finding[] {
  const headers = parseHeaders(raw)
  const all = (name: string) => headers.filter(([key]) => key === name).map(([, value]) => value)
  if (!headers.length) throw new Error('헤더를 찾지 못했습니다. ‘이름: 값’ 꼴의 원문을 붙여넣어 주세요.')
  const out: Finding[] = []
  const add = (level: Finding['level'], label: string, detail: string) => out.push({ level, label, detail })

  const from = addressOf(all('from')[0] ?? '')
  if (!from) add('warn', 'From', '보낸 사람 주소를 읽을 수 없습니다')
  else if (all('from').length > 1) add('warn', 'From', `From이 ${all('from').length}개입니다. 정상 메일은 하나입니다`)
  else add('info', 'From', from.address)
  const shown = from && ADDRESS.exec(from.name)
  if (from && shown && orgOf(shown[1].toLowerCase()) !== orgOf(from.domain)) add('warn', '표시 이름', `이름에는 ${shown[0]}, 실제 주소는 ${from.address}입니다`)
  if (from && /(^|\.)xn--/.test(from.domain)) add('warn', '도메인 글자', `${from.domain}은 비슷한 글자로 꾸민 도메인일 수 있습니다`)

  for (const [label, name] of [['Return-Path', 'return-path'], ['Reply-To', 'reply-to']]) {
    const value = all(name)[0]
    const other = value === undefined ? null : addressOf(value)
    if (!other) add('info', label, value === undefined ? '없음' : '주소가 비어 있습니다')
    else if (!from) add('info', label, other.address)
    else if (orgOf(other.domain) === orgOf(from.domain)) add('pass', label, `${other.domain}, From과 같은 도메인입니다`)
    else add('warn', label, `${other.address}, From(${from.domain})과 도메인이 다릅니다`)
  }

  // 받는 서버는 결과를 맨 위에 붙인다. 아래쪽 것은 보낸 사람이 꾸며 넣었을 수 있어 보지 않는다.
  const [results = '', ...ignored] = all('authentication-results').map((value) => value.replace(/\([^()]*\)/g, ' '))
  for (const method of ['spf', 'dkim', 'dmarc']) {
    let found = [...results.matchAll(new RegExp(`(?:^|[\\s;])${method}\\s*=\\s*(\\w+)`, 'gi'))].map((m) => m[1].toLowerCase())
    if (method === 'spf' && !found.length) found = all('received-spf').slice(0, 1).map((value) => value.split(/\s/)[0].toLowerCase())
    const label = method.toUpperCase()
    if (!found.length) add('info', label, '결과가 없습니다')
    else add(found.includes('pass') ? 'pass' : 'warn', label, found.join(', '))
  }
  if (ignored.length) add('info', 'Authentication-Results', `${ignored.length + 1}개 가운데 맨 위 것만 봤습니다`)

  // Received는 위로 갈수록 나중이다. 오래된 것부터 본다.
  const hops = all('received').reverse()
  const times = hops.map((hop) => Date.parse(hop.slice(hop.lastIndexOf(';') + 1).replace(/\([^()]*\)/g, ' '))).filter((ms) => !Number.isNaN(ms))
  add(hops.length ? 'info' : 'warn', 'Received 홉', hops.length ? `${hops.length}번 거쳤습니다` : '전달 기록이 없습니다')
  if (times.length) {
    const minutes = Math.round((times.at(-1)! - times[0]) / 60_000)
    const back = times.some((ms, i) => i > 0 && ms < times[i - 1] - 5 * 60_000) // 서버 시계 오차 5분은 봐준다.
    add(back ? 'warn' : 'info', '전달 시간', back ? '중간에 시간이 거꾸로 갑니다' : `${kst(times[0])} → ${kst(times.at(-1)!)}, ${minutes}분`)
  }

  const sent = Date.parse((all('date')[0] ?? '').replace(/\([^()]*\)/g, ' '))
  if (Number.isNaN(sent)) add('warn', 'Date', '보낸 시각이 없거나 읽을 수 없습니다')
  else if (times.length && Math.abs(times[0] - sent) > 86_400_000) add('warn', 'Date', `${kst(sent)}, 첫 전달 시각과 하루 넘게 다릅니다`)
  else add('pass', 'Date', kst(sent))
  const id = all('message-id')[0]
  add(id && ADDRESS.test(id) ? 'pass' : 'warn', 'Message-ID', id ? clip(id) : '없습니다')
  return out
}

/* 디코더 */

export interface Decoded {
  size: number
  /** UTF-8 글자가 아니면 null */
  text: string | null
  hex: string
}
const decoded = (bytes: Uint8Array): Decoded => ({ size: bytes.length, text: toText(bytes), hex: toHex(bytes.subarray(0, 512)) })

function base64Bytes(input: string, name: string) {
  const text = input.replace(/\s/g, '').replaceAll('-', '+').replaceAll('_', '/').replace(/={1,2}$/, '')
  if (!text) throw new Error(`${name}에 풀 내용이 없습니다.`)
  if (!/^[A-Za-z\d+/]+$/.test(text)) throw new Error(`${name}에 Base64에 없는 글자가 있습니다.`)
  if (text.length % 4 === 1) throw new Error(`${name}의 길이가 맞지 않습니다. 끝이 잘리지 않았는지 확인해 주세요.`)
  return Uint8Array.from(atob(text), (c) => c.charCodeAt(0))
}
export const decodeBase64 = (input: string) => decoded(base64Bytes(input, '입력'))

export function decodeHex(input: string): Decoded {
  const text = input.replace(/0x|[\s:,]/gi, '')
  if (!/^[\da-f]+$/i.test(text)) throw new Error('0~9와 a~f로만 된 Hex를 넣어 주세요.')
  if (text.length % 2) throw new Error('Hex 글자 수가 홀수입니다. 한 글자가 빠졌는지 확인해 주세요.')
  return decoded(Uint8Array.from(text.match(/../g)!, (pair) => parseInt(pair, 16)))
}

/** 커밋이나 메시지에 섞이면 안 되는 값의 꼴. 숫자·글자 수는 각 서비스가 쓰는 접두사와 길이를 따른다. */
const SECRETS: [name: string, pattern: RegExp][] = [
  ['비밀키 블록', /-----BEGIN (?:[A-Z]+ )*PRIVATE KEY-----/g],
  ['GitHub 토큰', /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pa[t]_\w{40,})/g],
  ['AI API 키', /\bsk-[A-Za-z0-9_-]{20,}/g],
  ['Google API 키', /\bAIza[\w-]{35}/g],
  ['AWS 액세스 키', /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g],
  ['Slack 토큰', /\bxox[abeprs]-[A-Za-z0-9-]{10,}/g],
  ['JWT', /\beyJ[\w-]{8,}\.eyJ[\w-]{8,}\.[\w-]*/g],
  ['이름이 수상한 대입', /\b[\w-]*(?:api[_-]?key|secret|token|passwd|password)[\w-]*["']?\s*[:=]\s*["']?(?!\$|process\.|env\.)[^\s"',;]{12,}/gi],
]
/** 찾은 값은 앞 네 글자만 남기고 가린다. 한 자리는 먼저 맞은 꼴 하나로만 센다. */
export function findSecrets(text: string): Row[] {
  const taken: { start: number; end: number; name: string; value: string }[] = []
  for (const [name, pattern] of SECRETS)
    for (const { 0: value, index: start } of text.matchAll(pattern)) {
      const end = start + value.length
      if (!taken.some((t) => start < t.end && t.start < end)) taken.push({ start, end, name, value })
    }
  return taken.sort((a, b) => a.start - b.start).map(({ start, name, value }) => [`${text.slice(0, start).split('\n').length}번째 줄`, `${name} · ${value.slice(0, 4)}…(${value.length}자)`])
}

export interface Jwt {
  header: string
  payload: string
  /** exp, nbf, iat를 한국 시간으로 */
  times: Row[]
  state: '만료됨' | '아직 유효 시작 전' | '만료 전' | '만료 시각 없음'
}
const CLAIMS: Row[] = [['exp', '만료(exp)'], ['nbf', '유효 시작(nbf)'], ['iat', '발급(iat)']]

/** 구조만 푼다. 서명은 검증하지 않는다. */
export function decodeJwt(input: string, now: number): Jwt {
  const parts = input.trim().replace(/^bearer\s+/i, '').split('.')
  if (parts.length !== 3) throw new Error(`JWT는 점(.)으로 나뉜 세 부분이어야 합니다. 지금은 ${parts.length}부분입니다.`)
  const [header, payload] = ['header', 'payload'].map((name, i): Record<string, unknown> => {
    let value: unknown
    const text = toText(base64Bytes(parts[i], name))
    try {
      value = JSON.parse(text ?? '')
    } catch {
      /* 아래에서 함께 알린다 */
    }
    if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error(`${name}가 JSON이 아닙니다.`)
    return value as Record<string, unknown>
  })
  const ms = (claim: string) => (typeof payload[claim] === 'number' ? payload[claim] * 1000 : null)
  const [exp, nbf] = [ms('exp'), ms('nbf')]
  return {
    header: JSON.stringify(header, null, 2),
    payload: JSON.stringify(payload, null, 2),
    times: CLAIMS.flatMap(([claim, label]): Row[] => (claim in payload ? [[label, ms(claim) === null ? '숫자가 아닙니다' : kst(ms(claim)!)]] : [])),
    state: exp !== null && exp <= now ? '만료됨' : nbf !== null && nbf > now ? '아직 유효 시작 전' : exp === null ? '만료 시각 없음' : '만료 전',
  }
}
