# Todo 앱

React(Vite) + Express + Supabase(Auth·PostgreSQL). 할 일 CRUD, 드래그 정렬, 담당자 색상, 마감 임박 표시, 검색.

## 구조(보안 원칙)

```
브라우저(React) ──/api──▶ Express 서버 ──사용자 토큰(JWT)──▶ Supabase (Auth + RLS가 켜진 DB)
```

- 화면은 **백엔드 API(`/api`)에만** 요청한다. 화면 코드에는 Supabase 주소·키가 없다.
- 로그인은 **Supabase Auth**. 서버가 대신 호출하고, 토큰은 화면이 읽을 수 없는 httpOnly 쿠키에만 둔다.
- 서버는 **로그인한 사용자의 토큰**으로 Supabase를 호출한다. 그래서 DB의 **RLS 정책**이 실제로 적용되고, 각 사용자는 **자기 할 일만** 조회·추가·수정·삭제할 수 있다. (할 일마다 `owner_id`에 소유 사용자를 기록)
- RLS를 우회하는 `service_role`/`secret` 키는 쓰지 않는다. 서버에 넣으면 시작을 거부한다.
- 키는 `server/.env`에만 둔다(`.gitignore`로 커밋 제외).

## 준비

### 1. Supabase 설정 (직접 해야 함)

1. [supabase.com](https://supabase.com)에서 프로젝트를 만든다(무료).
2. **SQL Editor**에서 [`supabase/schema.sql`](supabase/schema.sql) 전체를 붙여 넣고 **Run** 한다.
   - 표·RLS 정책·권한을 만든다. 맨 위의 `DROP`은 이전 버전 표(`users`, `session`, 옛 `todos`)를 지우므로, 지워도 되는 테스트 데이터일 때만 실행한다.
3. **Authentication → Providers → Email**에서 `Confirm email`을 정한다.
   - 개발 중 바로 쓰려면 **끄기**. 켜 두면 가입 후 메일의 링크를 눌러야 로그인된다.
4. **Project Settings → API Keys**에서 **Project URL**과 **공개용 키**(`anon` 또는 `publishable`)를 복사한다.
   - `service_role`/`secret` 키는 복사하지 않는다.

### 2. `server/.env` 채우기

[`server/.env.example`](server/.env.example)을 `server/.env`로 복사해 채운다.

```
PORT=3001
SUPABASE_URL=https://<프로젝트-ref>.supabase.co
SUPABASE_ANON_KEY=<공개용 키>
```

키를 채팅·커밋·스크린샷에 올리지 않는다. 확인:

```powershell
npm run check-supabase --prefix server
```

로그인 없이 접근이 막혀 있는지(RLS), 표·함수가 만들어졌는지, 이메일 확인 설정이 무엇인지 알려 준다.

## 실행

```powershell
npm run install:all
npm run dev
```

화면 http://localhost:5173 (개발), 서버 http://localhost:3001. 배포용은 `npm run build` 후 `npm start`로 http://localhost:3001 한 곳에서 제공한다.

## 폴더

- `client/` React 화면 (`api.js`가 `/api`만 호출)
- `server/` Express 서버 (`supabase.js` 클라이언트 생성, `index.js` API)
- `supabase/schema.sql` 표·RLS 정책(대시보드에서 1회 실행)

## 담당자에 대해

담당자(이름·색상)는 **사용자마다 따로** 만드는 이름표다. 내 할 일에만 붙일 수 있고 다른 사용자에게는 보이지 않는다. (할 일을 다른 사용자에게 넘기는 기능은 "자기 할 일만 접근" 규칙과 맞지 않아 없앴다.)

## Windows 참고

Windows 응용 프로그램 제어 정책이 서명 없는 네이티브 `.node` 파일을 막는 PC가 있다. 이 프로젝트는 네이티브 모듈 없이 동작하도록 `client/package.json`에서 Rollup을 WASM 버전으로 바꿔 쓴다.
