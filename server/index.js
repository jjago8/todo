import 'dotenv/config';
import express from 'express';
import session from 'express-session';
import passport from 'passport';
import { Strategy as LocalStrategy } from 'passport-local';
import bcrypt from 'bcryptjs';
import { rateLimit } from 'express-rate-limit';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import connectPgSimple from 'connect-pg-simple';
import { pool, init, users, assignees, todos } from './db.js';

const isProd = process.env.NODE_ENV === 'production';

if (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 32) {
  console.error('SESSION_SECRET이 없거나 너무 짧습니다. server/.env에 32자 이상 무작위 문자열을 설정하세요.');
  process.exit(1);
}

const app = express();
app.disable('x-powered-by');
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
const USERNAME_RE = /^[가-힣A-Za-z0-9_]{2,20}$/;
const PALETTE = ['#ff6b6b', '#4dabf7', '#51cf66', '#fcc419', '#9775fa', '#ff922b', '#20c997', '#f06595'];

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

async function cleanAssigneeId(value) {
  if (value === null || value === undefined || value === '') return null;
  const id = parseId(value);
  if (!(await assignees.get(id))) throw new HttpError(400, '존재하지 않는 담당자입니다.');
  return id;
}

function cleanColor(value) {
  if (typeof value !== 'string' || !COLOR_RE.test(value)) {
    throw new HttpError(400, '색상은 #RRGGBB 형식이어야 합니다.');
  }
  return value.toLowerCase();
}

function cleanUsername(value) {
  if (typeof value !== 'string' || !USERNAME_RE.test(value.trim())) {
    throw new HttpError(400, '아이디는 2~20자의 한글, 영문, 숫자, _ 만 쓸 수 있습니다.');
  }
  return value.trim();
}

function cleanPassword(value) {
  if (typeof value !== 'string' || value.length < 8) {
    throw new HttpError(400, '비밀번호는 8자 이상이어야 합니다.');
  }
  // bcrypt는 앞 72바이트만 사용하므로 그 이상은 받지 않는다.
  if (Buffer.byteLength(value, 'utf8') > 72) {
    throw new HttpError(400, '비밀번호가 너무 깁니다. (최대 72바이트, 한글은 약 24자)');
  }
  return value;
}

// PostgreSQL 오류 코드 23505 = 고유값 중복
const isUniqueError = (e) => e?.code === '23505';

// ---- 세션 + 로그인(Passport) ----
app.use(
  session({
    name: 'todo.sid',
    secret: process.env.SESSION_SECRET,
    // 세션은 DB(session 표)에 저장해 서버를 다시 시작해도 로그인이 유지된다.
    store: new (connectPgSimple(session))({ pool, tableName: 'session', createTableIfMissing: false }),
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      sameSite: 'lax',
      secure: isProd,
      maxAge: 7 * 24 * 60 * 60 * 1000,
    },
  })
);
app.use(passport.initialize());
app.use(passport.session());

// 없는 아이디에도 같은 시간만큼 해시 비교를 해서, 응답 시간으로 아이디 존재 여부를 알 수 없게 한다.
const DUMMY_HASH = bcrypt.hashSync('dummy-password-for-timing', 12);

passport.use(
  new LocalStrategy(async (username, password, done) => {
    try {
      const user = await users.getByUsername(username);
      const ok = await bcrypt.compare(password, user ? user.password_hash : DUMMY_HASH);
      done(null, user && ok ? user : false);
    } catch (e) {
      done(e);
    }
  })
);
passport.serializeUser((user, done) => done(null, user.id));
passport.deserializeUser((id, done) => {
  users.me(id).then((user) => done(null, user || false), done);
});

const authLimiter = (limit, windowMs) =>
  rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { error: '시도가 너무 많습니다. 잠시 후 다시 시도하세요.' },
  });

const requireAuth = (req, res, next) => {
  if (!req.isAuthenticated()) return res.status(401).json({ error: '로그인이 필요합니다.' });
  next();
};

app.post('/api/auth/register', authLimiter(10, 60 * 60 * 1000), async (req, res, next) => {
  try {
    const username = cleanUsername(req.body?.username);
    const password = cleanPassword(req.body?.password);
    const color =
      req.body?.color === undefined ? PALETTE[(await users.count()) % PALETTE.length] : cleanColor(req.body.color);
    const hash = await bcrypt.hash(password, 12);
    let userId;
    try {
      userId = await users.register(username, hash, color);
    } catch (e) {
      if (isUniqueError(e)) throw new HttpError(409, '이미 사용 중인 아이디입니다.');
      throw e;
    }
    req.login({ id: userId }, async (err) => {
      if (err) return next(err);
      try {
        res.status(201).json(await users.me(userId));
      } catch (e) {
        next(e);
      }
    });
  } catch (e) {
    next(e);
  }
});

app.post('/api/auth/login', authLimiter(20, 15 * 60 * 1000), (req, res, next) => {
  if (typeof req.body?.username !== 'string' || typeof req.body?.password !== 'string') {
    return res.status(400).json({ error: '아이디와 비밀번호를 입력하세요.' });
  }
  passport.authenticate('local', (err, user) => {
    if (err) return next(err);
    if (!user) return res.status(401).json({ error: '아이디 또는 비밀번호가 올바르지 않습니다.' });
    req.login(user, async (loginErr) => {
      if (loginErr) return next(loginErr);
      try {
        res.json(await users.me(user.id));
      } catch (e) {
        next(e);
      }
    });
  })(req, res, next);
});

