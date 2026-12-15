# Todo 앱

React(Vite) + Express + Supabase(PostgreSQL)로 만든 Todo 앱. 기획은 [PRD.md](PRD.md), 도구 선택 근거는 [선택-근거.md](선택-근거.md)를 본다.

## 준비
Node.js 22 이상이 필요하다(개발 환경 v26). 처음 한 번만 실행한다.

```powershell
npm run install:all
```

### 1. Supabase 프로젝트 만들기 (직접 해야 함)
1. https://supabase.com 에서 가입하고 새 프로젝트를 만든다. 이때 정하는 **데이터베이스 비밀번호**를 기억해 둔다.
2. 프로젝트 대시보드 위쪽의 **Connect** 버튼에서 **Session pooler** 연결 문자열(포트 5432)을 복사한다. (메뉴 이름은 바뀔 수 있다)
3. 문자열의 `[YOUR-PASSWORD]` 자리에 비밀번호를 넣는다. 비밀번호에 `@`, `:`, `/`, `#` 같은 기호가 있으면 URL 인코딩(예: `@` → `%40`)해야 한다.

### 2. `server/.env` 채우기
`server/.env`가 없으면 `server/.env.example`을 복사해서 만든다.

- `DATABASE_URL`: 위에서 만든 연결 문자열. **비밀번호가 들어 있으므로 채팅·Git·스크린샷에 올리지 않는다.**
- `SESSION_SECRET`: 32자 이상 무작위 문자열(짧거나 없으면 서버가 시작하지 않는다).

```powershell
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

- `DB_SSL_CA_PATH`(선택): Supabase CA 인증서 파일 경로. 주면 DB 서버 신원까지 검증한다. 없으면 암호화만 하고 경고가 뜬다.

서버를 처음 시작하면 표가 자동으로 만들어지고, 모든 표에 RLS(행 수준 보안)가 켜진다. 이 설정이 있어야 공개 Data API로 `users`의 비밀번호 해시가 새지 않는다.

## 실행
```powershell
npm run dev
```
브라우저에서 http://localhost:5173 을 연다. API 서버는 3001번 포트에서 돌고, 개발 중에는 Vite가 `/api` 요청을 그쪽으로 넘긴다. 처음 접속하면 회원가입 화면이 나오고, 가입하면 같은 이름의 담당자가 생긴다. 내가 맡은 할 일만 수정할 수 있다.

빌드한 화면을 서버 하나로 보려면 `npm start` 후 http://localhost:3001 을 연다.

연결이 안 되면 서버가 "DB에 연결하거나 표를 만들지 못했습니다"를 출력하고 종료한다. `DATABASE_URL`(비밀번호 포함), 인터넷 연결, Supabase 프로젝트가 일시 정지 상태인지(무료 플랜은 오래 안 쓰면 정지될 수 있음)를 확인한다.

## 폴더
- `server/` Express API, `schema.sql`(서버 시작 때 자동 실행), `db.js`(DB 접근은 이 파일에 모음)
- `client/` React 화면
- 데이터는 Supabase에 저장된다. 로컬에는 비밀값이 든 `server/.env`만 있고 Git에는 올라가지 않는다.

## Windows 참고
Application Control 정책이 Rollup의 네이티브 파일을 막는 PC에서도 돌도록, `client/package.json`의 `overrides`로 Rollup을 WASM 버전(`@rollup/wasm-node`)으로 바꿔 두었다.
