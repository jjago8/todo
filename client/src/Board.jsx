import { useCallback, useEffect, useRef, useState } from 'react';
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { api } from './api.js';
import TodoItem from './TodoItem.jsx';
import AssigneePanel from './AssigneePanel.jsx';

export default function Board({ me, onLogout, onMeChange }) {
  const [todos, setTodos] = useState([]);
  const [assignees, setAssignees] = useState([]);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('');
  const [error, setError] = useState('');
  const [loaded, setLoaded] = useState(false);

  const [title, setTitle] = useState('');
  const [newAssignee, setNewAssignee] = useState(String(me.assignee_id));
  const [newDue, setNewDue] = useState('');

  const reqId = useRef(0);
  const searching = query.trim() !== '' || filter !== '';

  const loadTodos = useCallback(async () => {
    const id = ++reqId.current;
    try {
      const list = await api.listTodos({ q: query.trim(), assignee: filter });
      if (id === reqId.current) {
        setTodos(list);
        setLoaded(true);
      }
    } catch (e) {
      if (id === reqId.current) setError(e.message);
    }
  }, [query, filter]);

  const loadAssignees = useCallback(async () => {
    try {
      setAssignees(await api.listAssignees());
    } catch (e) {
      setError(e.message);
    }
  }, []);

  useEffect(() => {
    loadAssignees();
  }, [loadAssignees]);

  // 검색어 입력은 잠깐 기다렸다가 요청한다.
  useEffect(() => {
    const t = setTimeout(loadTodos, query ? 200 : 0);
    return () => clearTimeout(t);
  }, [loadTodos, query]);

  const run = async (fn) => {
    setError('');
    try {
      await fn();
    } catch (e) {
      setError(e.message);
    }
  };

  const addTodo = (e) => {
    e.preventDefault();
    if (!title.trim()) return;
    run(async () => {
      await api.createTodo({
        title,
        assignee_id: newAssignee ? Number(newAssignee) : null,
        due_date: newDue || null,
      });
      setTitle('');
      setNewDue('');
      await loadTodos();
    });
  };

  const updateTodo = (id, body) =>
    run(async () => {
      const updated = await api.updateTodo(id, body);
      setTodos((list) => list.map((t) => (t.id === id ? updated : t)));
    });

  const deleteTodo = (id) =>
    run(async () => {
      await api.deleteTodo(id);
      setTodos((list) => list.filter((t) => t.id !== id));
    });

  const changeMyColor = (color) =>
    run(async () => {
      await api.updateMyColor(color);
      onMeChange({ ...me, color });
      await Promise.all([loadAssignees(), loadTodos()]);
    });

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  const onDragEnd = ({ active, over }) => {
    if (!over || active.id === over.id) return;
    const oldIndex = todos.findIndex((t) => t.id === active.id);
    const newIndex = todos.findIndex((t) => t.id === over.id);
    if (todos[oldIndex]?.assignee_user_id !== me.id) return; // 내 할 일만 옮길 수 있다
    const next = arrayMove(todos, oldIndex, newIndex);
    setTodos(next);
    run(async () => {
      try {
        await api.reorder(
          next.map((t) => t.id),
          active.id
        );
      } catch (e) {
        await loadTodos();
        throw e;
      }
    });
  };

  return (
    <div className="app">
      <header className="top">
        <h1>할 일</h1>
        <div className="who">
          <span className="badge assignee" style={{ '--c': me.color }}>
            <i className="dot" />
            {me.username}
          </span>
          <button type="button" onClick={onLogout}>
            로그아웃
          </button>
        </div>
      </header>

      <form className="add-form" onSubmit={addTodo}>
        <input
          className="grow"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="할 일을 입력하세요"
          maxLength={200}
          aria-label="할 일 제목"
        />
        <select value={newAssignee} onChange={(e) => setNewAssignee(e.target.value)} aria-label="담당자">
          <option value="">담당자 없음</option>
          {assignees.map((a) => (
            <option key={a.id} value={a.id}>
              {a.id === me.assignee_id ? `${a.name} (나)` : a.name}
            </option>
          ))}
        </select>
        <input type="date" value={newDue} onChange={(e) => setNewDue(e.target.value)} aria-label="마감일" />
        <button type="submit" className="primary" disabled={!title.trim()}>
          추가
        </button>
      </form>

      <AssigneePanel assignees={assignees} me={me} onColorChange={changeMyColor} />

      <div className="toolbar">
        <input
          className="grow"
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="제목 또는 담당자로 검색"
          aria-label="검색"
        />
        <select value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="담당자 필터">
          <option value="">전체 담당자</option>
          <option value={String(me.assignee_id)}>내 할 일</option>
          <option value="none">담당자 없음</option>
          {assignees
            .filter((a) => a.id !== me.assignee_id)
            .map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
        </select>
      </div>

      {error && (
        <div className="error" role="alert">
          {error}
          <button type="button" onClick={() => setError('')} aria-label="오류 닫기">
            ×
          </button>
        </div>
      )}

      {searching && todos.length > 0 && <p className="hint">검색·필터 중에는 순서를 바꿀 수 없습니다.</p>}

      {loaded && todos.length === 0 ? (
        <p className="empty">{searching ? '조건에 맞는 할 일이 없습니다.' : '할 일이 없습니다. 위에서 추가해 보세요.'}</p>
      ) : (
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
          <SortableContext items={todos.map((t) => t.id)} strategy={verticalListSortingStrategy}>
            <ul className="todo-list">
              {todos.map((t) => (
                <TodoItem
                  key={t.id}
                  todo={t}
                  me={me}
                  assignees={assignees}
                  dragDisabled={searching}
                  onUpdate={updateTodo}
                  onDelete={deleteTodo}
                />
              ))}
            </ul>
          </SortableContext>
        </DndContext>
      )}
    </div>
  );
}
