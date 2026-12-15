-- Supabase(PostgreSQL)용 스키마. 여러 번 실행해도 안전하다(서버 시작 때 자동 실행됨).
-- SQL Editor에 그대로 붙여 넣어 실행해도 된다.

CREATE TABLE IF NOT EXISTS users (
  id            integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  username      text NOT NULL UNIQUE,
  password_hash text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);

-- 담당자 = 가입한 사용자의 프로필(이름·색상). user_id가 비어 있으면 주인 없는 담당자.
CREATE TABLE IF NOT EXISTS assignees (
  id      integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name    text NOT NULL UNIQUE,
  color   text NOT NULL,
  user_id integer UNIQUE REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS todos (
  id          integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  title       text NOT NULL,
  done        boolean NOT NULL DEFAULT false,
  due_date    date,
  assignee_id integer REFERENCES assignees(id) ON DELETE SET NULL,
  position    integer NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

-- 로그인 세션 저장소(connect-pg-simple 형식)
CREATE TABLE IF NOT EXISTS session (
  sid    varchar NOT NULL PRIMARY KEY,
  sess   json NOT NULL,
  expire timestamp(6) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_todos_position    ON todos(position);
CREATE INDEX IF NOT EXISTS idx_todos_due_date    ON todos(due_date);
CREATE INDEX IF NOT EXISTS idx_todos_assignee_id ON todos(assignee_id);
CREATE INDEX IF NOT EXISTS idx_session_expire    ON session(expire);

-- 보안(중요): Supabase는 public 스키마의 표를 공개 Data API(anon 키)로 노출한다.
-- RLS를 켜고 정책을 만들지 않으면 anon/authenticated 역할은 이 표들을 전혀 읽고 쓸 수 없다.
-- 이 서버는 DB 소유자 계정으로 직접 접속하므로 RLS의 영향을 받지 않는다.
ALTER TABLE users     ENABLE ROW LEVEL SECURITY;
ALTER TABLE assignees ENABLE ROW LEVEL SECURITY;
ALTER TABLE todos     ENABLE ROW LEVEL SECURITY;
ALTER TABLE session   ENABLE ROW LEVEL SECURITY;

-- 겹으로 막기: Supabase 역할이 있을 때만 권한도 회수한다(일반 Postgres에서는 건너뜀).
DO $$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON TABLE users, assignees, todos, session FROM %I', r);
    END IF;
  END LOOP;
END $$;
