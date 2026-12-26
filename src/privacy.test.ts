import { expect, it } from 'vitest'
import { APPS, CONTESTS, PROJECTS } from './data'
import self from './privacy.test.ts?raw' // glob은 자기 파일을 빼므로 따로 넣는다.

// 금지어를 그대로 적으면 이 파일이 검색에 걸리므로 유니코드 이스케이프로 쓴다.
const RULES = {
  '민감 분야·소속': /\uC704\uC131|\uAD70|\uAD6D\uBC29|\uC9C1\uC7A5|\uBD80\uB300/,
  '실명 전체': /\uC774\uBC94\uC6A9/,
  '개인정보 항목 이름': /\uC0DD\uB144\uC6D4\uC77C|\uC8FC\uBBFC\s?(\uB4F1\uB85D)?\s?\uBC88\uD638|\uC804\uD654\s?\uBC88\uD638|\uC774\uBA54\uC77C/,
  '전화 형식': /(?<!\d)0\d{1,2}[-. ]?\d{3,4}[-. ]?\d{4}(?!\d)|\+8[2]/,
  '메일 형식': /[\w.+-]+@[\w-]+\.\w/,
  '태어난 날 형식': /(?<!\d)(19\d\d|200\d|201\d)[-./]\s?\d{1,2}[-./]\s?\d{1,2}|(?<!\d)\d{6}-[1-4]\d{6}/,
  '토큰·비밀값': /gh[pousr]_\w{20}|github_pa[t]_|sk-[\w-]{20}|AKIA[A-Z\d]{16}|eyJ[\w-]{20}|BEGIN [A-Z ]*PRIVATE KEY/,
}

const files: Record<string, string> = {
  '/src/privacy.test.ts': self,
  ...import.meta.glob<string>(['/src/**/*', '/functions/**/*', '/e2e/**/*', '/public/**/*', '/index.html', '/README.md', '/package.json', '/wrangler.toml'], { query: '?raw', import: 'default', eager: true }),
}

it('공개 파일에 개인정보와 금지 문구가 없다', () => {
  expect(Object.keys(files)).toEqual(expect.arrayContaining(['/README.md', '/index.html', '/src/data.ts', '/src/views/Charter.tsx', '/functions/api/hq.ts', '/functions/api/[[route]].ts']))
  const hits = Object.entries(files).flatMap(([path, text]) =>
    Object.entries(RULES).flatMap(([rule, pattern]) => {
      const match = text.match(pattern)
      return match ? [`${path} [${rule}] ${match[0]}`] : []
    }),
  )
  expect(hits).toEqual([])
})

it('검사 규칙이 실제 위반을 잡아낸다', () => {
  const bad = ['\uC9C1\uC7A5', '\uC774\uBC94\uC6A9', '\uC774\uBA54\uC77C', ['010', '1234', '5678'].join('-'), ['a', 'b.co'].join('@'), ['1999', '01', '02'].join('-'), `ghp_${'a'.repeat(20)}`]
  Object.values(RULES).forEach((rule, i) => expect(bad[i]).toMatch(rule))
  for (const brand of ['범용', '범용 비서실', '범용 AI 컴퍼니']) for (const rule of Object.values(RULES)) expect(brand).not.toMatch(rule)
})

it('코드와 문구에 이모지가 없다', () => {
  // 화살표나 체크 표시처럼 글자로 그려지는 기호는 빼고, 그림으로 그려지는 것만 본다.
  const hits = Object.entries(files).flatMap(([path, text]) => [...text.matchAll(/\p{Emoji_Presentation}|\uFE0F/gu)].map((m) => `${path} ${m[0]}`))
  expect(hits).toEqual([])
})

it('배포 헤더는 마이크를 이 사이트에만 허용한다', () => {
  expect(files['/public/_headers']).toContain('microphone=(self)')
})

it('샘플에 개인 메모가 없고 링크는 모두 https다', () => {
  expect(CONTESTS.every((c) => c.memo === '')).toBe(true)
  expect(PROJECTS.every((p) => !p.url || p.url.startsWith('https://'))).toBe(true)
  expect(APPS.every((a) => [a.live, a.repo, a.mirror ?? 'https://'].every((url) => url.startsWith('https://')))).toBe(true)
})
