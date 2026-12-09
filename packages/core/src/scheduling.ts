/** Free-slot finding across business appointments AND personal Google Calendar events. */
import { addDays, addMinutes, hhmmToMinutes, setTime, startOfDay } from './dates';

export interface Interval {
  start: Date;
  end: Date;
}

export function mergeIntervals(list: Interval[]): Interval[] {
  const sorted = list
    .filter((i) => i.end > i.start)
    .map((i) => ({ start: new Date(i.start), end: new Date(i.end) }))
    .sort((a, b) => a.start.getTime() - b.start.getTime());
  const out: Interval[] = [];
  for (const i of sorted) {
    const last = out[out.length - 1];
    if (last && i.start <= last.end) {
      if (i.end > last.end) last.end = i.end;
    } else out.push(i);
  }
  return out;
}

export interface WorkWindow {
  start: string; // "08:00"
  end: string; // "17:00"
}

/**
 * Free gaps in one day's working window. Each busy block is padded by `bufferMin` on both sides
 * (travel time between clients). Gaps shorter than `minGapMin` are dropped.
 */
export function freeGaps(
  day: Date,
  window: WorkWindow | null,
  busy: Interval[],
  opts: { bufferMin?: number; minGapMin?: number; now?: Date } = {},
): Interval[] {
  if (!window) return [];
  const buffer = opts.bufferMin ?? 0;
  const minGap = opts.minGapMin ?? 15;
  let open = setTime(day, window.start);
  const close = setTime(day, window.end);
  if (opts.now && opts.now > open && startOfDay(opts.now).getTime() === startOfDay(day).getTime()) {
    open = new Date(opts.now);
  }
  if (open >= close) return [];
  const padded = mergeIntervals(
    busy.map((b) => ({ start: addMinutes(b.start, -buffer), end: addMinutes(b.end, buffer) })),
  ).filter((b) => b.end > open && b.start < close);

  const gaps: Interval[] = [];
  let cursor = open;
  for (const b of padded) {
    if (b.start > cursor) gaps.push({ start: cursor, end: b.start < close ? b.start : close });
    if (b.end > cursor) cursor = b.end;
  }
  if (cursor < close) gaps.push({ start: cursor, end: close });
  return gaps.filter((g) => (g.end.getTime() - g.start.getTime()) / 60000 >= minGap);
}

export interface SlotSearch {
  from: Date;
  days: number;
  durationMin: number;
  stepMin: number;
  bufferMin: number;
  windowFor: (day: Date) => WorkWindow | null;
  busy: Interval[];
  limit: number;
  perDayLimit?: number;
  now?: Date;
}

/** Next available appointment slots — what you read out to a client on the phone. */
export function findSlots(q: SlotSearch): Interval[] {
  const out: Interval[] = [];
  const step = Math.max(5, q.stepMin);
  for (let i = 0; i < q.days && out.length < q.limit; i++) {
    const day = addDays(startOfDay(q.from), i);
    const gaps = freeGaps(day, q.windowFor(day), q.busy, { bufferMin: q.bufferMin, minGapMin: q.durationMin, now: q.now });
    let perDay = 0;
    for (const g of gaps) {
      // align to the step grid (e.g. :00 / :30)
      const startMin = g.start.getHours() * 60 + g.start.getMinutes();
      let t = addMinutes(startOfDay(day), Math.ceil(startMin / step) * step);
      while (addMinutes(t, q.durationMin) <= g.end) {
        out.push({ start: t, end: addMinutes(t, q.durationMin) });
        perDay++;
        if (out.length >= q.limit || (q.perDayLimit && perDay >= q.perDayLimit)) break;
        // spread suggestions: jump at least an hour (or the duration) between suggestions
        t = addMinutes(t, Math.max(q.durationMin, 60));
      }
      if (out.length >= q.limit || (q.perDayLimit && perDay >= q.perDayLimit)) break;
    }
  }
  return out;
}

export function overlaps(a: Interval, b: Interval): boolean {
  return a.start < b.end && b.start < a.end;
}

export function windowMinutes(w: WorkWindow): number {
  return hhmmToMinutes(w.end) - hhmmToMinutes(w.start);
}
