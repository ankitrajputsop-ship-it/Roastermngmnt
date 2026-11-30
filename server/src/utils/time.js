/**
 * The single source of truth for timezone handling (ADR-04).
 * Nothing else in the codebase may construct a business Date from a string.
 */
const env = require('../config/env');

const TZ = env.timezone;

function partsInTz(date, tz = TZ) {
  const dtf = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  const p = {};
  for (const { type, value } of dtf.formatToParts(date)) p[type] = value;
  return {
    year: Number(p.year),
    month: Number(p.month),
    day: Number(p.day),
    hour: Number(p.hour === '24' ? 0 : p.hour),
    minute: Number(p.minute),
    second: Number(p.second),
  };
}

function offsetMs(date, tz = TZ) {
  const p = partsInTz(date, tz);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

function pad(n, len = 2) {
  return String(n).padStart(len, '0');
}

/** Local calendar date of an instant -> 'YYYY-MM-DD' */
function toDateStr(date = new Date(), tz = TZ) {
  const p = partsInTz(date, tz);
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
}

/** 'YYYY-MM-DD' + 'HH:mm' (local wall clock) -> UTC Date */
function localToUtc(dateStr, hhmm = '00:00', tz = TZ) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const [H, M] = hhmm.split(':').map(Number);
  let guess = Date.UTC(y, m - 1, d, H, M, 0, 0);
  for (let i = 0; i < 3; i += 1) {
    guess = Date.UTC(y, m - 1, d, H, M, 0, 0) - offsetMs(new Date(guess), tz);
  }
  return new Date(guess);
}

function todayStr(tz = TZ) {
  return toDateStr(new Date(), tz);
}

function addDays(dateStr, n) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + n);
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
}

function diffDays(fromStr, toStr) {
  const a = new Date(`${fromStr}T00:00:00Z`).getTime();
  const b = new Date(`${toStr}T00:00:00Z`).getTime();
  return Math.round((b - a) / 86400000);
}

/** 0 = Sunday */
function dayOfWeek(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

function mondayOf(dateStr) {
  const dow = dayOfWeek(dateStr);
  const back = dow === 0 ? 6 : dow - 1;
  return addDays(dateStr, -back);
}

function isoWeekLabel(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const day = dt.getUTCDay() || 7;
  dt.setUTCDate(dt.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(dt.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((dt - yearStart) / 86400000 + 1) / 7);
  return `${dt.getUTCFullYear()}-W${pad(week)}`;
}

function minutesBetween(a, b) {
  return Math.round((b.getTime() - a.getTime()) / 60000);
}

function addMinutes(date, min) {
  return new Date(date.getTime() + min * 60000);
}

function addHours(date, h) {
  return new Date(date.getTime() + h * 3600000);
}

/**
 * Resolve the absolute instants of a shift for a work date.
 * crossesMidnight is always derived, never trusted (SFT-04).
 */
function resolveShiftInstance(shift, workDate, tz = TZ) {
  const startAt = localToUtc(workDate, shift.startTime, tz);
  let endAt = localToUtc(workDate, shift.endTime, tz);
  if (endAt <= startAt) endAt = localToUtc(addDays(workDate, 1), shift.endTime, tz);
  return { startAt, endAt, workDate, crossesMidnight: endAt > localToUtc(addDays(workDate, 1), '00:00', tz) };
}

/** Gross / paid minutes of a shift template */
function shiftMinutes(shift) {
  const [sh, sm] = shift.startTime.split(':').map(Number);
  const [eh, em] = shift.endTime.split(':').map(Number);
  let gross = eh * 60 + em - (sh * 60 + sm);
  if (gross <= 0) gross += 1440;
  const paid = Math.max(0, gross - (shift.breakMinutes || 0));
  return { gross, paid, crossesMidnight: gross !== eh * 60 + em - (sh * 60 + sm) };
}

/** 0 = Sunday -> 'Sun' */
const DOW_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function formatLocal(date, tz = TZ) {
  if (!date) return null;
  const p = partsInTz(new Date(date), tz);
  const h12 = p.hour % 12 === 0 ? 12 : p.hour % 12;
  const ampm = p.hour < 12 ? 'AM' : 'PM';
  return `${pad(p.day)}-${pad(p.month)}-${p.year} ${pad(h12)}:${pad(p.minute)} ${ampm}`;
}

function formatTime(date, tz = TZ) {
  if (!date) return null;
  const p = partsInTz(new Date(date), tz);
  const h12 = p.hour % 12 === 0 ? 12 : p.hour % 12;
  return `${pad(h12)}:${pad(p.minute)} ${p.hour < 12 ? 'AM' : 'PM'}`;
}

module.exports = {
  TZ,
  DOW_LABELS,
  partsInTz,
  toDateStr,
  localToUtc,
  todayStr,
  addDays,
  diffDays,
  dayOfWeek,
  mondayOf,
  isoWeekLabel,
  minutesBetween,
  addMinutes,
  addHours,
  resolveShiftInstance,
  shiftMinutes,
  formatLocal,
  formatTime,
};
