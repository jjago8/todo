async function request(method, url, body) {
  const res = await fetch(url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `요청 실패 (${res.status})`);
  return data;
}

export const api = {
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

  listAssignees: () => request('GET', '/api/assignees'),
  createAssignee: (body) => request('POST', '/api/assignees', body),
  deleteAssignee: (id) => request('DELETE', `/api/assignees/${id}`),
};
