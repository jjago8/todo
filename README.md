# Todo 앱

React(Vite) + Express + SQLite(`node:sqlite`)로 만든 로컬 Todo 앱. 기획은 [PRD.md](PRD.md), 도구 선택 근거는 [선택-근거.md](선택-근거.md)를 본다.

## 준비
Node.js 22.5 이상이 필요하다(개발 환경 v26). 처음 한 번만 실행한다.

```powershell
npm run install:all
```

`server/.env`가 없으면 `server/.env.example`을 복사해서 만든다.

## 실행
```powershell
npm run dev
```
브라우저에서 http://localhost:5173 을 연다. API 서버는 3001번 포트에서 돌고, 개발 중에는 Vite가 `/api` 요청을 그쪽으로 넘긴다.

빌드한 화면을 서버 하나로 보려면 `npm start` 후 http://localhost:3001 을 연다.

## 폴더
- `server/` Express API, `schema.sql`, `db.js`(DB 접근은 이 파일에 모음)
- `client/` React 화면
- 데이터는 `server/data/todo.db`에 저장되고 Git에는 올라가지 않는다.

## Windows 참고
Application Control 정책이 Rollup의 네이티브 파일을 막는 PC에서도 돌도록, `client/package.json`의 `overrides`로 Rollup을 WASM 버전(`@rollup/wasm-node`)으로 바꿔 두었다.
