import 'dotenv/config';
import express from 'express';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assignees, todos } from './db.js';

const app = express();
app.use(express.json());

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// ---- 입력 검증 ----
const COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function parseId(value) {
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, '잘못된 id입니다.');
  return id;
}

function cleanTitle(value) {
  if (typeof value !== 'string' || !value.trim()) throw new HttpError(400, '제목을 입력하세요.');
  const title = value.trim();
  if (title.length > 200) throw new HttpError(400, '제목은 200자 이하여야 합니다.');
  return title;
}

function cleanDate(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value !== 'string' || !DATE_RE.test(value)) {
    throw new HttpError(400, '마감일은 YYYY-MM-DD 형식이어야 합니다.');
  }
  const d = new Date(value + 'T00:00:00Z');
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== value) {
    throw new HttpError(400, '존재하지 않는 날짜입니다.');
  }
  return value;
}

function cleanAssigneeId(value) {
  if (value === null || value === undefined || value === '') return null;
  const id = parseId(value);
  if (!assignees.get(id)) throw new HttpError(400, '존재하지 않는 담당자입니다.');
  return id;
}

function cleanName(value) {
  if (typeof value !== 'string' || !value.trim()) throw new HttpError(400, '이름을 입력하세요.');
  const name = value.trim();
  if (name.length > 30) throw new HttpError(400, '이름은 30자 이하여야 합니다.');
  return name;
}

function cleanColor(value) {
  if (typeof value !== 'string' || !COLOR_RE.test(value)) {
    throw new HttpError(400, '색상은 #RRGGBB 형식이어야 합니다.');
  }
  return value.toLowerCase();
}

const isUniqueError = (e) => /UNIQUE/i.test(String(e?.message));

// ---- 담당자 API ----
app.get('/api/assignees', (req, res) => {
  res.json(assignees.list());
});

app.post('/api/assignees', (req, res) => {
  const name = cleanName(req.body?.name);
  const color = cleanColor(req.body?.color);
  try {
    res.status(201).json(assignees.create(name, color));
  } catch (e) {
    if (isUniqueError(e)) throw new HttpError(409, '이미 있는 담당자 이름입니다.');
    throw e;
  }
});

app.patch('/api/assignees/:id', (req, res) => {
  const id = parseId(req.params.id);
  const current = assignees.get(id);
  if (!current) throw new HttpError(404, '담당자를 찾을 수 없습니다.');
  const name = 'name' in (req.body ?? {}) ? cleanName(req.body.name) : current.name;
  const color = 'color' in (req.body ?? {}) ? cleanColor(req.body.color) : current.color;
  try {
    res.json(assignees.update(id, name, color));
  } catch (e) {
    if (isUniqueError(e)) throw new HttpError(409, '이미 있는 담당자 이름입니다.');
    throw e;
  }
});

app.delete('/api/assignees/:id', (req, res) => {
  const id = parseId(req.params.id);
  if (!assignees.remove(id)) throw new HttpError(404, '담당자를 찾을 수 없습니다.');
  res.status(204).end();
});

// ---- 할 일 API ----
app.get('/api/todos', (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  let assignee = typeof req.query.assignee === 'string' ? req.query.assignee : '';
  if (assignee && assignee !== 'none') assignee = parseId(assignee);
  res.json(todos.list({ q, assignee }));
});

app.post('/api/todos', (req, res) => {
  const body = req.body ?? {};
  const created = todos.create({
    title: cleanTitle(body.title),
    due_date: cleanDate(body.due_date),
    assignee_id: cleanAssigneeId(body.assignee_id),
  });
  res.status(201).json(created);
});

// 정렬 순서 저장: 전체 id 목록을 새 순서대로 받는다. (:id 라우트보다 먼저 선언)
app.put('/api/todos/reorder', (req, res) => {
  const ids = req.body?.ids;
  if (!Array.isArray(ids) || !ids.every((v) => Number.isInteger(v))) {
    throw new HttpError(400, 'ids는 정수 배열이어야 합니다.');
  }
  const existing = todos.allIds();
  const sameSet =
    ids.length === existing.length &&
    new Set(ids).size === ids.length &&
    existing.every((id) => ids.includes(id));
  if (!sameSet) throw new HttpError(400, '전체 할 일 id 목록이 필요합니다. 새로고침 후 다시 시도하세요.');
  todos.reorder(ids);
  res.json(todos.list());
});

app.patch('/api/todos/:id', (req, res) => {
  const id = parseId(req.params.id);
  const body = req.body ?? {};
  const fields = {};
  if ('title' in body) fields.title = cleanTitle(body.title);
  if ('done' in body) {
    if (typeof body.done !== 'boolean') throw new HttpError(400, 'done은 true/false여야 합니다.');
    fields.done = body.done ? 1 : 0;
  }
  if ('due_date' in body) fields.due_date = cleanDate(body.due_date);
  if ('assignee_id' in body) fields.assignee_id = cleanAssigneeId(body.assignee_id);
  const updated = todos.update(id, fields);
  if (!updated) throw new HttpError(404, '할 일을 찾을 수 없습니다.');
  res.json(updated);
});

app.delete('/api/todos/:id', (req, res) => {
  const id = parseId(req.params.id);
  if (!todos.remove(id)) throw new HttpError(404, '할 일을 찾을 수 없습니다.');
  res.status(204).end();
});

app.use('/api', (req, res) => {
  res.status(404).json({ error: '존재하지 않는 API입니다.' });
});

// ---- 빌드된 화면 제공 (npm run build 후) ----
const dist = resolve(dirname(fileURLToPath(import.meta.url)), '../client/dist');
if (existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^(?!\/api).*/, (req, res) => res.sendFile(resolve(dist, 'index.html')));
}

// ---- 오류 처리 ----
app.use((err, req, res, next) => {
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
  if (err?.type === 'entity.parse.failed') return res.status(400).json({ error: '잘못된 JSON입니다.' });
  console.error(err);
  res.status(500).json({ error: '서버 오류가 발생했습니다.' });
});

const port = Number(process.env.PORT) || 3001;
app.listen(port, '127.0.0.1', () => {
  console.log(`Todo 서버: http://localhost:${port}`);
});
