import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const dbPath = resolve(here, process.env.DB_PATH || './data/todo.db');
mkdirSync(dirname(dbPath), { recursive: true });

export const db = new DatabaseSync(dbPath);
db.exec(readFileSync(resolve(here, 'schema.sql'), 'utf8'));

// 로그인 도입 전에 만든 DB(assignees.user_id 없음)를 위한 이전 처리
if (!db.prepare('PRAGMA table_info(assignees)').all().some((c) => c.name === 'user_id')) {
  db.exec('ALTER TABLE assignees ADD COLUMN user_id INTEGER REFERENCES users(id) ON DELETE CASCADE');
}
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_assignees_user_id ON assignees(user_id)');

const now = () => new Date().toISOString();

// ---- 사용자 ----
export const users = {
  getByUsername: (username) =>
    db.prepare('SELECT id, username, password_hash FROM users WHERE username = ?').get(username),
  // 화면·권한 확인에 쓰는 "내 정보": 사용자 + 연결된 담당자 프로필
  me: (id) =>
    db
      .prepare(
        `SELECT u.id, u.username, a.id AS assignee_id, a.color
         FROM users u JOIN assignees a ON a.user_id = u.id WHERE u.id = ?`
      )
      .get(id),
  // 사용자와 담당자 프로필을 한 번에 만든다(둘 다 성공하거나 둘 다 취소).
  register: (username, passwordHash, color) => {
    db.exec('BEGIN');
    try {
      const u = db
        .prepare('INSERT INTO users (username, password_hash, created_at) VALUES (?, ?, ?)')
        .run(username, passwordHash, now());
      const userId = Number(u.lastInsertRowid);
      db.prepare('INSERT INTO assignees (name, color, user_id) VALUES (?, ?, ?)').run(username, color, userId);
      db.exec('COMMIT');
      return userId;
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  },
  count: () => db.prepare('SELECT COUNT(*) AS n FROM users').get().n,
};

// ---- 담당자 ----
export const assignees = {
  list: () => db.prepare('SELECT id, name, color, user_id FROM assignees ORDER BY id').all(),
  get: (id) => db.prepare('SELECT id, name, color, user_id FROM assignees WHERE id = ?').get(id),
  setColor: (id, color) => db.prepare('UPDATE assignees SET color = ? WHERE id = ?').run(color, id),
};

// ---- 할 일 ----
const SELECT_TODO = `
  SELECT t.id, t.title, t.done, t.due_date, t.assignee_id, t.position,
         t.created_at, t.updated_at,
         a.name AS assignee_name, a.color AS assignee_color, a.user_id AS assignee_user_id
  FROM todos t LEFT JOIN assignees a ON a.id = t.assignee_id`;

const escapeLike = (s) => s.replace(/[\\%_]/g, (c) => '\\' + c);

export const todos = {
  list: ({ q, assignee } = {}) => {
    const where = [];
    const params = [];
    if (q) {
      where.push(`(t.title LIKE ? ESCAPE '\\' OR a.name LIKE ? ESCAPE '\\')`);
      const like = `%${escapeLike(q)}%`;
      params.push(like, like);
    }
    if (assignee === 'none') {
      where.push('t.assignee_id IS NULL');
    } else if (assignee) {
      where.push('t.assignee_id = ?');
      params.push(assignee);
    }
    const sql = `${SELECT_TODO} ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
                 ORDER BY t.position, t.id`;
    return db.prepare(sql).all(...params).map(toTodo);
  },
  get: (id) => {
    const row = db.prepare(`${SELECT_TODO} WHERE t.id = ?`).get(id);
    return row ? toTodo(row) : null;
  },
  create: ({ title, due_date, assignee_id }) => {
    const { m } = db.prepare('SELECT COALESCE(MAX(position), 0) AS m FROM todos').get();
    const ts = now();
    const r = db
      .prepare(
        `INSERT INTO todos (title, done, due_date, assignee_id, position, created_at, updated_at)
         VALUES (?, 0, ?, ?, ?, ?, ?)`
      )
      .run(title, due_date, assignee_id, m + 1, ts, ts);
    return todos.get(Number(r.lastInsertRowid));
  },
  update: (id, fields) => {
    const cols = [];
    const params = [];
    for (const key of ['title', 'done', 'due_date', 'assignee_id']) {
      if (key in fields) {
        cols.push(`${key} = ?`);
        params.push(fields[key]);
      }
    }
    cols.push('updated_at = ?');
    params.push(now(), id);
    const r = db.prepare(`UPDATE todos SET ${cols.join(', ')} WHERE id = ?`).run(...params);
    return r.changes > 0 ? todos.get(id) : null;
  },
  remove: (id) => db.prepare('DELETE FROM todos WHERE id = ?').run(id).changes > 0,
  // 전달된 id 순서대로 position을 1부터 다시 매긴다.
  reorder: (ids) => {
    const stmt = db.prepare('UPDATE todos SET position = ? WHERE id = ?');
    db.exec('BEGIN');
    try {
      ids.forEach((id, i) => stmt.run(i + 1, id));
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  },
  allIds: () => db.prepare('SELECT id FROM todos ORDER BY position, id').all().map((r) => r.id),
};

function toTodo(row) {
  return { ...row, done: row.done === 1 };
}
