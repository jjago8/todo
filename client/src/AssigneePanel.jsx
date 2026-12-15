export default function AssigneePanel({ assignees, me, onColorChange }) {
  return (
    <section className="assignees" aria-label="담당자">
      <div className="chips">
        {assignees.map((a) => (
          <span key={a.id} className="badge assignee" style={{ '--c': a.color }}>
            <i className="dot" />
            {a.id === me.assignee_id ? `${a.name} (나)` : a.name}
          </span>
        ))}
      </div>
      <label className="my-color">
        내 색상
        <input
          type="color"
          value={me.color}
          onChange={(e) => onColorChange(e.target.value)}
          aria-label="내 담당자 색상"
        />
      </label>
    </section>
  );
}
