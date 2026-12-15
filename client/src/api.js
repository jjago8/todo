let unauthorizedHandler = () => {};
// 세션이 끝나 401이 오면 화면을 로그인 상태에서 내보내기 위해 App이 등록한다.
export const onUnauthorized = (fn) => {
  unauthorizedHandler = fn;
};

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
  // 로그인
  me: () => request('GET', '/api/auth/me', undefined, { silent401: true }),
  login: (username, password) =>
    request('POST', '/api/auth/login', { username, password }, { silent401: true }),
  register: (username, password) =>
    request('POST', '/api/auth/register', { username, password }, { silent401: true }),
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
  reorder: (ids, movedId) => request('PUT', '/api/todos/reorder', { ids, movedId }),

  // 담당자
  listAssignees: () => request('GET', '/api/assignees'),
  updateMyColor: (color) => request('PATCH', '/api/assignees/me', { color }),
};
