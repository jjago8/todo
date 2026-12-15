import 'dotenv/config';
import express from 'express';
import cookieParser from 'cookie-parser';
import { rateLimit } from 'express-rate-limit';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { anonClient, userClient, SUPABASE_URL, SUPABASE_KEY } from './supabase.js';

const isProd = process.env.NODE_ENV === 'production';

const app = express();
app.disable('x-powered-by');
app.use(express.json());
app.use(cookieParser());

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// ---- 입력 검증 ----
const COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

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

function cleanEmail(value) {
  if (typeof value !== 'string' || value.length > 254 || !EMAIL_RE.test(value.trim())) {
    throw new HttpError(400, '올바른 이메일 주소를 입력하세요.');
  }
  return value.trim().toLowerCase();
}

function cleanPassword(value) {
  if (typeof value !== 'string' || value.length < 8) {
    throw new HttpError(400, '비밀번호는 8자 이상이어야 합니다.');
  }
  // Supabase(bcrypt)는 앞 72바이트만 사용하므로 그 이상은 받지 않는다.
  if (Buffer.byteLength(value, 'utf8') > 72) {
    throw new HttpError(400, '비밀번호가 너무 깁니다. (최대 72바이트, 한글은 약 24자)');
  }
  return value;
}

// ---- Supabase 오류 → HTTP 응답 ----
function dbError(error) {
  const code = error?.code;
  if (code === '23505') return new HttpError(409, '이미 있는 이름입니다.');
  if (code === '23514') return new HttpError(400, '입력값이 올바르지 않습니다.');
  if (code === '42501' || code === '23503') return new HttpError(400, '허용되지 않는 요청입니다.');
  if (code === 'PGRST301' || /jwt/i.test(String(error?.message))) {
    return new HttpError(401, '로그인이 만료되었습니다. 다시 로그인하세요.');
  }
  console.error('DB 오류:', code, error?.message);
  return new HttpError(502, '데이터베이스 요청에 실패했습니다.');
}

function must({ data, error }) {
  if (error) throw dbError(error);
  return data;
}

function authError(error) {
  const code = error?.code;
  if (code === 'invalid_credentials') return new HttpError(401, '이메일 또는 비밀번호가 올바르지 않습니다.');
  if (code === 'email_not_confirmed') return new HttpError(403, '이메일 확인이 필요합니다. 받은 메일의 링크를 눌러 주세요.');
  if (code === 'user_already_exists') return new HttpError(409, '이미 가입된 이메일입니다.');
  if (code === 'weak_password') return new HttpError(400, '비밀번호가 너무 약합니다. 더 길고 복잡하게 만드세요.');
  if (code === 'signup_disabled') return new HttpError(403, '지금은 가입할 수 없습니다.');
  if (code === 'over_request_rate_limit' || code === 'over_email_send_rate_limit' || error?.status === 429) {
    return new HttpError(429, '요청이 너무 많습니다. 잠시 후 다시 시도하세요.');
  }
  if (error?.status === undefined || error.status >= 500 || error?.name === 'AuthRetryableFetchError') {
    console.error('Supabase Auth 연결 오류:', error?.message);
    return new HttpError(503, '인증 서버에 연결하지 못했습니다. 잠시 후 다시 시도하세요.');
  }
  console.error('Supabase Auth 오류:', code, error?.message);
  return new HttpError(400, '요청을 처리하지 못했습니다.');
}

// ---- 로그인 토큰 쿠키 ----
// 토큰은 httpOnly 쿠키에만 두어 화면(JS)에서 읽을 수 없다. 화면은 백엔드 API만 호출한다.
const ACCESS = 'sb-access';
const REFRESH = 'sb-refresh';
const cookieOptions = {
  httpOnly: true,
  sameSite: 'lax',
  secure: isProd,
  path: '/',
  maxAge: 7 * 24 * 60 * 60 * 1000,
};

function setAuthCookies(res, session) {
  res.cookie(ACCESS, session.access_token, cookieOptions);
  res.cookie(REFRESH, session.refresh_token, cookieOptions);
}

function clearAuthCookies(res) {
  const { maxAge, ...opts } = cookieOptions;
  res.clearCookie(ACCESS, opts);
  res.clearCookie(REFRESH, opts);
}

// 같은 refresh 토큰으로 동시에 여러 요청이 오면 한 번만 갱신한다(결과는 10초간 재사용).
const refreshing = new Map();
function refreshSession(refreshToken) {
  const cached = refreshing.get(refreshToken);
  if (cached) return cached;
  const p = anonClient()
    .auth.refreshSession({ refresh_token: refreshToken })
    .then(({ data, error }) => {
      if (error) {
        const transient = error.status === undefined || error.status >= 500 || error.name === 'AuthRetryableFetchError';
        if (transient) throw new HttpError(503, '인증 서버에 연결하지 못했습니다. 잠시 후 다시 시도하세요.');
        return null; // 만료·폐기된 토큰
      }
      return data.session;
    });
  refreshing.set(refreshToken, p);
  setTimeout(() => refreshing.delete(refreshToken), 10_000).unref();
  return p;
}