app.post('/api/auth/logout', (req, res, next) => {
  req.logout((err) => {
    if (err) return next(err);
    req.session.destroy(() => {
      res.clearCookie('todo.sid');
      res.status(204).end();
    });
  });
});

app.get('/api/auth/me', requireAuth, (req, res) => {
  res.json(req.user);
});

// 이 아래 API는 모두 로그인이 필요하다.
app.use('/api/assignees', requireAuth);
app.use('/api/todos', requireAuth);

// ---- 담당자 API ----
app.get('/api/assignees', async (req, res) => {
  res.json(await assignees.list());
});

// 내 담당자 색상만 바꿀 수 있다.
app.patch('/api/assignees/me', async (req, res) => {
  const color = cleanColor(req.body?.color);
  await assignees.setColor(req.user.assignee_id, color);
  res.json(await assignees.get(req.user.assignee_id));
});

// ---- 할 일 API ----
// 권한 규칙
//  - 목록 보기: 로그인한 누구나
//  - 수정·완료·삭제·담당자 변경: 내가 맡은 할 일만
//  - 담당자가 없거나 주인 없는 담당자의 할 일: "내가 맡기"(assignee_id를 나로 설정)만 가능
const ownsTodo = (req, todo) => todo.assignee_user_id === req.user.id;
const isClaimable = (todo) => todo.assignee_user_id === null || todo.assignee_user_id === undefined;

app.get('/api/todos', async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  let assignee = typeof req.query.assignee === 'string' ? req.query.assignee : '';
  if (assignee && assignee !== 'none') assignee = parseId(assignee);
  res.json(await todos.list({ q, assignee }));
});

app.post('/api/todos', async (req, res) => {
  const body = req.body ?? {};
  // 담당자를 안 보내면 나로 정한다. 다른 사람을 지정하면 그 사람에게 맡기는 것이다.
  const assignee_id = 'assignee_id' in body ? await cleanAssigneeId(body.assignee_id) : req.user.assignee_id;
  const created = await todos.create({
    title: cleanTitle(body.title),
    due_date: cleanDate(body.due_date),
    assignee_id,
  });
  res.status(201).json(created);
});

// 정렬 순서 저장: 전체 id 목록을 새 순서대로 받는다. (:id 라우트보다 먼저 선언)
// 끌어서 옮긴 항목(movedId)이 내 것일 때만 허용한다.
app.put('/api/todos/reorder', async (req, res) => {
  const { ids, movedId } = req.body ?? {};
  if (!Array.isArray(ids) || !ids.every((v) => Number.isInteger(v))) {
    throw new HttpError(400, 'ids는 정수 배열이어야 합니다.');
  }
  const moved = Number.isInteger(movedId) ? await todos.get(movedId) : null;
  if (!moved) throw new HttpError(400, '옮긴 할 일을 알 수 없습니다.');
  if (!ownsTodo(req, moved)) throw new HttpError(403, '내가 맡은 할 일만 옮길 수 있습니다.');
  const existing = await todos.allIds();
  const sameSet =
    ids.length === existing.length &&
    new Set(ids).size === ids.length &&
    existing.every((id) => ids.includes(id));
  if (!sameSet) throw new HttpError(400, '전체 할 일 id 목록이 필요합니다. 새로고침 후 다시 시도하세요.');
  await todos.reorder(ids);
  res.json(await todos.list());
});

app.patch('/api/todos/:id', async (req, res) => {
  const id = parseId(req.params.id);
  const body = req.body ?? {};
  const current = await todos.get(id);
  if (!current) throw new HttpError(404, '할 일을 찾을 수 없습니다.');

  if (!ownsTodo(req, current)) {
    const keys = Object.keys(body);
    const claiming = keys.length === 1 && keys[0] === 'assignee_id' && body.assignee_id === req.user.assignee_id;
    if (!(isClaimable(current) && claiming)) {
      throw new HttpError(
        403,
        isClaimable(current)
          ? '담당자가 없는 할 일은 "내가 맡기"만 할 수 있습니다.'
          : '다른 사람이 맡은 할 일은 수정할 수 없습니다.'
      );
    }
  }

  const fields = {};
  if ('title' in body) fields.title = cleanTitle(body.title);
  if ('done' in body) {
    if (typeof body.done !== 'boolean') throw new HttpError(400, 'done은 true/false여야 합니다.');
    fields.done = body.done;
  }
  if ('due_date' in body) fields.due_date = cleanDate(body.due_date);
  if ('assignee_id' in body) fields.assignee_id = await cleanAssigneeId(body.assignee_id);
  res.json(await todos.update(id, fields));
});

app.delete('/api/todos/:id', async (req, res) => {
  const id = parseId(req.params.id);
  const current = await todos.get(id);
  if (!current) throw new HttpError(404, '할 일을 찾을 수 없습니다.');
  if (!ownsTodo(req, current)) throw new HttpError(403, '내가 맡은 할 일만 삭제할 수 있습니다.');
  await todos.remove(id);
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

try {
  await init();
} catch (e) {
  console.error('DB에 연결하거나 표를 만들지 못했습니다:', e.message);
  console.error('DATABASE_URL(비밀번호 포함), 네트워크, Supabase 프로젝트 상태를 확인하세요.');
  process.exit(1);
}

const port = Number(process.env.PORT) || 3001;
app.listen(port, '127.0.0.1', () => {
  console.log(`Todo 서버: http://localhost:${port}`);
});
