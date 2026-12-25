# 범용 AI 컴퍼니 — CEO HQ

조직도, 프로젝트, 공모전 마감, 영상 제작 단계, 운영 원칙을 한곳에서 보는 경영 대시보드입니다. 서버 없이 브라우저에서만 동작합니다.

- 버전: `1.0.0`
- 라이브 URL: <https://ai-company-hq-3y8.pages.dev>

## 기능

| 탭 | 내용 |
| --- | --- |
| 개요 | KPI 4개와 조직도. 검수·승인을 기다리는 본부는 금색 선으로 표시합니다. |
| 프로젝트 | 칸반과 리스트 전환, 상태·태그 필터, 진행률·상태 수정, 라이브 링크 |
| 공모전 | 마감 임박순 정렬, D-day 배지, 항목 추가·수정·삭제·완료 |
| 영상제작 | 7단계 파이프라인과 AI 도구 레지스트리 |
| 헌법·SOP | 5대 헌법, 일일·주간 루틴, 매일 새로 시작하는 체크리스트 |

모든 화면에서 다크·라이트 테마를 바꾸고, 전체 데이터를 JSON으로 내보내거나 가져올 수 있습니다.

D-day는 한국 시간 자정을 기준으로 계산합니다. 7일 이내는 빨강, 14일 이내는 노랑, 그 뒤는 초록이고, 마감 시각이 지나면 회색 취소선으로 바뀝니다.

## 기술 스택

Vite, React, TypeScript, Vitest를 씁니다. 외부 라우터, 폰트, CDN, 분석 도구, 유료 API는 쓰지 않습니다. 화면은 자기 도메인 밖으로 요청을 보내지 않습니다.

## 로컬 실행

Node.js 22.22.2 이상이 필요합니다.

```bash
npm ci
npm run dev
```

```bash
npm run test
```

```bash
npm run build
```

빌드 결과는 `dist/`에 생깁니다. Cloudflare Pages에서는 빌드 명령을 `npm run build`, 출력 폴더를 `dist`로 설정합니다. 화면 이동은 `#/projects` 같은 해시로 처리하므로 `_redirects` 파일은 필요 없습니다.

## 저장 데이터

`localStorage`에 `ai-company-hq:v1:` 접두사를 붙여 저장합니다. 기본 샘플은 `src/data.ts`에 있고, 저장소에는 바뀐 값만 들어갑니다.

| 키 | 형식 |
| --- | --- |
| `theme` | `"light"`, `"dark"`, `null`(시스템 설정) |
| `view` | `"kanban"`, `"list"` |
| `projects` | `{ [프로젝트 id]: { status?: "active" \| "review" \| "done", progress?: 0~100 } }` |
| `contests` | `{ items: 공모전[], done: id[], removed: id[] }` |
| `pipeline` | `{ [영상 id]: 0~6 }` (0은 기획, 6은 완료) |
| `checklist` | `{ date: "YYYY-MM-DD", done: id[] }` (한국 날짜) |

공모전 한 건은 `{ id, name, deadline: "YYYY-MM-DDTHH:mm", tags: ("0원" | "승인 필요" | "재제출 가능")[], memo }`입니다. 샘플을 고치면 같은 id로 `items`에 저장해 샘플을 덮습니다.

내보낸 파일은 `{ app: "ai-company-hq", schemaVersion: 1, exportedAt, data }`이고, `data`에 위 키가 모두 들어갑니다. 가져올 때 형식을 검사하며, 맞지 않으면 기존 데이터를 그대로 둡니다.

## 보안 원칙

- 이 저장소와 배포 화면은 공개입니다. 개인정보, 소속, 민감 분야 정보, 토큰, 비공개 저장소의 내용을 넣지 않습니다.
- 샘플에는 공개 가능한 프로젝트 이름, 상태, 마감일만 둡니다. 개인 메모는 각자 브라우저에서 추가합니다.
- 브라우저에 저장한 메모는 서버로 가지 않지만, 내보낸 JSON 파일에는 들어갑니다. 파일을 공유하기 전에 내용을 확인하세요.
- `src/privacy.test.ts`가 소스와 README에서 금지 문구와 개인정보 형식을 검사합니다.
