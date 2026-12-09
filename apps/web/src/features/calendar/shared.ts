import { useLiveQuery } from 'dexie-react-hooks';
import { findSlots, type Appointment, type AppSettings, type ExternalEvent, type Interval, type WorkWindow } from '@stt/core';
import { db } from '../../data/db';

export const ACTIVE_STATUSES: Appointment['status'][] = ['scheduled', 'confirmed', 'in_progress', 'done'];

export function useAppointmentsBetween(from: Date, to: Date): Appointment[] {
  const a = from.toISOString();
  const b = to.toISOString();
  return (
    useLiveQuery(async () => (await db.appointments.where('start').between(a, b, true, false).toArray()).filter((x) => !x.deletedAt), [a, b]) ?? []
  );
}

export function useExternalBetween(from: Date, to: Date): ExternalEvent[] {
  const a = from.toISOString();
  const b = to.toISOString();
  // events that overlap [a, b): start < b and end > a
  return useLiveQuery(async () => (await db.externalEvents.where('start').below(b).toArray()).filter((e) => e.end > a), [a, b]) ?? [];
}

/** Hours you take bookings on a given day. */
export function workWindow(day: Date, s: AppSettings): WorkWindow | null {
  if (s.schedule.slotsWithinBusinessHours) {
    const h = s.rateCard.businessHours[day.getDay()];
    return h ? { start: h.open, end: h.close } : null;
  }
  return { start: s.schedule.dayStart, end: s.schedule.dayEnd };
}

/** Everything that blocks time: your appointments + busy events from personal calendars. */
export function busyIntervals(appts: Appointment[], ext: ExternalEvent[]): Interval[] {
  const mine = appts.filter((a) => a.status !== 'cancelled' && a.status !== 'no_show').map((a) => ({ start: new Date(a.start), end: new Date(a.end), label: a.title }));
  const theirs = ext.filter((e) => e.busy && !e.allDay && !e.appointmentId).map((e) => ({ start: new Date(e.start), end: new Date(e.end), label: e.title }));
  return [...mine, ...theirs];
}

/** Loads the next fortnight and returns open slots for a booking of `durationMin`. */
export async function suggestSlots(s: AppSettings, durationMin: number, from = new Date(), days = 14, limit = 12): Promise<Interval[]> {
  const to = new Date(from.getTime() + days * 86_400_000);
  const appts = (await db.appointments.where('start').between(new Date(from.getTime() - 86_400_000).toISOString(), to.toISOString()).toArray()).filter((a) => !a.deletedAt);
  const ext = (await db.externalEvents.where('start').below(to.toISOString()).toArray()).filter((e) => e.end > from.toISOString());
  return findSlots({
    from,
    days,
    durationMin,
    stepMin: s.schedule.slotStepMin,
    bufferMin: s.schedule.bufferMin,
    windowFor: (d) => workWindow(d, s),
    busy: busyIntervals(appts, ext),
    limit,
    perDayLimit: 3,
    now: new Date(),
  });
}