const authLimiter = (limit, windowMs) =>
  rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { error: '시도가 너무 많습니다. 잠시 후 다시 시도하세요.' },
  });

// 요청마다 토큰을 Supabase로 확인하고, 만료됐으면 갱신한다.
// 통과하면 req.user(사용자)와 req.sb(그 사용자의 토큰으로 호출하는 Supabase 클라이언트)를 준다.
async function requireAuth(req, res, next) {
  const access = req.cookies?.[ACCESS];
  const refresh = req.cookies?.[REFRESH];
  let token = access;
  let user = null;

  if (access) {
    const { data, error } = await anonClient().auth.getUser(access);
    if (!error) {
      user = data.user;
    } else if (error.status === undefined || error.status >= 500 || error.name === 'AuthRetryableFetchError') {
      throw new HttpError(503, '인증 서버에 연결하지 못했습니다. 잠시 후 다시 시도하세요.');
    }
  }
  if (!user && refresh) {
    const session = await refreshSession(refresh);
    if (session) {
      setAuthCookies(res, session);
      token = session.access_token;
      user = session.user;
    }
  }
  if (!user) {
    clearAuthCookies(res);
    return res.status(401).json({ error: '로그인이 필요합니다.' });
  }
  req.user = { id: user.id, email: user.email };
  req.sb = userClient(token);
  next();
}

// ---- 인증 API (Supabase Auth) ----
app.post('/api/auth/register', authLimiter(10, 60 * 60 * 1000), async (req, res) => {
  const email = cleanEmail(req.body?.email);
  const password = cleanPassword(req.body?.password);
  const { data, error } = await anonClient().auth.signUp({ email, password });
  if (error) throw authError(error);
  if (data.session) {
    setAuthCookies(res, data.session);
    return res.status(201).json({ id: data.user.id, email: data.user.email });
  }
  // 이메일 확인이 켜져 있으면 세션이 없다. 이미 가입된 이메일이어도 같은 응답을 준다(가입 여부 노출 방지).
  res.status(202).json({ confirmEmail: true, message: '확인 메일을 보냈습니다. 메일의 링크를 누른 뒤 로그인하세요.' });
});

app.post('/api/auth/login', authLimiter(20, 15 * 60 * 1000), async (req, res) => {
  const email = cleanEmail(req.body?.email);
  if (typeof req.body?.password !== 'string' || !req.body.password) {
    throw new HttpError(400, '비밀번호를 입력하세요.');
  }
  const { data, error } = await anonClient().auth.signInWithPassword({ email, password: req.body.password });
  if (error) throw authError(error);
  setAuthCookies(res, data.session);
  res.json({ id: data.user.id, email: data.user.email });
});

