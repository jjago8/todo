# PRD: Todo 앱

## 1. 개요
내 컴퓨터에서 실행되는 Todo(할 일) 앱. 데이터는 클라우드 DB(Supabase 무료 플랜의 PostgreSQL)에 저장되어 앱을 껐다 켜도 유지된다.

**단계 계획**
- **1단계(완료)**: 로컬 SQLite로 기능을 먼저 완성했다.
- **2단계(진행 중)**: DB를 Supabase(PostgreSQL)로 바꿨다. 선택 근거와 연결 방식은 [선택-근거.md](선택-근거.md)의 "7. 2단계" 참고.

## 2. 목표
- 할 일을 빠르게 추가·조회·완료·삭제할 수 있다.
- 드래그 앤 드롭, 담당자 색상 구분, 마감 임박 표시, 검색으로 할 일을 효율적으로 관리한다.
- 별도 비용 없이(무료 도구만) 로컬에서 동작한다.

## 3. 기능 요구사항

### 3.1 기본 기능 (CRUD)
| 기능 | 설명 |
|---|---|
| 추가 | 제목(필수), 담당자, 마감일을 입력해 할 일 생성 |
| 목록 보기 | 전체 할 일을 목록으로 표시 |
| 완료 표시 | 체크 시 완료 처리(취소선), 다시 체크하면 해제 |
| 삭제 | 할 일 삭제 |

### 3.2 추가 기능
1. **드래그 앤 드롭 이동**
   - 할 일을 끌어서 순서를 바꾸거나 다른 영역(예: 진행 중 ↔ 완료)으로 이동한다.
   - 변경된 순서/상태는 DB에 저장된다.
2. **색상으로 담당자 구분**
   - 담당자마다 고유 색상을 지정하고, 할 일 항목에 해당 색을 표시한다.
   - 담당자별 필터링(선택 사항).
3. **마감 임박 표시**
   - 마감일이 오늘 포함 N일 이내(기본 2일)면 강조 표시(예: 배지/붉은색).
   - 기한이 지난 항목은 별도 "지연" 표시.
4. **검색**
   - 제목(및 담당자) 기준 키워드 검색, 입력 즉시 목록 필터링.

### 3.3 로그인과 권한 (Supabase Auth + RLS)
- **가입·로그인·로그아웃**: 이메일과 비밀번호(8자 이상)로 한다. 인증은 직접 만들지 않고 **Supabase Auth**를 쓴다. 비밀번호는 Supabase가 해시로 관리하며 우리 DB 표에는 없다.
- **로그인 유지**: 서버가 Supabase 토큰(access/refresh)을 httpOnly 쿠키에 보관하고, 만료되면 서버가 갱신한다. 화면 JS는 토큰을 읽을 수 없다.
- **로그인 필요**: 할 일·담당자 API는 모두 로그인한 사용자만 쓸 수 있다.
- **내 것만 접근**: 할 일마다 소유 사용자(`owner_id`)를 기록하고, 로그인한 사용자는 **자기 할 일만** 조회·추가·수정·삭제·순서 변경할 수 있다. 남의 할 일은 목록에 보이지 않고, id를 알아도 "없음"으로 처리된다.
- **RLS로 강제**: 이 규칙은 서버 코드의 `if`가 아니라 DB의 RLS 정책이 지킨다. 서버는 **로그인한 사용자의 토큰**으로 Supabase를 호출하므로 정책이 실제로 적용된다. RLS를 우회하는 `service_role`/`secret` 키로 할 일을 읽고 쓰지 않는다.
- **담당자**: 이름·색상 이름표를 사용자마다 따로 만든다(내 할 일에만 붙일 수 있고 남에게는 보이지 않는다). 할 일을 다른 사용자에게 넘기는 기능은 "자기 할 일만 접근" 규칙과 맞지 않아 없앴다. (이전 버전의 "모두 보기·내가 맡은 것만 수정" 규칙을 대체한다.)

## 4. 데이터 모델 (Supabase PostgreSQL)
표 정의와 RLS 정책은 [supabase/schema.sql](supabase/schema.sql)이며, Supabase 대시보드 SQL Editor에서 한 번 실행한다. 서버는 DDL을 실행하지 않는다. 사용자는 Supabase Auth의 `auth.users`를 그대로 쓴다.
담당자(`assignees`) 1명이 할 일(`todos`) 여러 개를 맡는 1:N 관계이고, 둘 다 `owner_id`로 소유 사용자에 묶인다.

**assignees** (담당자 이름표)
| 열 | 타입 | 설명 |
|---|---|---|
| `id` | integer PK | 자동 증가 |
| `owner_id` | uuid FK → `auth.users` | 소유 사용자. 기본값 `auth.uid()` |
| `name` | text NOT NULL | 이름(1~30자), `(owner_id, name)` 유일 |
| `color` | text NOT NULL | 색상 코드 `#RRGGBB` |

