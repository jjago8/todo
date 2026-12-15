import { useState } from 'react';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { dueLabel, dueStatus } from './dates.js';

// 화면에 보이는 할 일은 모두 내 것이다(남의 할 일은 서버가 아예 보내지 않는다).
export default function TodoItem({ todo, assignees, dragDisabled, onUpdate, onDelete }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: todo.id,
    disabled: dragDisabled,
  });
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(todo.title);

  const status = dueStatus(todo.due_date, todo.done);
  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    borderLeftColor: todo.assignee_color || 'var(--line)',
  };

  const startEdit = () => {
    setDraft(todo.title);
    setEditing(true);
  };

  const saveEdit = () => {
    setEditing(false);
    const next = draft.trim();
    if (next && next !== todo.title) onUpdate(todo.id, { title: next });
  };

  const classes = ['todo', todo.done ? 'done' : '', status || '', isDragging ? 'dragging' : '']
    .filter(Boolean)
    .join(' ');

  return (
    <li ref={setNodeRef} style={style} className={classes}>
      <button
        type="button"
        className="handle"
        disabled={dragDisabled}
        aria-label="끌어서 순서 바꾸기"
        title={dragDisabled ? '검색·필터 중에는 순서를 바꿀 수 없습니다' : '끌어서 순서 바꾸기'}
        {...attributes}
        {...listeners}
      >
        ⠿
      </button>

      <input
        type="checkbox"
        checked={todo.done}
        onChange={(e) => onUpdate(todo.id, { done: e.target.checked })}
        aria-label={`${todo.title} 완료`}
      />

      <div className="body">
        {editing ? (
          <input
            className="edit"
            autoFocus
            value={draft}
            maxLength={200}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={saveEdit}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur();
              if (e.key === 'Escape') setEditing(false);
            }}
          />
        ) : (
          <span className="title" onDoubleClick={startEdit} title="더블클릭하면 수정">
            {todo.title}
          </span>
        )}
        <div className="meta">
          {todo.assignee_name && (
            <span className="badge assignee" style={{ '--c': todo.assignee_color }}>
              <i className="dot" />
              {todo.assignee_name}
            </span>
          )}
          {todo.due_date && (
            <span className={`badge due ${status || ''}`}>
              {status === 'overdue' ? '지연 · ' : status === 'soon' ? '임박 · ' : '마감 '}
              {status ? dueLabel(todo.due_date) : todo.due_date}
            </span>
          )}
        </div>
      </div>

      <select
        className="mini"
        value={todo.assignee_id ?? ''}
        onChange={(e) => onUpdate(todo.id, { assignee_id: e.target.value ? Number(e.target.value) : null })}
        aria-label="담당자 변경"
      >
        <option value="">담당자 없음</option>
        {assignees.map((a) => (
          <option key={a.id} value={a.id}>
            {a.name}
          </option>
        ))}
      </select>

      <button type="button" className="icon" onClick={() => onDelete(todo.id)} aria-label={`${todo.title} 삭제`}>
        ✕
      </button>
    </li>
  );
}
