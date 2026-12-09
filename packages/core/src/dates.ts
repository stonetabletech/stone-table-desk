/** Small, dependency-free date helpers. All operate in the device's local time zone. */

export const MS_MIN = 60_000;
export const MS_DAY = 86_400_000;

export const toDate = (d: Date | string | number): Date => (d instanceof Date ? d : new Date(d));

export function startOfDay(d: Date | string): Date {
  const x = new Date(toDate(d));
  x.setHours(0, 0, 0, 0);
  return x;
}

export function endOfDay(d: Date | string): Date {
  const x = new Date(toDate(d));
  x.setHours(23, 59, 59, 999);
  return x;
}

export function addDays(d: Date | string, n: number): Date {
  const x = new Date(toDate(d));
  x.setDate(x.getDate() + n);
  return x;
}

export function addMonths(d: Date | string, n: number): Date {
  const x = new Date(toDate(d));
  const day = x.getDate();
  x.setDate(1);
  x.setMonth(x.getMonth() + n);
  const last = new Date(x.getFullYear(), x.getMonth() + 1, 0).getDate();
  x.setDate(Math.min(day, last));
  return x;
}

export function addMinutes(d: Date | string, n: number): Date {
  return new Date(toDate(d).getTime() + n * MS_MIN);
}

/** Monday-based week by default (South Africa). */
export function startOfWeek(d: Date | string, weekStartsOn = 1): Date {
  const x = startOfDay(d);
  const diff = (x.getDay() - weekStartsOn + 7) % 7;
  return addDays(x, -diff);
}

export function startOfMonth(d: Date | string): Date {
  const x = toDate(d);
  return new Date(x.getFullYear(), x.getMonth(), 1);
}

export function endOfMonth(d: Date | string): Date {
  const x = toDate(d);
  return new Date(x.getFullYear(), x.getMonth() + 1, 0, 23, 59, 59, 999);
}

export function startOfYear(d: Date | string | number): Date {
  const y = typeof d === 'number' ? d : toDate(d).getFullYear();
  return new Date(y, 0, 1);
}

export function endOfYear(d: Date | string | number): Date {
  const y = typeof d === 'number' ? d : toDate(d).getFullYear();
  return new Date(y, 11, 31, 23, 59, 59, 999);
}

export function isSameDay(a: Date | string, b: Date | string): boolean {
  const x = toDate(a);
  const y = toDate(b);
  return (
    x.getFullYear() === y.getFullYear() && x.getMonth() === y.getMonth() && x.getDate() === y.getDate()
  );
}

const pad = (n: number, w = 2) => n.toString().padStart(w, '0');

/** Local calendar date `YYYY-MM-DD`. */
export function toISODate(d: Date | string): string {
  const x = toDate(d);
  return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`;
}

/** Parses `YYYY-MM-DD` as local midnight. */
export function parseISODate(s: string): Date {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

/** For `<input type="datetime-local">`. */
export function toLocalInput(d: Date | string): string {
  const x = toDate(d);
  return `${toISODate(x)}T${pad(x.getHours())}:${pad(x.getMinutes())}`;
}

export function hhmmToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

export function minutesToHHMM(min: number): string {
  return `${pad(Math.floor(min / 60))}:${pad(Math.round(min % 60))}`;
}

export function minutesOfDay(d: Date | string): number {
  const x = toDate(d);
  return x.getHours() * 60 + x.getMinutes() + x.getSeconds() / 60;
}

/** Returns a copy of `d` with the clock set to HH:MM. */
export function setTime(d: Date | string, hhmm: string): Date {
  const x = startOfDay(d);
  const m = hhmmToMinutes(hhmm);
  x.setHours(Math.floor(m / 60), m % 60, 0, 0);
  return x;
}

export function minutesBetween(a: Date | string, b: Date | string): number {
  return (toDate(b).getTime() - toDate(a).getTime()) / MS_MIN;
}

/** 80 → "1h 20m", 45 → "45m", 120 → "2h". */
export function formatDuration(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  const h = Math.floor(m / 60);
  const r = m % 60;
  if (!h) return `${r}m`;
  return r ? `${h}h ${r}m` : `${h}h`;
}

/** Seconds → "1:05:09" for live timers. */
export function formatClock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return `${h}:${pad(m)}:${pad(s % 60)}`;
}

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];
export const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** "14:02" */
export function formatTime(d: Date | string): string {
  const x = toDate(d);
  return `${pad(x.getHours())}:${pad(x.getMinutes())}`;
}

/** "Tue 3 Dec 2024" (year omitted when `withYear` is false). */
export function formatDate(d: Date | string, withYear = true): string {
  const x = toDate(d);
  const base = `${DAYS[x.getDay()]} ${x.getDate()} ${MONTHS[x.getMonth()]}`;
  return withYear ? `${base} ${x.getFullYear()}` : base;
}

/** "3 Dec 2024" */
export function formatDateShort(d: Date | string): string {
  const x = toDate(d);
  return `${x.getDate()} ${MONTHS[x.getMonth()]} ${x.getFullYear()}`;
}

export function monthLabel(d: Date | string): string {
  const x = toDate(d);
  return `${MONTHS[x.getMonth()]} ${x.getFullYear()}`;
}

/** Next date (on/after `from`) whose month/day match `date` (YYYY-MM-DD or --MM-DD). */
export function nextAnniversary(date: string, from: Date = new Date()): Date | null {
  const m = /(\d{2})-(\d{2})$/.exec(date);
  if (!m) return null;
  const month = Number(m[1]) - 1;
  const day = Number(m[2]);
  const today = startOfDay(from);
  let next = new Date(today.getFullYear(), month, day);
  if (next < today) next = new Date(today.getFullYear() + 1, month, day);
  return next;
}

/** Whole years from a YYYY-MM-DD date to `on`. Null if the year is unknown. */
export function yearsSince(date: string, on: Date = new Date()): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!m) return null;
  const y = Number(m[1]);
  let years = on.getFullYear() - y;
  const beforeAnniversary =
    on.getMonth() + 1 < Number(m[2]) || (on.getMonth() + 1 === Number(m[2]) && on.getDate() < Number(m[3]));
  if (beforeAnniversary) years--;
  return years;
}

export function daysBetween(a: Date | string, b: Date | string): number {
  return Math.round((startOfDay(b).getTime() - startOfDay(a).getTime()) / MS_DAY);
}
