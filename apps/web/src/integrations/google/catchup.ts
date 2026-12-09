/**
 * Any device connected to Google finishes the Google work other devices couldn't do. A booking
 * made (or moved, or cancelled) on a computer that isn't connected to Google still reaches your
 * calendar through your phone; the same goes for client changes and Google Contacts.
 *
 * It waits a minute after each change, so the device that made it normally does it itself.
 * Calendar events have ids derived from the booking, so two devices can't double-book Google.
 */
import { db } from '../../data/db';
import { settingsSnapshot } from '../../data/settings';
import { enqueue } from '../../sync/tasks';
import { hasValidToken, isGoogleConfigured } from './auth';

const GRACE_MS = 60_000;
/** A record saved by the Google task itself is a few milliseconds newer than its syncedAt. */
const EDIT_TOLERANCE_MS = 10_000;
const DAY = 86_400_000;

const changedSince = (updatedAt: string, syncedAt?: string | null) => !syncedAt || Date.parse(updatedAt) - Date.parse(syncedAt) > EDIT_TOLERANCE_MS;

let busy = false;

/** Queues whatever hasn't reached Google yet. Returns how many tasks it queued. */
export async function googleCatchUp(): Promise<number> {
  if (busy || !navigator.onLine || !isGoogleConfigured() || !hasValidToken()) return 0;
  busy = true;
  try {
    const now = Date.now();
    const settled = (iso: string) => now - Date.parse(iso) > GRACE_MS;
    const queuedAlready = new Set((await db.tasks.toCollection().primaryKeys()).map(String));
    let queued = 0;
    const add = async (type: string, payload: Record<string, unknown>, key: string) => {
      if (queuedAlready.has(`${type}:${key}`)) return;
      await enqueue(type, payload, key);
      queued++;
    };

    // Bookings from the last 30 days onwards
    for (const a of await db.appointments.toArray()) {
      if (a.deletedAt || !settled(a.updatedAt) || Date.parse(a.end) < now - 30 * DAY) continue;
      if (a.status === 'cancelled') {
        if (a.google?.eventId) await add('gcal.delete', { appointmentId: a.id, calendarId: a.google.calendarId, eventId: a.google.eventId }, a.id);
      } else if (!a.google?.eventId || changedSince(a.updatedAt, a.google.syncedAt)) {
        await add('gcal.upsert', { appointmentId: a.id }, a.id);
      }
    }

    // Clients, only when "keep Google Contacts updated" is on
    if (settingsSnapshot().google.autoPushContacts) {
      for (const c of await db.clients.toArray()) {
        if (c.deletedAt || !settled(c.updatedAt)) continue;
        const linkedAndEdited = !!c.google?.resourceName && changedSince(c.updatedAt, c.google.syncedAt);
        const newAndUnlinked = !c.google?.resourceName && now - Date.parse(c.createdAt) < 14 * DAY;
        if (linkedAndEdited || newAndUnlinked) await add('gcontacts.push', { clientId: c.id }, c.id);
      }
    }
    return queued;
  } finally {
    busy = false;
  }
}
