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
import { googleFetch, GoogleAuthError, hasValidToken } from './auth';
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

/** Pulls events for the date range into the local cache (so they also show offline). */
export async function refreshExternalEvents(from: Date, to: Date): Promise<number> {
  const s = await getSettings();
  const calendars = await listCalendars().catch((e) => {
    throw e;
  });
  const wanted = s.google.busyCalendarIds.length
    ? calendars.filter((c) => s.google.busyCalendarIds.includes(c.id) || c.id === s.google.businessCalendarId)
    : calendars.filter((c) => c.primary);
  const events: ExternalEvent[] = [];
  for (const cal of wanted) {
    const items = await fetchEvents(cal.id, from, to);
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
        busy: e.transparency !== 'transparent',
        appointmentId: e.extendedProperties?.private?.sttAppointmentId ?? null,
        htmlLink: e.htmlLink,
      });
    }
  }
  await db.transaction('rw', db.externalEvents, async () => {
    const old = await db.externalEvents.where('start').between(from.toISOString(), to.toISOString(), true, true).primaryKeys();
    await db.externalEvents.bulkDelete(old);
    await db.externalEvents.bulkPut(events);
  });
  await setMeta('gcal.lastSync', new Date().toISOString());
  return events.length;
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

registerTask('gcal.upsert', async (payload) => {
  if (!hasValidToken()) return 'retry';
  const appt = await appointmentsRepo.get(String(payload.appointmentId));
  if (!appt) return 'drop';
  if (appt.status === 'cancelled') return 'drop';
  const s = await getSettings();
  const calendarId = appt.google?.calendarId || s.google.businessCalendarId || 'primary';
  const body = await eventBody(appt);
  try {
    const ev = appt.google?.eventId
      ? await googleFetch<GEvent>(`${API}/calendars/${encodeURIComponent(calendarId)}/events/${appt.google.eventId}`, {
          method: 'PATCH',
          body: JSON.stringify(body),
        })
      : await googleFetch<GEvent>(`${API}/calendars/${encodeURIComponent(calendarId)}/events`, {
          method: 'POST',
          body: JSON.stringify(body),
        });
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
  if (!hasValidToken()) return 'retry';
  try {
    await googleFetch(`${API}/calendars/${encodeURIComponent(String(payload.calendarId))}/events/${String(payload.eventId)}`, {
      method: 'DELETE',
    });
  } catch (e) {
    if (e instanceof GoogleAuthError) return 'retry';
    if (e instanceof Error && /\b(404|410)\b/.test(e.message)) return 'done';
    throw e;
  }
  return 'done';
});
