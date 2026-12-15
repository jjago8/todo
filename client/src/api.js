let unauthorizedHandler = () => {};
// 세션이 끝나 401이 오면 화면을 로그인 상태에서 내보내기 위해 App이 등록한다.
export const onUnauthorized = (fn) => {
  unauthorizedHandler = fn;
};

// 화면은 백엔드 API(/api)에만 요청한다. Supabase 주소나 키는 화면 코드에 없다.
async function request(method, url, body, { silent401 = false } = {}) {
  const res = await fetch(url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && !silent401) unauthorizedHandler();
  if (!res.ok) throw new Error(data.error || `요청 실패 (${res.status})`);
  return data;
}

export const api = {
  // 로그인 (Supabase Auth를 백엔드가 대신 호출한다)
  me: () => request('GET', '/api/auth/me', undefined, { silent401: true }),
  login: (email, password) => request('POST', '/api/auth/login', { email, password }, { silent401: true }),
  register: (email, password) => request('POST', '/api/auth/register', { email, password }, { silent401: true }),
  logout: () => request('POST', '/api/auth/logout'),

  // 할 일
  listTodos: ({ q, assignee } = {}) => {
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    if (assignee) params.set('assignee', assignee);
    const qs = params.toString();
    return request('GET', `/api/todos${qs ? '?' + qs : ''}`);
  },
  createTodo: (body) => request('POST', '/api/todos', body),
  updateTodo: (id, body) => request('PATCH', `/api/todos/${id}`, body),
  deleteTodo: (id) => request('DELETE', `/api/todos/${id}`),
  reorder: (ids) => request('PUT', '/api/todos/reorder', { ids }),

  // 담당자(내 것만)
  listAssignees: () => request('GET', '/api/assignees'),
  createAssignee: (body) => request('POST', '/api/assignees', body),
  deleteAssignee: (id) => request('DELETE', `/api/assignees/${id}`),
};
