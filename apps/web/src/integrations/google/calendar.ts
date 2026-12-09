/**
 * Google Calendar: reads ALL selected calendars (personal + business) so free slots are real,
 * and writes call-outs to your business calendar with the client's details and a Waze link.
 */
import { clientName, primaryPhone, referTo, type Appointment, type ExternalEvent } from '@stt/core';
import { db } from '../../data/db';
import { appointmentsRepo, clientsRepo } from '../../data/repos';
import { getSettings } from '../../data/settings';
import { setMeta } from '../../data/db';
import { registerTask } from '../../sync/tasks';
import { googleFetch, GoogleAuthError, hasValidToken, isGoogleConfigured } from './auth';
import { navTargetFor, wazeUrl } from '../../lib/links';

const API = 'https://www.googleapis.com/calendar/v3';

export interface GCalendar {
  id: string;
  summary: string;
  backgroundColor?: string;
  primary?: boolean;
  accessRole: string;
}

interface GEventTime {
  dateTime?: string;
  date?: string;
  timeZone?: string;
}
interface GEvent {
  id: string;
  status?: string;
  summary?: string;
  location?: string;
  start: GEventTime;
  end: GEventTime;
  transparency?: string;
  htmlLink?: string;
  extendedProperties?: { private?: Record<string, string> };
}

export async function listCalendars(): Promise<GCalendar[]> {
  const res = await googleFetch<{ items: GCalendar[] }>(`${API}/users/me/calendarList?minAccessRole=reader`);
  return res.items ?? [];
}

async function fetchEvents(calendarId: string, from: Date, to: Date): Promise<GEvent[]> {
  const out: GEvent[] = [];
  let pageToken: string | undefined;
  do {
    const params = new URLSearchParams({
      timeMin: from.toISOString(),
      timeMax: to.toISOString(),
      singleEvents: 'true',
      orderBy: 'startTime',
      maxResults: '250',
    });
    if (pageToken) params.set('pageToken', pageToken);
    const res = await googleFetch<{ items: GEvent[]; nextPageToken?: string }>(
      `${API}/calendars/${encodeURIComponent(calendarId)}/events?${params}`,
    );
    out.push(...(res.items ?? []));
    pageToken = res.nextPageToken;
  } while (pageToken);
  return out;
}

const toISO = (t: GEventTime, endOfAllDay = false) => {
  if (t.dateTime) return new Date(t.dateTime).toISOString();
  const [y, m, d] = (t.date ?? '1970-01-01').split('-').map(Number);
  const local = new Date(y!, m! - 1, d!);
  if (endOfAllDay) local.setMilliseconds(-1);
  return local.toISOString();
};

export interface CalendarReadResult {
  calendar: string;
  /** false = not ticked as busy time (and not the bookings calendar), so not read */
  included: boolean;
  events?: number;
  error?: string;
}
export interface RefreshResult {
  total: number;
  calendars: CalendarReadResult[];
}

/** "Google API 403: {…"message": "Insufficient permission"…}" → "Google said (403): Insufficient permission" */
export function googleErrorText(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e);
  const status = msg.match(/^Google API (\d+)/)?.[1];
  const detail = msg.match(/"message":\s*"([^"]+)"/)?.[1];
  return status ? `Google said (${status}): ${detail ?? msg.slice(0, 120)}` : msg;
}

/**
 * Pulls events for the date range into the local cache (so they also show offline). Each
 * calendar is read separately: one that can't be read doesn't stop the others.
 */
export async function refreshExternalEvents(from: Date, to: Date): Promise<RefreshResult> {
  const s = await getSettings();
  const calendars = await listCalendars();
  // Settings store your main calendar as "primary"; Google lists it under your email address.
  const keyOf = (c: GCalendar) => (c.primary ? 'primary' : c.id);
  const ticked = s.google.busyCalendarIds;
  const business = s.google.businessCalendarId || 'primary';
  const isBusiness = (c: GCalendar) => keyOf(c) === business || c.id === business;
  /** Ticked under "count as busy time" (nothing ticked = main + bookings calendar). */
  const countsAsBusy = (c: GCalendar) => (ticked.length ? ticked.includes(keyOf(c)) || ticked.includes(c.id) || isBusiness(c) : !!c.primary || isBusiness(c));
  // Your main calendar always shows; if it isn't ticked its events just don't block free slots.
  const wanted = calendars.filter((c) => c.primary || countsAsBusy(c));
  const events: ExternalEvent[] = [];
  const results: CalendarReadResult[] = [];
  const readOk: string[] = [];
  for (const cal of calendars) {
    const label = `${cal.summary}${cal.primary ? ' (main)' : ''}`;
    if (!wanted.includes(cal)) {
      results.push({ calendar: label, included: false });
      continue;
    }
    let items: GEvent[];
    try {
      items = await fetchEvents(cal.id, from, to);
    } catch (e) {
      if (e instanceof GoogleAuthError) throw e;
      results.push({ calendar: label, included: true, error: googleErrorText(e) });
      continue;
    }
    readOk.push(cal.id);
    results.push({ calendar: label, included: true, events: items.filter((e) => e.status !== 'cancelled').length });
    for (const e of items) {
      if (e.status === 'cancelled') continue;
      const allDay = !e.start.dateTime;
      events.push({
        id: `${cal.id}|${e.id}`,
        source: 'google',
        calendarId: cal.id,
        calendarName: cal.summary,
        color: cal.backgroundColor,
        title: e.summary ?? '(busy)',
        location: e.location,
        start: toISO(e.start),
        end: toISO(e.end, true),
        allDay,
        busy: e.transparency !== 'transparent' && countsAsBusy(cal),
        appointmentId: e.extendedProperties?.private?.sttAppointmentId ?? null,
        htmlLink: e.htmlLink,
      });
    }
  }
  // A calendar that couldn't be read keeps what was downloaded last time.
  const failed = new Set(wanted.map((c) => c.id).filter((id) => !readOk.includes(id)));
  await db.transaction('rw', db.externalEvents, async () => {
    const old = (await db.externalEvents.where('start').between(from.toISOString(), to.toISOString(), true, true).toArray())
      .filter((e) => !failed.has(e.calendarId))
      .map((e) => e.id);
    await db.externalEvents.bulkDelete(old);
    await db.externalEvents.bulkPut(events);
  });
  await setMeta('gcal.lastSync', new Date().toISOString());
  return { total: events.length, calendars: results };
}

