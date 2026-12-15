import { useState } from 'react';

const PALETTE = ['#ff6b6b', '#4dabf7', '#51cf66', '#fcc419', '#9775fa', '#ff922b', '#20c997', '#f06595'];

// 담당자는 사용자마다 따로 가진다(내 담당자는 나에게만 보인다).
export default function AssigneePanel({ assignees, onAdd, onDelete }) {
  const [name, setName] = useState('');
  const [color, setColor] = useState(PALETTE[0]);

  const submit = (e) => {
    e.preventDefault();
    if (!name.trim()) return;
    onAdd(name.trim(), color);
    setName('');
    setColor(PALETTE[(assignees.length + 1) % PALETTE.length]);
  };

  const remove = (a) => {
    if (window.confirm(`'${a.name}' 담당자를 삭제할까요?\n맡은 할 일은 남고 담당자만 비워집니다.`)) {
      onDelete(a.id);
    }
  };

  return (
    <section className="assignees" aria-label="담당자 관리">
      <div className="chips">
        {assignees.length === 0 && <span className="muted">담당자가 없습니다. 이름과 색을 골라 추가하세요.</span>}
        {assignees.map((a) => (
          <span key={a.id} className="badge assignee" style={{ '--c': a.color }}>
            <i className="dot" />
            {a.name}
            <button type="button" className="x" onClick={() => remove(a)} aria-label={`${a.name} 삭제`}>
              ×
            </button>
          </span>
        ))}
      </div>
      <form className="assignee-form" onSubmit={submit}>
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="새 담당자 이름"
          maxLength={30}
          aria-label="새 담당자 이름"
        />
        <input type="color" value={color} onChange={(e) => setColor(e.target.value)} aria-label="담당자 색상" />
        <button type="submit" disabled={!name.trim()}>
          담당자 추가
        </button>
      </form>
    </section>
  );
}
