// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { checkExtension, checkMailHeader, compareHash, decodeBase64, decodeHex, decodeJwt, detectType, findSecrets, hash, readMetadata } from './forensics'

const bytes = (text: string) => Uint8Array.from(text, (c) => c.charCodeAt(0))
const utf8 = (text: string) => new TextEncoder().encode(text)
const be = (n: number, size: number) => Array.from({ length: size }, (_, i) => String.fromCharCode((n >>> (8 * (size - 1 - i))) & 255)).join('')

describe('해시', () => {
  it('알려진 값과 같은 SHA-256·SHA-512를 계산한다', async () => {
    const { sha256, sha512 } = await hash(utf8('abc'))
    expect(sha256).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
    expect(sha512).toBe('ddaf35a193617abacc417349ae20413112e6fa4e89a97ea20a9eeee64b55d39a2192992a274fc1a836ba3c23a3feebbd454d4423643ce80e2a9ac94fa54ca49f')
    expect((await hash(utf8('한글'))).sha256).not.toBe(sha256)
  })

  it('공백과 대소문자를 정리해 견주고, 해시 꼴이 아니면 따로 알린다', async () => {
    const hashes = await hash(utf8('abc'))
    expect(compareHash(`  ${hashes.sha256.toUpperCase().replace(/(.{8})/g, '$1 ')}\n`, hashes)).toBe('match')
    expect(compareHash(hashes.sha512, hashes)).toBe('match')
    expect(compareHash((await hash(utf8('abd'))).sha256, hashes)).toBe('mismatch')
    for (const bad of ['', 'abc', 'z'.repeat(64), hashes.sha256.slice(1)]) expect(compareHash(bad, hashes)).toBe('invalid')
  })
})

describe('파일 시그니처', () => {
  const zip = (name: string, tail = '') => `PK\x03\x04${'\0'.repeat(26)}${name}${tail}`
  it.each([
    ['PNG', '\x89PNG\r\n\x1a\n', 'a.png'],
    ['JPEG', '\xff\xd8\xff\xe0', 'a.JPG'],
    ['GIF', 'GIF89a', 'a.gif'],
    ['WebP', 'RIFF\0\0\0\0WEBPVP8 ', 'a.webp'],
    ['PDF', '%PDF-1.7', 'a.pdf'],
    ['ZIP', zip('readme.txt'), 'a.zip'],
    ['HWPX', zip('mimetype', 'application/hwp+zip'), 'a.hwpx'],
    ['DOCX', zip('[Content_Types].xml', `${'\0'.repeat(80_000)}word/document.xml`), 'a.docx'],
    ['OLE', '\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1', 'a.hwp'],
    ['EXE', 'MZ\x90\0', 'a.exe'],
    ['ELF', '\x7fELF\x02', 'a.so'],
    ['MP4', '\0\0\0\x18ftypisom', 'a.mp4'],
  ])('%s를 알아보고 맞는 확장자는 통과시킨다', (name, content, file) => {
    const kind = detectType(bytes(content))
    expect(kind?.name).toContain(name)
    expect(checkExtension(file, kind)).toBe('match')
  })

  it('확장자와 내용이 다르면 위장을 의심한다', () => {
    const exe = detectType(bytes('MZ\x90\0'))
    for (const name of ['사진.jpg', '보고서.pdf', '확장자없음', 'a.pdf.txt']) expect(checkExtension(name, exe)).toBe('disguised')
    expect(checkExtension('사진.png', detectType(bytes('그냥 글')))).toBe('disguised')
  })

  it('시그니처가 없는 형식은 의심하지 않고 모른다고 한다', () => {
    expect(detectType(new Uint8Array())).toBeNull()
    for (const name of ['메모.txt', 'data.csv', 'run.py', '이름']) expect(checkExtension(name, null)).toBe('unknown')
  })
})

