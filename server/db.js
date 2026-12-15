import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const dbPath = resolve(here, process.env.DB_PATH || './data/todo.db');
mkdirSync(dirname(dbPath), { recursive: true });

const db = new DatabaseSync(dbPath);
db.exec(readFileSync(resolve(here, 'schema.sql'), 'utf8'));

const now = () => new Date().toISOString();

// ---- 담당자 ----
export const assignees = {
  list: () => db.prepare('SELECT id, name, color FROM assignees ORDER BY id').all(),
  get: (id) => db.prepare('SELECT id, name, color FROM assignees WHERE id = ?').get(id),
  create: (name, color) => {
    const r = db.prepare('INSERT INTO assignees (name, color) VALUES (?, ?)').run(name, color);
    return assignees.get(Number(r.lastInsertRowid));
  },
  update: (id, name, color) => {
    db.prepare('UPDATE assignees SET name = ?, color = ? WHERE id = ?').run(name, color, id);
    return assignees.get(id);
  },
  remove: (id) => db.prepare('DELETE FROM assignees WHERE id = ?').run(id).changes > 0,
};

// ---- 할 일 ----
const SELECT_TODO = `
  SELECT t.id, t.title, t.done, t.due_date, t.assignee_id, t.position,
         t.created_at, t.updated_at,
         a.name AS assignee_name, a.color AS assignee_color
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
