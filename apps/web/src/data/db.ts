/**
 * Local database (IndexedDB via Dexie). This is the app's source of truth — everything works
 * offline. The sync engine copies changes to/from the cloud in the background.
 *
 * Schema changes: add a new `this.version(n+1).stores({...})` block — never edit old versions.
 * Dexie upgrades existing installs automatically.
 */
import Dexie, { type Table } from 'dexie';
import type {
  Appointment,
  Client,
  Device,
  ExternalEvent,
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

/** Image bytes for a MediaItem, kept separate so lists stay fast. */
export interface MediaBlob {
  id: string;
  full: Blob;
  thumb: Blob;
}

export interface SettingsRow {
  key: string;
  value: unknown;
  updatedAt: string;
}

/** One pending change to push to the cloud (deduplicated per record). */
export interface OutboxItem {
  key: string; // `${table}:${id}`
  table: SyncTable;
  id: string;
  at: string;
}

/** Background integration jobs (Google Calendar writes, contact pushes, media uploads...). */
export interface TaskRow {
  id: string;
  type: string;
  payload: Record<string, unknown>;
  attempts: number;
  nextAt: string;
  lastError?: string;
  createdAt: string;
}

export interface MetaRow {
  key: string;
  value: unknown;
}

export const SYNC_TABLES = [
  'clients',
  'vault',
  'jobs',
  'appointments',
  'sessions',
  'notes',
  'materials',
  'media',
  'devices',
  'invoices',
  'payments',
  'reminders',
  'settings',
] as const;
export type SyncTable = (typeof SYNC_TABLES)[number];

export class AppDB extends Dexie {
  clients!: Table<Client, string>;
  vault!: Table<VaultEntry, string>;
  jobs!: Table<Job, string>;
  appointments!: Table<Appointment, string>;
  sessions!: Table<WorkSession, string>;
  notes!: Table<Note, string>;
  materials!: Table<Material, string>;
  media!: Table<MediaItem, string>;
  blobs!: Table<MediaBlob, string>;
  devices!: Table<Device, string>;
  invoices!: Table<Invoice, string>;
  payments!: Table<Payment, string>;
  reminders!: Table<Reminder, string>;
  externalEvents!: Table<ExternalEvent, string>;
  settings!: Table<SettingsRow, string>;
  outbox!: Table<OutboxItem, string>;
  tasks!: Table<TaskRow, string>;
  meta!: Table<MetaRow, string>;

  constructor() {
    super('stone-table-desk');
    this.version(1).stores({
      clients: 'id, updatedAt, lastName, firstName, code, status, *tags',
      vault: 'id, clientId, updatedAt',
      jobs: 'id, clientId, status, number, updatedAt',
      appointments: 'id, clientId, jobId, start, status, updatedAt',
      sessions: 'id, clientId, jobId, appointmentId, state, invoiceId, updatedAt',
      notes: 'id, clientId, jobId, sessionId, at, updatedAt',
      materials: 'id, clientId, jobId, invoiceId, updatedAt',
      media: 'id, clientId, jobId, deviceId, takenAt, updatedAt',
      blobs: 'id',
      devices: 'id, clientId, type, updatedAt',
      invoices: 'id, clientId, status, number, issueDate, updatedAt',
      payments: 'id, clientId, invoiceId, date, updatedAt',
      reminders: 'id, clientId, jobId, dueAt, updatedAt',
      externalEvents: 'id, calendarId, start, end',
      settings: 'key, updatedAt',
      outbox: 'key, table, at',
      tasks: 'id, type, nextAt',
      meta: 'key',
    });
  }
}

export const db = new AppDB();

export async function getMeta<T>(key: string, fallback: T): Promise<T> {
  const row = await db.meta.get(key);
  return (row?.value as T) ?? fallback;
}

export async function setMeta(key: string, value: unknown): Promise<void> {
  await db.meta.put({ key, value });
}
