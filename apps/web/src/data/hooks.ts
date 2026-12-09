/** Live (auto-updating) queries for React components. */
import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState, useSyncExternalStore } from 'react';
import type {
  Appointment,
  Client,
  Device,
  Entity,
  Invoice,
  Job,
  Material,
  MediaItem,
  Note,
  Payment,
  Reminder,
  VaultEntry,
  WorkSession,
} from '@stt/core';
import { db } from './db';
import { getPrefs, type LocalPrefs } from './settings';

const live = <T extends Entity>(rows: T[]) => rows.filter((r) => !r.deletedAt);

export function useClients(): Client[] | undefined {
  return useLiveQuery(async () => live(await db.clients.toArray()), []);
}

export function useClient(id: string | undefined): Client | null | undefined {
  return useLiveQuery(async () => {
    if (!id) return null;
    const c = await db.clients.get(id);
    return c && !c.deletedAt ? c : null;
  }, [id]);
}

function byClient<T extends Entity & { clientId?: string | null }>(tableName: string, clientId: string | undefined) {
  return async () => {
    if (!clientId) return [] as T[];
    return live(await db.table<T>(tableName).where('clientId').equals(clientId).toArray());
  };
}

export const useClientJobs = (clientId?: string) => useLiveQuery(byClient<Job>('jobs', clientId), [clientId]);
export const useClientAppointments = (clientId?: string) => useLiveQuery(byClient<Appointment>('appointments', clientId), [clientId]);
export const useClientSessions = (clientId?: string) => useLiveQuery(byClient<WorkSession>('sessions', clientId), [clientId]);
export const useClientNotes = (clientId?: string) => useLiveQuery(byClient<Note>('notes', clientId), [clientId]);
export const useClientMedia = (clientId?: string) => useLiveQuery(byClient<MediaItem>('media', clientId), [clientId]);
export const useClientDevices = (clientId?: string) => useLiveQuery(byClient<Device>('devices', clientId), [clientId]);
export const useClientInvoices = (clientId?: string) => useLiveQuery(byClient<Invoice>('invoices', clientId), [clientId]);
export const useClientPayments = (clientId?: string) => useLiveQuery(byClient<Payment>('payments', clientId), [clientId]);
export const useClientVault = (clientId?: string) => useLiveQuery(byClient<VaultEntry>('vault', clientId), [clientId]);
export const useClientMaterials = (clientId?: string) => useLiveQuery(byClient<Material>('materials', clientId), [clientId]);
export const useClientReminders = (clientId?: string) => useLiveQuery(byClient<Reminder>('reminders', clientId), [clientId]);

function byJob<T extends Entity & { jobId?: string | null }>(tableName: string, jobId: string | undefined) {
  return async () => {
    if (!jobId) return [] as T[];
    return live(await db.table<T>(tableName).where('jobId').equals(jobId).toArray());
  };
}

export const useJobSessions = (jobId?: string) => useLiveQuery(byJob<WorkSession>('sessions', jobId), [jobId]);
export const useJobNotes = (jobId?: string) => useLiveQuery(byJob<Note>('notes', jobId), [jobId]);
export const useJobAppointments = (jobId?: string) => useLiveQuery(byJob<Appointment>('appointments', jobId), [jobId]);
export const useJobMaterials = (jobId?: string) => useLiveQuery(byJob<Material>('materials', jobId), [jobId]);
export const useJobMedia = (jobId?: string) => useLiveQuery(byJob<MediaItem>('media', jobId), [jobId]);

export function useRecord<T extends Entity>(tableName: string, id: string | undefined): T | null | undefined {
  return useLiveQuery(async () => {
    if (!id) return null;
    const r = await db.table<T>(tableName).get(id);
    return r && !r.deletedAt ? r : null;
  }, [tableName, id]);
}

export function useAll<T extends Entity>(tableName: string): T[] | undefined {
  return useLiveQuery(async () => live(await db.table<T>(tableName).toArray()), [tableName]);
}

/** The session currently running or paused (one active timer at a time). */
export function useActiveSession(): WorkSession | null | undefined {
  return useLiveQuery(async () => {
    const rows = await db.sessions.where('state').anyOf('running', 'paused').toArray();
    return live(rows).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0] ?? null;
  }, []);
}

/** Re-renders every `ms` milliseconds (live timers, "now" lines). */
export function useNow(ms = 1000): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

export function useOnline(): boolean {
  return useSyncExternalStore(
    (cb) => {
      window.addEventListener('online', cb);
      window.addEventListener('offline', cb);
      return () => {
        window.removeEventListener('online', cb);
        window.removeEventListener('offline', cb);
      };
    },
    () => navigator.onLine,
  );
}

export function usePrefs(): LocalPrefs {
  const [prefs, setPrefsState] = useState(getPrefs);
  useEffect(() => {
    const h = () => setPrefsState(getPrefs());
    window.addEventListener('stt-prefs', h);
    return () => window.removeEventListener('stt-prefs', h);
  }, []);
  return prefs;
}