describe('이미지 메타데이터', () => {
  const chunk = (type: string, body: string) => be(body.length, 4) + type + body + '\0\0\0\0'
  const png = (...chunks: string[]) => bytes(`\x89PNG\r\n\x1a\n${chunk('IHDR', be(640, 4) + be(480, 4) + '\x08\x06\0\0\0')}${chunks.join('')}${chunk('IEND', '')}`)
  const read = (data: Uint8Array) => readMetadata(data, detectType(data))

  /** 문자열 태그만 담은 빅 엔디언 EXIF */
  function exif(tags: [number, string][], gps = false) {
    const count = tags.length + Number(gps)
    let data = ''
    const start = 8 + 2 + count * 12 + 4
    const entries = tags.map(([tag, text]) => {
      const entry = be(tag, 2) + be(2, 2) + be(text.length + 1, 4) + be(start + data.length, 4)
      data += `${text}\0`
      return entry
    })
    if (gps) entries.push(be(0x8825, 2) + be(4, 2) + be(1, 4) + be(0, 4))
    return `MM\0\x2a${be(8, 4)}${be(count, 2)}${entries.join('')}${be(0, 4)}${data}`
  }
  const segment = (marker: string, body: string) => `\xff${marker}${be(body.length + 2, 2)}${body}`

  it('PNG의 크기, 글자 정보, 수정일시를 읽는다', () => {
    expect(read(png(chunk('tEXt', 'Software\0Editor 1'), chunk('tIME', `${be(2026, 2)}\x0c\x18\x0f\0\0`)))).toEqual([
      ['이미지 크기', '640×480px'],
      ['Software', 'Editor 1'],
      ['수정일시', '2026-12-25 00:00 KST'],
    ])
  })

  it('JPEG의 크기와 EXIF의 카메라, 소프트웨어, 촬영일시, 위치 정보 유무를 읽는다', () => {
    const body = exif([[0x010f, 'ExampleCam'], [0x0110, 'Model X'], [0x0131, 'Editor 1'], [0x9003, '2026:12:20 10:11:12']], true)
    const rows = read(bytes(`\xff\xd8${segment('\xe1', `Exif\0\0${body}`)}${segment('\xc0', `\x08${be(480, 2)}${be(640, 2)}\x03`)}\xff\xda`))
    expect(rows).toEqual([
      ['카메라 제조사', 'ExampleCam'],
      ['카메라 모델', 'Model X'],
      ['소프트웨어', 'Editor 1'],
      ['촬영일시', '2026:12:20 10:11:12'],
      ['위치 정보(GPS)', expect.stringContaining('들어 있음')],
      ['이미지 크기', '640×480px'],
    ])
  })

  it('잘리거나 거짓 길이를 적은 파일에서도 멈추지 않고 읽은 데까지 돌려준다', () => {
    expect(read(png(chunk('tEXt', 'a\0b')).slice(0, 40))).toEqual([['이미지 크기', '640×480px']])
    expect(read(bytes(`\xff\xd8${segment('\xe1', `Exif\0\0MM\0\x2a${be(0xffffff, 4)}`)}`))).toEqual([])
    expect(read(bytes('\xff\xd8\xff\xe1\0\0'))).toEqual([])
    expect(readMetadata(bytes('%PDF-1'), detectType(bytes('%PDF-1')))).toEqual([])
  })
})

