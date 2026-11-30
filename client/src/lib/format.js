export const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const DOW_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

export function cx(...parts) {
  return parts.filter(Boolean).join(' ');
}

export function parseDate(value) {
  if (!value) return null;
  if (value instanceof Date) return value;
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [y, m, d] = value.split('-').map(Number);
    return new Date(y, m - 1, d);
  }
  return new Date(value);
}

export function toDateStr(date) {
  const d = parseDate(date);
  if (!d || Number.isNaN(d.getTime())) return '';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function todayStr() {
  return toDateStr(new Date());
}

export function addDays(dateStr, n) {
  const d = parseDate(dateStr);
  d.setDate(d.getDate() + n);
  return toDateStr(d);
}

export function mondayOf(dateStr) {
  const d = parseDate(dateStr);
  const dow = d.getDay();
  return addDays(toDateStr(d), dow === 0 ? -6 : 1 - dow);
}

export function formatDate(value, opts = {}) {
  const d = parseDate(value);
  if (!d || Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', ...opts });
}

export function formatDateShort(value) {
  const d = parseDate(value);
  if (!d || Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' });
}

export function formatDayMonth(value) {
  const d = parseDate(value);
  if (!d) return '—';
  return `${DOW[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()].slice(0, 3)}`;
}

export function formatTime(value) {
  if (!value) return '—';
  const d = parseDate(value);
  if (!d || Number.isNaN(d.getTime())) return '—';
  return d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: true });
}

export function formatTime24(value) {
  if (!value) return '—';
  if (typeof value === 'string' && /^\d{1,2}:\d{2}$/.test(value)) return value;
  const d = parseDate(value);
  if (!d || Number.isNaN(d.getTime())) return value;
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function formatMinutes(mins) {
  const total = Number(mins) || 0;
  if (total <= 0) return '0m';
  const h = Math.floor(total / 60);
  const m = Math.round(total % 60);
  if (!h) return `${m}m`;
  return m ? `${h}h ${m}m` : `${h}h`;
}

export function formatHours(mins) {
  return `${(Number(mins || 0) / 60).toFixed(1)}h`;
}

export function formatRange(from, to) {
  if (!from || !to) return '—';
  if (from === to) return formatDate(from);
  return `${formatDateShort(from)} → ${formatDateShort(to)}`;
}

export function relativeTime(value) {
  if (!value) return '';
  const then = parseDate(value).getTime();
  const diff = Date.now() - then;
  const mins = Math.round(diff / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  if (days < 7) return `${days}d ago`;
  return formatDate(value);
}

export function initials(first, last) {
  const a = (first || '').trim();
  const b = (last || '').trim();
  if (a && b) return `${a[0]}${b[0]}`.toUpperCase();
  const full = (a || b || '?').trim();
  return full.slice(0, 2).toUpperCase();
}

export function titleCase(value) {
  if (!value) return '';
  return String(value)
    .toLowerCase()
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export const ATTENDANCE_META = {
  PRESENT: { label: 'Present', tone: 'emerald' },
  LATE: { label: 'Late', tone: 'amber' },
  HALF_DAY: { label: 'Half day', tone: 'orange' },
  ABSENT: { label: 'Absent', tone: 'rose' },
  WEEKLY_OFF: { label: 'Weekly off', tone: 'slate' },
  HOLIDAY: { label: 'Holiday', tone: 'violet' },
  LEAVE: { label: 'On leave', tone: 'sky' },
  PENDING_CORRECTION: { label: 'Pending correction', tone: 'fuchsia' },
  NOT_STARTED: { label: 'Not started', tone: 'slate' },
};

export const LEAVE_META = {
  PENDING_MANAGER: { label: 'With manager', tone: 'amber' },
  PENDING_ADMIN: { label: 'With admin', tone: 'orange' },
  APPROVED: { label: 'Approved', tone: 'emerald' },
  REJECTED_MANAGER: { label: 'Rejected (manager)', tone: 'rose' },
  REJECTED_ADMIN: { label: 'Rejected (admin)', tone: 'rose' },
  CANCELLED: { label: 'Cancelled', tone: 'slate' },
};

export const ROSTER_META = {
  DRAFT: { label: 'Draft', tone: 'amber' },
  PUBLISHED: { label: 'Published', tone: 'emerald' },
  ARCHIVED: { label: 'Archived', tone: 'slate' },
};

export const CORRECTION_META = {
  PENDING_MANAGER: { label: 'Pending', tone: 'amber' },
  APPROVED: { label: 'Approved', tone: 'emerald' },
  REJECTED: { label: 'Rejected', tone: 'rose' },
  CANCELLED: { label: 'Cancelled', tone: 'slate' },
};

export const ROLE_META = {
  ADMIN: { label: 'Administrator', tone: 'brand' },
  MANAGER: { label: 'Manager', tone: 'sky' },
  EMPLOYEE: { label: 'Employee', tone: 'slate' },
};
