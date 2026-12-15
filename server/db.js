import pg from 'pg';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL이 없습니다. server/.env에 Supabase 연결 문자열을 설정하세요. (server/.env.example 참고)');
  process.exit(1);
}

// date 컬럼은 시간대 변환 없이 'YYYY-MM-DD' 문자열 그대로 받는다.
pg.types.setTypeParser(1082, (v) => v);

function buildConfig() {
  const url = new URL(process.env.DATABASE_URL);
  // sslmode는 pg 버전마다 해석이 달라 URL에서 빼고 아래에서 직접 지정한다.
  url.searchParams.delete('sslmode');
  const local = ['localhost', '127.0.0.1', '::1', '[::1]'].includes(url.hostname);

  let ssl = false;
  if (!local) {
    if (process.env.DB_SSL_CA_PATH) {
      // 서버 인증서를 Supabase CA로 검증한다(권장).
      ssl = { ca: readFileSync(process.env.DB_SSL_CA_PATH, 'utf8'), rejectUnauthorized: true };
    } else {
      // 연결은 암호화되지만 서버 신원은 검증하지 않는다. DB_SSL_CA_PATH를 설정하면 검증된다.
      console.warn('경고: DB_SSL_CA_PATH가 없어 DB 서버 인증서를 검증하지 않습니다(암호화만 적용).');
      ssl = { rejectUnauthorized: false };
    }
  }
  return {
    connectionString: url.toString(),
    ssl,
    max: Number(process.env.DB_POOL_MAX) || 10,
    connectionTimeoutMillis: 10000,
  };
}

export const pool = new pg.Pool(buildConfig());
// 유휴 연결이 끊겨도 서버가 죽지 않게 한다.
pool.on('error', (e) => console.error('DB 연결 오류:', e.message));

// 서버 시작 때 표가 없으면 만든다(스키마는 여러 번 실행해도 안전).
export async function init() {
  await pool.query(readFileSync(resolve(here, 'schema.sql'), 'utf8'));
}

const rows = async (text, params) => (await pool.query(text, params)).rows;
const one = async (text, params) => (await rows(text, params))[0];

// ---- 사용자 ----
export const users = {
  getByUsername: (username) =>
    one('SELECT id, username, password_hash FROM users WHERE username = $1', [username]),
  // 화면·권한 확인에 쓰는 "내 정보": 사용자 + 연결된 담당자 프로필
  me: (id) =>
    one(
      `SELECT u.id, u.username, a.id AS assignee_id, a.color
       FROM users u JOIN assignees a ON a.user_id = u.id WHERE u.id = $1`,
      [id]
    ),
  // 사용자와 담당자 프로필을 한 번에 만든다(둘 다 성공하거나 둘 다 취소).
  register: async (username, passwordHash, color) => {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const u = await client.query(
        'INSERT INTO users (username, password_hash) VALUES ($1, $2) RETURNING id',
        [username, passwordHash]
      );
      const userId = u.rows[0].id;
      await client.query('INSERT INTO assignees (name, color, user_id) VALUES ($1, $2, $3)', [
        username,
        color,
        userId,
      ]);
      await client.query('COMMIT');
      return userId;
    } catch (e) {
      await client.query('ROLLBACK').catch(() => {});
      throw e;
    } finally {
      client.release();
    }
  },
  count: async () => (await one('SELECT COUNT(*)::int AS n FROM users')).n,
};

// ---- 담당자 ----
export const assignees = {
  list: () => rows('SELECT id, name, color, user_id FROM assignees ORDER BY id'),
  get: (id) => one('SELECT id, name, color, user_id FROM assignees WHERE id = $1', [id]),
  setColor: (id, color) => pool.query('UPDATE assignees SET color = $1 WHERE id = $2', [color, id]),
};

// ---- 할 일 ----
const SELECT_TODO = `
  SELECT t.id, t.title, t.done, t.due_date, t.assignee_id, t.position,
         t.created_at, t.updated_at,
         a.name AS assignee_name, a.color AS assignee_color, a.user_id AS assignee_user_id
  FROM todos t LEFT JOIN assignees a ON a.id = t.assignee_id`;

// LIKE의 기본 이스케이프 문자는 백슬래시다.
const escapeLike = (s) => s.replace(/[\\%_]/g, (c) => '\\' + c);

export const todos = {
  list: ({ q, assignee } = {}) => {
    const where = [];
    const params = [];
    if (q) {
      params.push(`%${escapeLike(q)}%`);
      where.push(`(t.title ILIKE $${params.length} OR a.name ILIKE $${params.length})`);
    }
    if (assignee === 'none') {
      where.push('t.assignee_id IS NULL');
    } else if (assignee) {
      params.push(assignee);
      where.push(`t.assignee_id = $${params.length}`);
    }
    return rows(
      `${SELECT_TODO} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY t.position, t.id`,
      params
    );
  },
  get: (id) => one(`${SELECT_TODO} WHERE t.id = $1`, [id]),
  create: async ({ title, due_date, assignee_id }) => {
    const r = await one(
      `INSERT INTO todos (title, due_date, assignee_id, position)
       VALUES ($1, $2, $3, (SELECT COALESCE(MAX(position), 0) + 1 FROM todos))
       RETURNING id`,
      [title, due_date, assignee_id]
    );
    return todos.get(r.id);
  },
  update: async (id, fields) => {
    const cols = [];
    const params = [];
    for (const key of ['title', 'done', 'due_date', 'assignee_id']) {
      if (key in fields) {
        params.push(fields[key]);
        cols.push(`${key} = $${params.length}`);
      }
    }
    cols.push('updated_at = now()');
    params.push(id);
    const r = await pool.query(`UPDATE todos SET ${cols.join(', ')} WHERE id = $${params.length}`, params);
    return r.rowCount > 0 ? todos.get(id) : null;
  },
  remove: async (id) => (await pool.query('DELETE FROM todos WHERE id = $1', [id])).rowCount > 0,
  // 전달된 id 순서대로 position을 1부터 다시 매긴다(한 문장이라 전부 성공하거나 전부 취소).
  reorder: (ids) =>
    pool.query(
      `UPDATE todos t SET position = v.pos
       FROM unnest($1::int[]) WITH ORDINALITY AS v(id, pos)
       WHERE t.id = v.id`,
      [ids]
    ),
  allIds: async () => (await rows('SELECT id FROM todos ORDER BY position, id')).map((r) => r.id),
};
