-- Todo 앱 스키마 (Supabase Auth + RLS)
-- Supabase 대시보드의 SQL Editor에 통째로 붙여 넣어 한 번 실행한다.
-- 서버(백엔드)는 이 SQL을 실행하지 않는다. DDL 권한이 있는 키를 서버에 두지 않기 위해서다.
--
-- 주의: 맨 위의 DROP은 이전 버전(자체 users/session 표) 표를 지운다. 테스트 데이터만 있는 경우에만 실행하라.
-- 처음 만드는 프로젝트라면 DROP은 아무 일도 하지 않는다.

DROP TABLE IF EXISTS public.session   CASCADE;
DROP TABLE IF EXISTS public.todos     CASCADE;
DROP TABLE IF EXISTS public.assignees CASCADE;
DROP TABLE IF EXISTS public.users     CASCADE;
DROP FUNCTION IF EXISTS public.reorder_todos(integer[]);

-- ===== 표 =====
-- 사용자는 Supabase Auth의 auth.users를 그대로 쓴다. 비밀번호는 Supabase가 관리하며 우리 표에는 없다.

-- 담당자 = 각 사용자가 자기 할 일에 붙이는 이름표(이름·색상). 사용자별로 따로 가진다.
CREATE TABLE public.assignees (
  id       integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  owner_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  name     text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 30),
  color    text NOT NULL CHECK (color ~ '^#[0-9a-fA-F]{6}$'),
  UNIQUE (owner_id, name)
);

CREATE TABLE public.todos (
  id          integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  owner_id    uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  title       text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200),
  done        boolean NOT NULL DEFAULT false,
  due_date    date,
  assignee_id integer REFERENCES public.assignees(id) ON DELETE SET NULL,
  position    integer NOT NULL DEFAULT 0,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_assignees_owner  ON public.assignees(owner_id);
CREATE INDEX idx_todos_owner_pos  ON public.todos(owner_id, position);
CREATE INDEX idx_todos_due_date   ON public.todos(due_date);
CREATE INDEX idx_todos_assignee   ON public.todos(assignee_id);

-- ===== 트리거 =====
-- 새 할 일은 그 사용자의 맨 아래에 놓는다. (SECURITY INVOKER라 RLS가 그대로 적용된다)
CREATE OR REPLACE FUNCTION public.set_todo_position() RETURNS trigger
LANGUAGE plpgsql SET search_path = ''
AS $$
BEGIN
  IF NEW.position IS NULL OR NEW.position = 0 THEN
    SELECT COALESCE(MAX(t.position), 0) + 1 INTO NEW.position
    FROM public.todos t WHERE t.owner_id = NEW.owner_id;
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER trg_todos_position BEFORE INSERT ON public.todos
  FOR EACH ROW EXECUTE FUNCTION public.set_todo_position();

CREATE OR REPLACE FUNCTION public.touch_updated_at() RETURNS trigger
LANGUAGE plpgsql SET search_path = ''
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END $$;

CREATE TRIGGER trg_todos_touch BEFORE UPDATE ON public.todos
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- 순서 저장: 전달한 id 순서대로 position을 1부터 다시 매긴다.
-- SECURITY INVOKER(기본값)라 호출한 사용자의 RLS가 적용되어 남의 할 일은 바뀌지 않는다.
CREATE OR REPLACE FUNCTION public.reorder_todos(ids integer[]) RETURNS void
LANGUAGE sql SET search_path = ''
AS $$
  UPDATE public.todos t SET position = v.pos
  FROM unnest(ids) WITH ORDINALITY AS v(id, pos)
  WHERE t.id = v.id;
$$;

-- ===== 권한 =====
-- 로그인하지 않은 사용자(anon)는 아무것도 못 한다. 로그인한 사용자(authenticated)만 아래 정책 범위에서 접근한다.
REVOKE ALL ON public.assignees, public.todos FROM anon, public;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.assignees, public.todos TO authenticated;

REVOKE EXECUTE ON FUNCTION public.reorder_todos(integer[])  FROM public, anon;
REVOKE EXECUTE ON FUNCTION public.set_todo_position()       FROM public, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.touch_updated_at()        FROM public, anon, authenticated;
GRANT  EXECUTE ON FUNCTION public.reorder_todos(integer[])  TO authenticated;

-- ===== RLS =====
ALTER TABLE public.assignees ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.todos     ENABLE ROW LEVEL SECURITY;
-- 표 소유자(postgres)도 RLS를 따르게 한다. (service_role 같은 우회 역할은 서버에서 쓰지 않는다)
ALTER TABLE public.assignees FORCE ROW LEVEL SECURITY;
ALTER TABLE public.todos     FORCE ROW LEVEL SECURITY;

-- 담당자: 내 것만 조회·추가·수정·삭제
CREATE POLICY assignees_select ON public.assignees FOR SELECT TO authenticated
  USING (owner_id = (SELECT auth.uid()));
CREATE POLICY assignees_insert ON public.assignees FOR INSERT TO authenticated
  WITH CHECK (owner_id = (SELECT auth.uid()));
CREATE POLICY assignees_update ON public.assignees FOR UPDATE TO authenticated
  USING (owner_id = (SELECT auth.uid()))
  WITH CHECK (owner_id = (SELECT auth.uid()));
CREATE POLICY assignees_delete ON public.assignees FOR DELETE TO authenticated
  USING (owner_id = (SELECT auth.uid()));

-- 할 일: 내 것만 조회·추가·수정·삭제. 담당자도 내 담당자만 고를 수 있다.
CREATE POLICY todos_select ON public.todos FOR SELECT TO authenticated
  USING (owner_id = (SELECT auth.uid()));
CREATE POLICY todos_insert ON public.todos FOR INSERT TO authenticated
  WITH CHECK (
    owner_id = (SELECT auth.uid())
    AND (assignee_id IS NULL OR EXISTS (
      SELECT 1 FROM public.assignees a
      WHERE a.id = assignee_id AND a.owner_id = (SELECT auth.uid())))
  );
CREATE POLICY todos_update ON public.todos FOR UPDATE TO authenticated
  USING (owner_id = (SELECT auth.uid()))
  WITH CHECK (
    owner_id = (SELECT auth.uid())
    AND (assignee_id IS NULL OR EXISTS (
      SELECT 1 FROM public.assignees a
      WHERE a.id = assignee_id AND a.owner_id = (SELECT auth.uid())))
  );
CREATE POLICY todos_delete ON public.todos FOR DELETE TO authenticated
  USING (owner_id = (SELECT auth.uid()));
