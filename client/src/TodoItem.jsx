import { useState } from 'react';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { dueLabel, dueStatus } from './dates.js';

export default function TodoItem({ todo, me, assignees, dragDisabled, onUpdate, onDelete }) {
  // 내가 맡은 할 일만 수정할 수 있다. 담당자가 없거나 주인 없는 담당자의 일은 "내가 맡기"만 가능하다.
  const mine = todo.assignee_user_id === me.id;
  const claimable = todo.assignee_user_id === null || todo.assignee_user_id === undefined;
  const canDrag = mine && !dragDisabled;

  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: todo.id,
    disabled: !canDrag,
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
    if (!mine) return;
    setDraft(todo.title);
    setEditing(true);
  };

  const saveEdit = () => {
    setEditing(false);
    const next = draft.trim();
    if (next && next !== todo.title) onUpdate(todo.id, { title: next });
  };

  const classes = [
    'todo',
    todo.done ? 'done' : '',
    status || '',
    isDragging ? 'dragging' : '',
    mine ? '' : 'locked',
  ]
    .filter(Boolean)
    .join(' ');

  const handleTitle = !mine
    ? '내가 맡은 할 일만 옮길 수 있습니다'
    : dragDisabled
      ? '검색·필터 중에는 순서를 바꿀 수 없습니다'
      : '끌어서 순서 바꾸기';

  return (
    <li ref={setNodeRef} style={style} className={classes}>
      <button
        type="button"
        className="handle"
        disabled={!canDrag}
        aria-label="끌어서 순서 바꾸기"
        title={handleTitle}
        {...attributes}
        {...listeners}
      >
        ⠿
      </button>

      <input
        type="checkbox"
        checked={todo.done}
        disabled={!mine}
        onChange={(e) => onUpdate(todo.id, { done: e.target.checked })}
        aria-label={`${todo.title} 완료`}
        title={mine ? undefined : '내가 맡은 할 일만 완료할 수 있습니다'}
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
          <span className="title" onDoubleClick={startEdit} title={mine ? '더블클릭하면 수정' : undefined}>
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

      {mine && (
        <select
          className="mini"
          value={todo.assignee_id ?? ''}
          onChange={(e) => onUpdate(todo.id, { assignee_id: e.target.value ? Number(e.target.value) : null })}
          aria-label="담당자 변경"
        >
          <option value="">담당자 없음</option>
          {assignees.map((a) => (
            <option key={a.id} value={a.id}>
              {a.id === me.assignee_id ? `${a.name} (나)` : a.name}
            </option>
          ))}
        </select>
      )}

      {claimable && (
        <button type="button" className="claim" onClick={() => onUpdate(todo.id, { assignee_id: me.assignee_id })}>
          내가 맡기
        </button>
      )}

      {mine && (
        <button type="button" className="icon" onClick={() => onDelete(todo.id)} aria-label={`${todo.title} 삭제`}>
          ✕
        </button>
      )}
    </li>
  );
}