**todos** (할 일)
| 열 | 타입 | 설명 |
|---|---|---|
| `id` | integer PK | 자동 증가 |
| `owner_id` | uuid FK → `auth.users` | 소유 사용자. 기본값 `auth.uid()`(클라이언트가 정하지 않음) |
| `title` | text NOT NULL | 제목(1~200자) |
| `done` | boolean NOT NULL DEFAULT false | 완료 여부 |
| `due_date` | date | 마감일, 없으면 NULL |
| `assignee_id` | integer FK | `assignees.id`, 비울 수 있음(내 담당자만 가능) |
| `position` | integer NOT NULL | 드래그 정렬 순서(트리거가 사용자별 맨 아래로 부여) |
| `created_at` / `updated_at` | timestamptz | 생성·수정 시각(수정 시각은 트리거가 갱신) |

**RLS 정책**: 두 표 모두 RLS를 켜고(FORCE 포함) `authenticated` 역할에게만 SELECT/INSERT/UPDATE/DELETE를 허용하며, 모든 정책이 `owner_id = auth.uid()`를 요구한다. 할 일의 INSERT/UPDATE는 `assignee_id`가 내 담당자일 때만 허용한다. `anon`(로그인 안 함)에는 권한이 없다.

- 담당자 삭제 시 할 일은 남기고 `assignee_id`만 비운다(`ON DELETE SET NULL`). 사용자 삭제 시 그 사용자의 데이터도 지운다(`ON DELETE CASCADE`).
- 마감 임박 여부는 저장하지 않고 `due_date`를 오늘과 비교해 계산한다.

## 5. 비기능 요구사항
- **저장소**: Supabase(무료 플랜). 브라우저는 Express 서버 API(`/api`)만 호출하고 Supabase를 직접 호출하지 않는다. Supabase 주소와 공개용(anon/publishable) 키는 서버 `.env`에만 둔다. 상세 근거는 [선택-근거.md](선택-근거.md) 참고.
- **비용**: 무료 오픈소스/무료 플랜 도구만 사용.
- **보안/설정**: 비밀값·설정값은 `.env`에 두고 `.gitignore`에 등록한다. 대신 `.env.example`을 제공한다. 서버는 `service_role`/`secret` 키가 설정되면 시작을 거부한다.
- **인증**: Supabase Auth(검증된 서비스)를 쓴다. 가입·로그인에는 시도 횟수 제한(express-rate-limit)을 둔다.
- **환경**: 로컬 실행(localhost), Windows 지원.

## 6. 기술 스택 (확정)
- 백엔드: Node.js + Express, `@supabase/supabase-js`(사용자 토큰으로 호출), `cookie-parser`
- DB·인증: Supabase(PostgreSQL + Auth + RLS)
- 프론트엔드: React + Vite
- 드래그 앤 드롭: dnd-kit
- 시도 제한: express-rate-limit, 설정: dotenv

**폴더 구조**
```
todo/
├─ server/     Express API (index.js, supabase.js, check-supabase.js)
├─ client/     React + Vite 화면 (/api만 호출)
├─ supabase/   schema.sql (표·RLS 정책, 대시보드에서 1회 실행)
└─ package.json  (두 프로젝트를 함께 실행하는 스크립트)
```

## 7. 화면 구성 (초안)
- 로그인 화면: 로그인 / 회원가입 탭(이메일·비밀번호)
- 상단: 내 이메일·로그아웃, 검색창, 담당자 필터
- 입력 영역: 제목 / 담당자 선택 / 마감일 / 추가 버튼
- 담당자 관리: 이름·색상으로 추가, 삭제
- 목록 영역: 드래그 가능한 항목 (체크박스, 제목, 담당자 색상, 마감 배지, 삭제 버튼)

## 8. 범위 제외 (현재 버전)
- 비밀번호 찾기, 소셜 로그인, 관리자 기능, 사용자 간 할 일 공유·넘기기, 알림(푸시/이메일), 모바일 앱

## 9. 성공 기준
- 앱을 종료 후 재실행해도 할 일, 순서, 완료 상태, 담당자 색상이 유지된다.
- 4개 CRUD 기능과 4개 추가 기능이 모두 동작한다.
- 저장소에 비밀값이 커밋되지 않는다.
- 로그인하지 않으면 할 일을 볼 수도 없다.
- 다른 사용자의 할 일은 화면에서도, 서버 요청으로도, 공개 키로 Supabase를 직접 호출해도 조회·수정·삭제할 수 없다(RLS).
- 화면 번들에 Supabase 주소·키가 없고, 서버는 `service_role` 키 없이 동작한다.

## 10. 열린 질문
- 마감 임박 기준을 며칠로 할지 (기본 2일)
- 드래그 앤 드롭 대상: 단순 순서 변경만 할지, 칸반 형태(상태 칼럼)까지 갈지
- 이메일 확인(Confirm email)을 켤지 — 개발 중에는 끄는 것을 권장
- 무료 플랜의 비활성 일시 정지 정책 대응 방법