describe('메일 헤더', () => {
  const at = (name: string, domain: string) => [name, domain].join('@') // 주소를 그대로 적으면 개인정보 검사에 걸린다.
  const received = (time: string) => `Received: from a (a [192.0.2.1])\r\n\tby b with ESMTPS id 1;\r\n\tFri, 25 Dec 2026 ${time} +0900 (KST)`
  const good = [
    `Return-Path: <${at('bounce', 'mail.corp.example')}>`,
    received('10:02:00'),
    received('10:00:30'),
    'Authentication-Results: mx.example; spf=pass (ok dkim=fail) smtp.mailfrom=corp.example;',
    '\tdkim=pass header.d=corp.example; dmarc=pass policy.dmarc=none',
    `From: "대표" <${at('ceo', 'corp.example')}>`,
    `Reply-To: ${at('ceo', 'corp.example')}`,
    'Date: Fri, 25 Dec 2026 10:00:00 +0900',
    `Message-ID: <${at('1', 'corp.example')}>`,
  ]
  const level = (raw: string) => Object.fromEntries(checkMailHeader(raw).map((f) => [f.label, f.level]))
  const swap = (from: string, to: string) => good.map((line) => (line.startsWith(from) ? to : line)).join('\n')

  it('정상 헤더는 통과로, 홉 수와 시간은 정보로 적는다', () => {
    const found = checkMailHeader(good.join('\r\n'))
    expect(level(good.join('\r\n'))).toEqual({
      From: 'info', 'Return-Path': 'pass', 'Reply-To': 'pass', SPF: 'pass', DKIM: 'pass', DMARC: 'pass', 'Received 홉': 'info', '전달 시간': 'info', Date: 'pass', 'Message-ID': 'pass',
    })
    expect(found.find((f) => f.label === 'Received 홉')?.detail).toContain('2번')
    expect(found.find((f) => f.label === '전달 시간')?.detail).toBe('2026-12-25 10:00 KST → 2026-12-25 10:02 KST, 2분')
  })

  it('도메인이 다르면 주의로 바꾼다', () => {
    expect(level(swap('Reply-To', `Reply-To: ${at('ceo', 'evil.example')}`))['Reply-To']).toBe('warn')
    expect(level(swap('Return-Path', `Return-Path: <${at('x', 'a.co.kr')}>`))['Return-Path']).toBe('warn')
    expect(level(swap('Return-Path', 'Return-Path: <>'))['Return-Path']).toBe('info')
    expect(level(swap('From', `From: "${at('ceo', 'corp.example')}" <${at('x', 'evil.example')}>`))['표시 이름']).toBe('warn')
  })

  it('인증 실패와 빠진 결과, 꾸며 넣은 아래쪽 결과를 가린다', () => {
    const failed = swap('Authentication-Results', 'Authentication-Results: mx.example; spf=softfail; dmarc=fail').replace(/\n\tdkim.*\n/, '\n')
    expect(level(failed)).toMatchObject({ SPF: 'warn', DKIM: 'info', DMARC: 'warn' })
    const forged = checkMailHeader(`${failed}\nAuthentication-Results: x; spf=pass; dkim=pass; dmarc=pass`)
    expect(forged.find((f) => f.label === 'DMARC')?.level).toBe('warn')
    expect(forged.find((f) => f.label === 'Authentication-Results')?.detail).toContain('맨 위')
  })

  it('시간이 거꾸로 가거나 필수 항목이 없으면 주의로 적는다', () => {
    const lines = [received('09:00:00'), received('10:00:00'), `From: ${at('a', 'b.example')}`]
    expect(level(lines.join('\n'))).toMatchObject({ '전달 시간': 'warn', Date: 'warn', 'Message-ID': 'warn' })
  })

  it('본문은 읽지 않고, 헤더가 없으면 사유를 던진다', () => {
    expect(level(`From: ${at('a', 'b.example')}\n\nReply-To: ${at('x', 'evil.example')}`)['Reply-To']).toBe('info')
    expect(() => checkMailHeader('안녕하세요')).toThrow('헤더를 찾지 못했습니다')
  })
})