app.post('/api/auth/logout', async (req, res) => {
  const access = req.cookies?.[ACCESS];
  if (access) {
    // 서버 쪽 세션도 폐기한다(이 기기의 로그인만). 실패해도 쿠키는 지운다.
    try {
      await fetch(`${SUPABASE_URL}/auth/v1/logout?scope=local`, {
        method: 'POST',
        headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${access}` },
      });
    } catch {
      /* 무시 */
    }
  }
  clearAuthCookies(res);
  res.status(204).end();
});

app.get('/api/auth/me', requireAuth, (req, res) => {
  res.json(req.user);
});

// 이 아래 API는 모두 로그인이 필요하다. DB 접근은 req.sb(사용자 토큰)로만 하므로 RLS가 항상 적용된다.
app.use('/api/assignees', requireAuth);
app.use('/api/todos', requireAuth);

// ---- 담당자 API (내 담당자만 보인다) ----
const ASSIGNEE_COLS = 'id, name, color';

app.get('/api/assignees', async (req, res) => {
  res.json(must(await req.sb.from('assignees').select(ASSIGNEE_COLS).order('id')));
});

app.post('/api/assignees', async (req, res) => {
  const row = { name: cleanName(req.body?.name), color: cleanColor(req.body?.color) };
  res.status(201).json(must(await req.sb.from('assignees').insert(row).select(ASSIGNEE_COLS).single()));
});

app.patch('/api/assignees/:id', async (req, res) => {
  const id = parseId(req.params.id);
  const body = req.body ?? {};
  const fields = {};
  if ('name' in body) fields.name = cleanName(body.name);
  if ('color' in body) fields.color = cleanColor(body.color);
  if (!Object.keys(fields).length) throw new HttpError(400, '바꿀 값이 없습니다.');
  const row = must(await req.sb.from('assignees').update(fields).eq('id', id).select(ASSIGNEE_COLS).maybeSingle());
  if (!row) throw new HttpError(404, '담당자를 찾을 수 없습니다.');
  res.json(row);
});

app.delete('/api/assignees/:id', async (req, res) => {
  const id = parseId(req.params.id);
  const rows = must(await req.sb.from('assignees').delete().eq('id', id).select('id'));
  if (!rows.length) throw new HttpError(404, '담당자를 찾을 수 없습니다.');
  res.status(204).end();
});

// ---- 할 일 API (내 할 일만 보인다. 남의 id는 "없음"으로 보인다) ----
const TODO_COLS =
  'id, title, done, due_date, assignee_id, position, created_at, updated_at, assignee:assignees(name, color)';

function toTodo({ assignee, ...row }) {
  return { ...row, assignee_name: assignee?.name ?? null, assignee_color: assignee?.color ?? null };
}

// LIKE의 기본 이스케이프 문자는 백슬래시다.
const escapeLike = (s) => s.replace(/[\\%_]/g, (c) => '\\' + c);
// PostgREST or() 필터 안의 값은 큰따옴표로 감싸고 \ 와 " 를 이스케이프한다.
const quoteFilter = (s) => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;

async function listTodos(sb, { q, assignee }) {
  let query = sb.from('todos').select(TODO_COLS).order('position').order('id');
  if (assignee === 'none') query = query.is('assignee_id', null);
  else if (assignee) query = query.eq('assignee_id', assignee);
  if (q) {
    const pattern = `%${escapeLike(q)}%`;
    // 제목 또는 담당자 이름에 검색어가 있는 할 일
    const matched = must(await sb.from('assignees').select('id').ilike('name', pattern));
    if (matched.length) {
      const ids = matched.map((a) => a.id).join(',');
      query = query.or(`title.ilike.${quoteFilter(pattern)},assignee_id.in.(${ids})`);
    } else {
      query = query.ilike('title', pattern);
    }
  }
  return must(await query).map(toTodo);
}

// 담당자는 내 담당자만 고를 수 있다. (RLS 때문에 남의 담당자는 조회되지 않는다)
async function checkAssignee(sb, value) {
  if (value === null || value === undefined || value === '') return null;
  const id = parseId(value);
  const found = must(await sb.from('assignees').select('id').eq('id', id).maybeSingle());
  if (!found) throw new HttpError(400, '존재하지 않는 담당자입니다.');
  return id;
}

app.get('/api/todos', async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  let assignee = typeof req.query.assignee === 'string' ? req.query.assignee : '';
  if (assignee && assignee !== 'none') assignee = parseId(assignee);
  res.json(await listTodos(req.sb, { q, assignee }));
});

app.post('/api/todos', async (req, res) => {
  const body = req.body ?? {};
  const row = {
    title: cleanTitle(body.title),
    due_date: cleanDate(body.due_date),
    assignee_id: await checkAssignee(req.sb, body.assignee_id),
  };
  // owner_id는 보내지 않는다. DB가 로그인한 사용자(auth.uid())로 채운다.
  res.status(201).json(toTodo(must(await req.sb.from('todos').insert(row).select(TODO_COLS).single())));
});

// 정렬 순서 저장: 내 전체 할 일 id 목록을 새 순서대로 받는다. (:id 라우트보다 먼저 선언)
app.put('/api/todos/reorder', async (req, res) => {
  const ids = req.body?.ids;
  if (!Array.isArray(ids) || !ids.every((v) => Number.isInteger(v))) {
    throw new HttpError(400, 'ids는 정수 배열이어야 합니다.');
  }
  const existing = must(await req.sb.from('todos').select('id')).map((r) => r.id);
  const sameSet =
    ids.length === existing.length && new Set(ids).size === ids.length && existing.every((id) => ids.includes(id));
  if (!sameSet) throw new HttpError(400, '전체 할 일 id 목록이 필요합니다. 새로고침 후 다시 시도하세요.');
  must(await req.sb.rpc('reorder_todos', { ids }));
  res.json(await listTodos(req.sb, {}));
});

app.patch('/api/todos/:id', async (req, res) => {
  const id = parseId(req.params.id);
  const body = req.body ?? {};
  const fields = {};
  if ('title' in body) fields.title = cleanTitle(body.title);
  if ('done' in body) {
    if (typeof body.done !== 'boolean') throw new HttpError(400, 'done은 true/false여야 합니다.');
    fields.done = body.done;
  }
  if ('due_date' in body) fields.due_date = cleanDate(body.due_date);
  if ('assignee_id' in body) fields.assignee_id = await checkAssignee(req.sb, body.assignee_id);
  if (!Object.keys(fields).length) throw new HttpError(400, '바꿀 값이 없습니다.');
  const row = must(await req.sb.from('todos').update(fields).eq('id', id).select(TODO_COLS).maybeSingle());
  if (!row) throw new HttpError(404, '할 일을 찾을 수 없습니다.');
  res.json(toTodo(row));
});

app.delete('/api/todos/:id', async (req, res) => {
  const id = parseId(req.params.id);
  const rows = must(await req.sb.from('todos').delete().eq('id', id).select('id'));
  if (!rows.length) throw new HttpError(404, '할 일을 찾을 수 없습니다.');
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
