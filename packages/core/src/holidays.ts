import { addDays, toISODate } from './dates';

export interface Holiday {
  date: string; // YYYY-MM-DD
  name: string;
}

/** Anonymous Gregorian algorithm. */
export function easterSunday(year: number): Date {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(year, month - 1, day);
}

/**
 * South African public holidays (Public Holidays Act 36 of 1994), including the rule that
 * a holiday falling on a Sunday is observed on the Monday.
 * Ad-hoc holidays declared by the President (e.g. election days) can be added in settings.
 */
export function zaPublicHolidays(year: number): Holiday[] {
  const fixed: [number, number, string][] = [
    [1, 1, "New Year's Day"],
    [3, 21, 'Human Rights Day'],
    [4, 27, 'Freedom Day'],
    [5, 1, "Workers' Day"],
    [6, 16, 'Youth Day'],
    [8, 9, "National Women's Day"],
    [9, 24, 'Heritage Day'],
    [12, 16, 'Day of Reconciliation'],
    [12, 25, 'Christmas Day'],
    [12, 26, 'Day of Goodwill'],
  ];
  const list: Holiday[] = [];
  for (const [m, d, name] of fixed) {
    const date = new Date(year, m - 1, d);
    list.push({ date: toISODate(date), name });
    if (date.getDay() === 0) list.push({ date: toISODate(addDays(date, 1)), name: `${name} (observed)` });
  }
  const easter = easterSunday(year);
  list.push({ date: toISODate(addDays(easter, -2)), name: 'Good Friday' });
  list.push({ date: toISODate(addDays(easter, 1)), name: 'Family Day' });
  return list.sort((a, b) => a.date.localeCompare(b.date));
}

const cache = new Map<number, Map<string, string>>();

/** Returns the holiday name if `d` is a public holiday, otherwise null. */
export function publicHolidayName(d: Date, extra: Holiday[] = []): string | null {
  const y = d.getFullYear();
  let map = cache.get(y);
  if (!map) {
    map = new Map(zaPublicHolidays(y).map((h) => [h.date, h.name]));
    cache.set(y, map);
  }
  const iso = toISODate(d);
  return map.get(iso) ?? extra.find((h) => h.date === iso)?.name ?? null;
}