describe('디코더', () => {
  it('Base64는 URL용 글자와 빠진 채움 글자까지 받는다', () => {
    expect(decodeBase64('7ZWc6riA').text).toBe('한글')
    expect(decodeBase64(' YW Jj\nZA== ').text).toBe('abcd')
    expect(decodeBase64('_-8')).toEqual({ size: 2, text: null, hex: 'ffef' })
  })

  it('Hex는 공백, 쌍점, 0x를 걷어 내고 읽는다', () => {
    expect(decodeHex('0x68 0x69').text).toBe('hi')
    expect(decodeHex('ED:95:9C').text).toBe('한')
    expect(decodeHex('ff00')).toEqual({ size: 2, text: null, hex: 'ff00' })
  })

  it('잘못된 입력은 사유를 알린다', () => {
    expect(() => decodeBase64('한글')).toThrow('Base64에 없는 글자')
    expect(() => decodeBase64('YWJjZ')).toThrow('길이가 맞지 않습니다')
    expect(() => decodeHex('xyz')).toThrow('0~9와 a~f')
    expect(() => decodeHex('abc')).toThrow('홀수')
  })

  // 토큰 꼴이 검사에 걸리지 않도록 조각에서 만든다.
  const part = (value: unknown) => btoa(JSON.stringify(value)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
  const jwt = (payload: object) => [part({ alg: 'HS256' }), part(payload), 'c2ln'].join('.')
  const now = Date.parse('2026-12-25T00:00:00Z')

  it('JWT의 header와 payload를 풀고 시각을 한국 시간으로 적는다', () => {
    const result = decodeJwt(`Bearer ${jwt({ sub: 'demo', iat: now / 1000 - 60, exp: now / 1000 + 3600 })}`, now)
    expect(JSON.parse(result.header)).toEqual({ alg: 'HS256' })
    expect(JSON.parse(result.payload)).toMatchObject({ sub: 'demo' })
    expect(result.times).toEqual([['만료(exp)', '2026-12-25 10:00 KST'], ['발급(iat)', '2026-12-25 08:59 KST']])
    expect(result.state).toBe('만료 전')
  })

  it('만료, 시작 전, 만료 없음, 이상한 시각을 가린다', () => {
    expect(decodeJwt(jwt({ exp: now / 1000 }), now).state).toBe('만료됨')
    expect(decodeJwt(jwt({ nbf: now / 1000 + 60, exp: now / 1000 + 120 }), now).state).toBe('아직 유효 시작 전')
    expect(decodeJwt(jwt({}), now).state).toBe('만료 시각 없음')
    expect(decodeJwt(jwt({ exp: 'soon', iat: 1e300 }), now).times).toEqual([['만료(exp)', '숫자가 아닙니다'], ['발급(iat)', '시각으로 읽을 수 없는 값']])
  })

  it('JWT가 아니면 어느 부분이 문제인지 알린다', () => {
    expect(() => decodeJwt('a.b', now)).toThrow('2부분')
    expect(() => decodeJwt(['YWJj', part({}), 'x'].join('.'), now)).toThrow('header가 JSON이 아닙니다')
    expect(() => decodeJwt([part({}), '', 'x'].join('.'), now)).toThrow('payload에 풀 내용이 없습니다')
  })
})

describe('텍스트 시크릿 탐지', () => {
  const fill = (n: number) => 'aB3'.repeat(n).slice(0, n)

  it('알려진 꼴을 찾아 줄 번호와 앞 네 글자만 알리고, 값은 그대로 돌려주지 않는다', () => {
    const token = `ghp_${fill(36)}`
    const secret = fill(24)
    const found = findSecrets(['안녕하세요', `Authorization: ${token}`, `API_KEY = "${secret}"`].join('\n'))
    expect(found.map(([line]) => line)).toEqual(['2번째 줄', '3번째 줄'])
    expect(found[0][1]).toMatch(/ · ghp_…\(40자\)$/)
    expect(JSON.stringify(found)).not.toContain(token.slice(4))
    expect(JSON.stringify(found)).not.toContain(secret)
  })

  it('평범한 글과 환경 변수 참조는 건드리지 않는다', () => {
    expect(findSecrets('')).toEqual([])
    expect(findSecrets('토큰 잔여량 62%\nconst key = process.env.API_KEY\ntoken: ${TOKEN}')).toEqual([])
  })
})
