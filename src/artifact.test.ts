import { describe, expect, it } from 'vitest'
import { cleanArtifact, cleanArtifacts, embedUrl, isDirectVideo, kindLabel, safeUrl } from './artifact'

describe('결과물 주소 검사', () => {
  it('https 주소와 같은 사이트 안의 경로만 받는다', () => {
    for (const url of ['https://drive.google.com/file/d/abc/view', 'https://cdn.example.com/a.mp4', '/api/files/a.mp4', '/api/files/nk.mp4?x=1']) expect(safeUrl(url), url).toBe(url)
    for (const bad of ['javascript:alert(1)', 'data:video/mp4;base64,AAAA', 'http://example.com/a.mp4', '//evil.example/a', '/\\evil.example/a', 'blob:https://x/y', 'https://user@localhost/a', 'https://', '', 7, null, undefined]) expect(safeUrl(bad), String(bad)).toBeNull()
    expect(safeUrl(' /a ')).toBe('/a') // 앞뒤 빈 칸만 뗀다.
    expect(safeUrl('/' + 'a'.repeat(2100))).toBeNull()
  })

  it('결과물 하나에서 형식이 맞는 것만 남긴다', () => {
    expect(cleanArtifact({ title: '북한 미사일 브리프', kind: 'video', url: 'https://drive.google.com/file/d/abc/view', mime: 'video/mp4', sizeBytes: 7846345, thumbUrl: '/icons/icon-192.png' })).toEqual({
      title: '북한 미사일 브리프',
      kind: 'video',
      url: 'https://drive.google.com/file/d/abc/view',
      mime: 'video/mp4',
      sizeBytes: 7846345,
      thumbUrl: '/icons/icon-192.png',
    })
    expect(cleanArtifact({ title: ' ', kind: 'video', url: '/a.mp4' })).toBeNull()
    expect(cleanArtifact({ title: '영상', kind: 'exe', url: '/a.mp4' })).toBeNull()
    expect(cleanArtifact({ title: '영상', kind: 'video', url: 'javascript:alert(1)' })).toBeNull()
    expect(cleanArtifact({ title: '영상', kind: 'video', url: '/a.mp4', sizeBytes: -1, thumbUrl: 'data:x' })).toEqual({ title: '영상', kind: 'video', url: '/a.mp4' })
    expect(cleanArtifacts({ a: 1 })).toEqual([])
    expect(cleanArtifacts([{ title: '하나', kind: 'link', url: 'https://example.com' }, null, { title: '둘', kind: 'pdf', url: '/api/files/a.pdf' }])).toHaveLength(2)
    expect(cleanArtifacts(Array.from({ length: 12 }, (_, i) => ({ title: `결과 ${i}`, kind: 'link', url: `https://example.com/${i}` })))).toHaveLength(8)
  })
})

describe('앱 안 미리보기 주소', () => {
  it('Drive 파일과 Docs는 공식 미리보기 주소로 바꾼다', () => {
    expect(embedUrl({ url: 'https://drive.google.com/file/d/1AbC_def-2/view?usp=sharing' })).toBe('https://drive.google.com/file/d/1AbC_def-2/preview')
    expect(embedUrl({ url: 'https://drive.google.com/open?id=1AbC' })).toBe('https://drive.google.com/file/d/1AbC/preview')
    expect(embedUrl({ url: 'https://drive.google.com/uc?export=download&id=1AbC' })).toBe('https://drive.google.com/file/d/1AbC/preview')
    expect(embedUrl({ url: 'https://docs.google.com/document/d/DOC1/edit' })).toBe('https://docs.google.com/document/d/DOC1/preview')
    expect(embedUrl({ url: '/api/files/a.pdf' })).toBe('/api/files/a.pdf')
    expect(embedUrl({ url: 'https://example.com/a.pdf' })).toBeNull()
  })

  it('영상은 직접 재생할 수 있는지 가린다', () => {
    expect(isDirectVideo({ url: '/api/files/nk.mp4' })).toBe(true)
    expect(isDirectVideo({ url: 'https://cdn.example.com/a.webm?x=1' })).toBe(true)
    expect(isDirectVideo({ url: 'https://cdn.example.com/stream', mime: 'video/mp4' })).toBe(true)
    expect(isDirectVideo({ url: 'https://drive.google.com/file/d/abc/view' })).toBe(false)
    expect(isDirectVideo({ url: 'https://example.com/a.jpg' })).toBe(false)
  })

  it('종류마다 이름이 있다', () => {
    expect(['video', 'image', 'pdf', 'doc', 'link'].map((k) => kindLabel(k as never))).toEqual(['영상', '이미지', 'PDF', '문서', '링크'])
  })
})
