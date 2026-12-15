// 마감 임박 기준(일). PRD 기본값 2일 = 오늘 포함 오늘~모레.
export const SOON_DAYS = 2;

function todayString() {
  const d = new Date();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${mm}-${dd}`;
}

function daysBetween(fromStr, toStr) {
  const a = Date.parse(fromStr + 'T00:00:00Z');
  const b = Date.parse(toStr + 'T00:00:00Z');
  return Math.round((b - a) / 86400000);
}

// 'overdue'(지연) | 'soon'(임박) | null
export function dueStatus(dueDate, done) {
  if (!dueDate || done) return null;
  const diff = daysBetween(todayString(), dueDate);
  if (diff < 0) return 'overdue';
  if (diff <= SOON_DAYS) return 'soon';
  return null;
}

export function dueLabel(dueDate) {
  const diff = daysBetween(todayString(), dueDate);
  if (diff === 0) return '오늘 마감';
  if (diff === 1) return '내일 마감';
  if (diff > 1 && diff <= SOON_DAYS) return `${diff}일 남음`;
  if (diff < 0) return `${-diff}일 지연`;
  return dueDate;
}