async function eventBody(appt: Appointment) {
  const client = await clientsRepo.get(appt.clientId);
  const job = await db.jobs.get(appt.jobId);
  const name = client ? clientName(client) : 'Client';
  const nav = client ? wazeUrl(navTargetFor(client)) : null;
  const lines = [
    client ? `Refer to as: ${referTo(client)}` : '',
    client && primaryPhone(client) ? `Phone: ${primaryPhone(client)}` : '',
    job ? `Job: ${job.number} — ${job.title}` : '',
    appt.emergency ? '⚠️ EMERGENCY call-out' : '',
    appt.notes ?? '',
    client?.directions ? `Directions: ${client.directions}` : '',
    nav ? `Navigate (Waze): ${nav}` : '',
  ].filter(Boolean);
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Africa/Johannesburg';
  return {
    summary: `${appt.emergency ? '⚠️ ' : ''}${name} — ${appt.title}`,
    location: appt.location?.address || (appt.location?.pin ? `${appt.location.pin.lat},${appt.location.pin.lng}` : undefined),
    description: lines.join('\n'),
    start: { dateTime: appt.start, timeZone: tz },
    end: { dateTime: appt.end, timeZone: tz },
    colorId: appt.emergency ? '11' : appt.kind === 'remote' ? '7' : undefined,
    extendedProperties: { private: { sttAppointmentId: appt.id, sttClientId: appt.clientId } },
  };
}

/**
 * The Google event id is derived from the booking's id, so two devices adding the same booking
 * can't create two events: Google refuses the second (409) and it becomes an update instead.
 */
export function eventIdFor(appointmentId: string): string {
  return 'stt' + Array.from(new TextEncoder().encode(appointmentId), (b) => b.toString(16).padStart(2, '0')).join('');
}

registerTask('gcal.upsert', async (payload) => {
  if (!isGoogleConfigured()) return 'drop'; // a connected device (your phone) catches up instead
  if (!hasValidToken()) return 'retry';
  const appt = await appointmentsRepo.get(String(payload.appointmentId));
  if (!appt) return 'drop';
  if (appt.status === 'cancelled') return 'drop';
  const s = await getSettings();
  const calendarId = appt.google?.calendarId || s.google.businessCalendarId || 'primary';
  const body = await eventBody(appt);
  try {
    const events = `${API}/calendars/${encodeURIComponent(calendarId)}/events`;
    const update = (eventId: string) =>
      googleFetch<GEvent>(`${events}/${eventId}`, { method: 'PATCH', body: JSON.stringify({ ...body, status: 'confirmed' }) });
    let ev: GEvent;
    if (appt.google?.eventId) ev = await update(appt.google.eventId);
    else {
      const id = eventIdFor(appt.id);
      try {
        ev = await googleFetch<GEvent>(events, { method: 'POST', body: JSON.stringify({ ...body, id }) });
      } catch (e) {
        if (!(e instanceof Error && e.message.startsWith('Google API 409'))) throw e;
        ev = await update(id); // another device already added it
      }
    }
    await appointmentsRepo.patch(appt.id, {
      google: { calendarId, eventId: ev.id, syncedAt: new Date().toISOString() },
    });
    return 'done';
  } catch (e) {
    if (e instanceof GoogleAuthError) return 'retry';
    throw e;
  }
});

registerTask('gcal.delete', async (payload) => {
  if (!isGoogleConfigured()) return 'drop'; // a connected device catches up instead
  if (!hasValidToken()) return 'retry';
  const appt = payload.appointmentId ? await db.appointments.get(String(payload.appointmentId)) : undefined;
  if (appt && !appt.google?.eventId) return 'done'; // another device already removed it
  try {
    await googleFetch(`${API}/calendars/${encodeURIComponent(String(payload.calendarId))}/events/${String(payload.eventId)}`, {
      method: 'DELETE',
    });
  } catch (e) {
    if (e instanceof GoogleAuthError) return 'retry';
    if (!(e instanceof Error && /\b(404|410)\b/.test(e.message))) throw e;
  }
  if (appt) await appointmentsRepo.patch(appt.id, { google: null }); // tells your other devices it's gone
  return 'done';
});
