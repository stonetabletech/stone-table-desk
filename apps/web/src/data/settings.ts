import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo } from 'react';
import { defaultSettings, formatJobNumber, mergeSettings, nowISO, type AppSettings } from '@stt/core';
import { db } from './db';
import { emit } from '../lib/events';

const KEY = 'app';
let cached: AppSettings | null = null;

function fromRow(value: unknown): AppSettings {
  return mergeSettings(defaultSettings(), value);
}

export async function getSettings(): Promise<AppSettings> {
  const row = await db.settings.get(KEY);
  cached = fromRow(row?.value);
  return cached;
}

/** Synchronous best-effort access (after first load) for non-React code. */
export function settingsSnapshot(): AppSettings {
  return cached ?? defaultSettings();
}

/**
 * Read-modify-write of the business settings, atomic with the sync outbox.
 * `mutate` runs AFTER a database read, so never read a form field inside it (e.target.value):
 * by then React has reset the field to its old value. Read it first, e.g.
 * `onChange={({ target: { value } }) => updateSettings((s) => void (s.x = value))}`.
 */
export async function updateSettings(mutate: (s: AppSettings) => void): Promise<AppSettings> {
  let next!: AppSettings;
  await db.transaction('rw', db.settings, db.outbox, async () => {
    const row = await db.settings.get(KEY);
    next = structuredClone(fromRow(row?.value));
    mutate(next);
    const ts = nowISO();
    await db.settings.put({ key: KEY, value: next, updatedAt: ts });
    await db.outbox.put({ key: `settings:${KEY}`, table: 'settings', id: KEY, at: ts });
  });
  cached = next;
  emit('entity.saved', { table: 'settings', id: KEY });
  return next;
}

export function useSettings(): AppSettings {
  const row = useLiveQuery(() => db.settings.get(KEY), []);
  // memoised so effects that depend on settings don't re-run every render
  return useMemo(() => {
    const s = fromRow(row?.value);
    // undefined = still loading: don't replace the real snapshot with defaults meanwhile
    if (row !== undefined) cached = s;
    return s;
  }, [row]);
}

/** Atomically takes the next job number. */
export async function takeJobNumber(): Promise<string> {
  let seq = 1;
  await updateSettings((s) => {
    seq = s.jobs.nextSeq;
    s.jobs.nextSeq = seq + 1;
  });
  return formatJobNumber(seq);
}

/** Atomically takes the next global invoice sequence number. */
export async function takeInvoiceSeq(): Promise<number> {
  let seq = 1;
  await updateSettings((s) => {
    seq = s.invoice.nextSeq;
    s.invoice.nextSeq = seq + 1;
  });
  return seq;
}

/* ───────────── device-only preferences (never synced) ───────────── */

export interface LocalPrefs {
  supabaseUrl: string;
  supabaseAnonKey: string;
  syncEnabled: boolean;
  anthropicKey: string;
  aiSearch: boolean;
  theme: 'auto' | 'light' | 'dark';
  myLocationForEta: boolean;
  /** Chose "use without signing in" on the sign-in page. */
  localOnly: boolean;
}

const PREFS_KEY = 'stt.prefs';
const defaultPrefs: LocalPrefs = {
  supabaseUrl: '',
  supabaseAnonKey: '',
  syncEnabled: false,
  anthropicKey: '',
  aiSearch: false,
  theme: 'auto',
  myLocationForEta: false,
  localOnly: false,
};

export function getPrefs(): LocalPrefs {
  try {
    return { ...defaultPrefs, ...(JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}') as Partial<LocalPrefs>) };
  } catch {
    return { ...defaultPrefs };
  }
}

export function setPrefs(patch: Partial<LocalPrefs>): LocalPrefs {
  const next = { ...getPrefs(), ...patch };
  localStorage.setItem(PREFS_KEY, JSON.stringify(next));
  window.dispatchEvent(new CustomEvent('stt-prefs'));
  return next;
}
