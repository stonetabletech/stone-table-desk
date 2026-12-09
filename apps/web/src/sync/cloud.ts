/**
 * Cloud sync with Supabase (Postgres + Auth + Storage).
 *
 * Protocol (works with any backend that can do the same two calls):
 *   push: send every changed record (from the outbox) to `push_records`, which keeps the newest
 *         version per record (last-writer-wins on the record's updatedAt).
 *   pull: fetch records with `server_seq` greater than our cursor and merge them locally if newer.
 *
 * Vault entries are already encrypted on the device, so the server only stores ciphertext.
 */
import type { RealtimeChannel, SupabaseClient } from '@supabase/supabase-js';
import { nowISO } from '@stt/core';
import { db, getMeta, setMeta, SYNC_TABLES, type SyncTable } from '../data/db';
import { mediaRepo } from '../data/repos';
import { getPrefs } from '../data/settings';
import { emit } from '../lib/events';
import { registerTask, enqueue } from './tasks';

let client: SupabaseClient | null = null;
let clientKey = '';
let running: Promise<void> | null = null;
let queued: Promise<void> | null = null;
let timer: number | undefined;
let live: RealtimeChannel | null = null;

/**
 * The business's own cloud project, built into the website (apps/web/.env.production) so any
 * browser only needs an email and password. Both values are public by design: the data is
 * protected by sign-in and the database's row-level security, not by keeping these secret.
 */
const BUILT_IN_URL = String(import.meta.env.VITE_SUPABASE_URL ?? '');
const BUILT_IN_KEY = String(import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? '');
export const hasBuiltInCloud = !!(BUILT_IN_URL && BUILT_IN_KEY);

/** The project this device talks to: its own settings if filled in, else the built-in one. */
export function cloudConfig(): { url: string; key: string; builtIn: boolean } | null {
  const p = getPrefs();
  const own = !!(p.supabaseUrl && p.supabaseAnonKey);
  const url = normaliseSupabaseUrl(own ? p.supabaseUrl : BUILT_IN_URL);
  const key = (own ? p.supabaseAnonKey : BUILT_IN_KEY).trim();
  return url && key ? { url, key, builtIn: !own } : null;
}

/**
 * The project URL is just "https://<ref>.supabase.co". People often paste the REST endpoint
 * ("…/rest/v1/") or the dashboard address, which makes every call fail with
 * "Invalid path specified in request URL". Returns null when it isn't a usable address.
 */
export function normaliseSupabaseUrl(raw: string): string | null {
  let s = raw.trim();
  if (!s) return null;
  const dashboard = s.match(/supabase\.com\/dashboard\/project\/([a-z0-9]+)/i);
  if (dashboard) return `https://${dashboard[1]!.toLowerCase()}.supabase.co`;
  if (!/^https?:\/\//i.test(s)) s = `https://${s}`;
  try {
    const u = new URL(s);
    return u.hostname.includes('.') || u.hostname === 'localhost' ? u.origin : null;
  } catch {
    return null;
  }
}

export async function getSupabase(): Promise<SupabaseClient | null> {
  const cfg = cloudConfig();
  if (!cfg) return null;
  const key = `${cfg.url}|${cfg.key}`;
  if (!client || key !== clientKey) {
    void stopLiveUpdates();
    const { createClient } = await import('@supabase/supabase-js');
    client = createClient(cfg.url, cfg.key, {
      auth: { persistSession: true, autoRefreshToken: true, storageKey: 'stt.supabase.auth' },
    });
    clientKey = key;
  }
  return client;
}

export async function cloudUser(): Promise<{ id: string; email?: string } | null> {
  const supa = await getSupabase();
  if (!supa) return null;
  const { data } = await supa.auth.getSession();
  const u = data.session?.user;
  return u ? { id: u.id, email: u.email ?? undefined } : null;
}

/** Signs in (or creates the account). Returns false when Supabase wants the email confirmed first. */
export async function cloudSignIn(email: string, password: string, createAccount = false): Promise<boolean> {
  const supa = await getSupabase();
  if (!supa) throw new Error('Cloud sync isn’t set up on this website yet.');
  const res = createAccount
    ? await supa.auth.signUp({ email, password })
    : await supa.auth.signInWithPassword({ email, password });
  if (res.error) {
    if (/email not confirmed/i.test(res.error.message)) {
      throw new Error('Supabase is waiting for this email address to be confirmed. Turn off “Confirm email” in Supabase (Authentication → Sign In / Providers → Email), then sign in again.');
    }
    throw res.error;
  }
  return !!res.data.session;
}

/**
 * Only the publishable (or legacy anon) key belongs on a phone. A secret / service_role key bypasses
 * all security rules, so refuse it.
 */
export function apiKeyProblem(key: string): string | null {
  const k = key.trim();
  if (!k) return null;
  if (k.startsWith('sb_secret_')) return 'That is the SECRET key — never put it in the app. Copy the publishable key (starts with sb_publishable_).';
  if (k.startsWith('eyJ')) {
    try {
      const payload = JSON.parse(atob(k.split('.')[1]!.replace(/-/g, '+').replace(/_/g, '/'))) as { role?: string };
      if (payload.role === 'service_role') return 'That is the service_role (secret) key — never put it in the app. Copy the anon / publishable key instead.';
    } catch {
      /* not a JWT we can read; let Supabase decide */
    }
  }
  return null;
}

/** Signs out THIS device only. (Supabase's default would also sign out your phone and every other device.) */
export async function cloudSignOut(): Promise<void> {
  await stopLiveUpdates();
  const supa = await getSupabase();
  await supa?.auth.signOut({ scope: 'local' });
}

/* ───────────── live updates ───────────── */

/**
 * Listens for changes other devices make, and pulls them within a second or so. Needs the
 * `records` table in Supabase's realtime publication (done by 0001_sync.sql). If the live
 * connection drops, the regular catch-up sync still runs, and reconnecting triggers one too.
 */
export async function startLiveUpdates(): Promise<void> {
  if (live || !getPrefs().syncEnabled) return;
  const supa = await getSupabase();
  if (!supa || !(await cloudUser()) || live) return;
  live = supa
    .channel('records-live')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'records' }, () => scheduleSync(250))
    .subscribe((status) => {
      if (status === 'SUBSCRIBED') void syncNow(); // catch up on anything missed while disconnected
    });
}

export async function stopLiveUpdates(): Promise<void> {
  const ch = live;
  live = null;
  if (ch && client) await client.removeChannel(ch);
}

const rowId = (table: SyncTable, id: string) => `${table}/${id}`;

async function readLocal(table: SyncTable, id: string): Promise<{ data: unknown; updatedAt: string; deleted: boolean } | null> {
  const row = (await db.table(table).get(id)) as { updatedAt?: string; deletedAt?: string | null } | undefined;
  if (!row) return null;
  return { data: row, updatedAt: row.updatedAt ?? nowISO(), deleted: !!row.deletedAt };
}

async function push(supa: SupabaseClient): Promise<number> {
  let pushed = 0;
  for (;;) {
    const batch = await db.outbox.orderBy('at').limit(200).toArray();
    if (!batch.length) break;
    const rows = [];
    for (const item of batch) {
      const local = await readLocal(item.table, item.id);
      if (!local) continue;
      rows.push({ id: rowId(item.table, item.id), kind: item.table, data: local.data, updated_at: local.updatedAt, deleted: local.deleted });
    }
    if (rows.length) {
      const { error } = await supa.rpc('push_records', { rows });
      if (error) throw error;
    }
    // only clear outbox entries that weren't changed again while we were pushing
    await db.transaction('rw', db.outbox, async () => {
      for (const item of batch) {
        const current = await db.outbox.get(item.key);
        if (current && current.at === item.at) await db.outbox.delete(item.key);
      }
    });
    pushed += rows.length;
    if (batch.length < 200) break;
  }
  return pushed;
}

/**
 * @param joining first sync on this device: the cloud's business settings replace this device's
 *   (a new device only has defaults, and the settings also hold the vault's key material).
 */
async function pull(supa: SupabaseClient, joining = false): Promise<number> {
  let cursor = await getMeta<number>('sync.cursor', 0);
  let pulled = 0;
  for (;;) {
    const { data, error } = await supa
      .from('records')
      .select('id, kind, data, client_updated_at, deleted, server_seq')
      .gt('server_seq', cursor)
      .order('server_seq', { ascending: true })
      .limit(500);
    if (error) throw error;
    const rows = (data ?? []) as { id: string; kind: SyncTable; data: Record<string, unknown>; server_seq: number }[];
    for (const r of rows) {
      if (!(SYNC_TABLES as readonly string[]).includes(r.kind)) continue;
      const id = r.id.slice(r.kind.length + 1);
      const local = (await db.table(r.kind).get(id)) as { updatedAt?: string } | undefined;
      const remoteUpdated = String((r.data as { updatedAt?: string }).updatedAt ?? '');
      if (!local || (local.updatedAt ?? '') < remoteUpdated || (joining && r.kind === 'settings')) {
        await db.table(r.kind).put(r.data);
        if (r.kind === 'media') await enqueue('media.download', { mediaId: id }, id);
      }
      cursor = Math.max(cursor, Number(r.server_seq));
      pulled++;
    }
    await setMeta('sync.cursor', cursor);
    if (rows.length < 500) break;
  }
  return pulled;
}

/** First time sync is enabled: queue every existing record so the cloud gets a full copy. */
export async function queueFullUpload(): Promise<void> {
  const ts = nowISO();
  for (const table of SYNC_TABLES) {
    const keys = table === 'settings' ? await db.settings.toCollection().primaryKeys() : await db.table(table).toCollection().primaryKeys();
    await db.outbox.bulkPut(keys.map((k) => ({ key: `${table}:${String(k)}`, table, id: String(k), at: ts })));
  }
  const media = await db.media.toArray();
  for (const m of media) if (!m.remotePath) await enqueue('media.upload', { mediaId: m.id }, m.id);
}

/**
 * Syncs now. If a sync is already running, one more is queued after it (several requests share
 * it), so every caller's changes are included by the time its promise resolves.
 */
export function syncNow(): Promise<void> {
  if (!running) {
    running = runSync().finally(() => {
      running = null;
    });
    return running;
  }
  queued ??= running.then(() => {
    queued = null;
    return syncNow();
  });
  return queued;
}

async function runSync(): Promise<void> {
  const prefs = getPrefs();
  if (!prefs.syncEnabled) {
    emit('sync.status', { state: 'disabled' });
    return;
  }
  if (!navigator.onLine) {
    emit('sync.status', { state: 'offline' });
    return;
  }
  emit('sync.status', { state: 'syncing' });
  try {
    const supa = await getSupabase();
    if (!supa) throw new Error('Cloud sync is not configured');
    const user = await cloudUser();
    if (!user) throw new Error('Sign in to cloud sync in Settings');
    // The change counter is per cloud project: start over if this device is pointed at another one.
    const project = cloudConfig()?.url ?? '';
    const knownProject = await getMeta<string | null>('sync.project', null);
    if (knownProject === null && (await getMeta<string | null>('sync.lastAt', null))) {
      // this device synced before projects were tracked: it has already joined this one
      await setMeta('sync.project', project);
      await setMeta('sync.joined', true);
    } else if (knownProject !== project) {
      await setMeta('sync.cursor', 0);
      await setMeta('sync.joined', false);
      await setMeta('sync.project', project);
    }
    // A device joining for the first time downloads before it uploads, so it can't replace
    // newer work from your other devices with its own blank defaults.
    if (!(await getMeta<boolean>('sync.joined', false))) {
      await pull(supa, true);
      await setMeta('sync.joined', true);
    }
    await push(supa);
    await pull(supa);
    const at = nowISO();
    await setMeta('sync.lastAt', at);
    emit('sync.status', { state: 'idle', at });
    lastError = null;
    void startLiveUpdates();
  } catch (e) {
    lastError = e instanceof Error ? e.message : String(e);
    emit('sync.status', { state: 'error', message: lastError });
  }
}

let lastError: string | null = null;
/** Why the most recent sync failed, or null if it worked. */
export const lastSyncError = (): string | null => lastError;

/** Sync shortly after local edits (a short wait batches several quick taps into one upload). */
export function scheduleSync(delayMs = 800): void {
  if (!getPrefs().syncEnabled) return;
  window.clearTimeout(timer);
  timer = window.setTimeout(() => void syncNow(), delayMs);
}

/* ───────────── photos ───────────── */

registerTask('media.upload', async (payload) => {
  if (!getPrefs().syncEnabled) return 'retry';
  const supa = await getSupabase();
  const user = await cloudUser();
  if (!supa || !user) return 'retry';
  const mediaId = String(payload.mediaId);
  const [item, blob] = await Promise.all([db.media.get(mediaId), db.blobs.get(mediaId)]);
  if (!item || !blob) return 'drop';
  const path = `${user.id}/${mediaId}`;
  const up1 = await supa.storage.from('media').upload(`${path}.jpg`, blob.full, { upsert: true, contentType: item.mime });
  if (up1.error) throw up1.error;
  const up2 = await supa.storage.from('media').upload(`${path}.thumb.jpg`, blob.thumb, { upsert: true, contentType: 'image/jpeg' });
  if (up2.error) throw up2.error;
  await mediaRepo.patch(mediaId, { remotePath: path });
  return 'done';
});

registerTask('media.download', async (payload) => {
  const mediaId = String(payload.mediaId);
  if (await db.blobs.get(mediaId)) return 'done';
  const item = await db.media.get(mediaId);
  if (!item?.remotePath) return item ? 'retry' : 'drop';
  const supa = await getSupabase();
  if (!supa || !(await cloudUser())) return 'retry';
  const [full, thumb] = await Promise.all([
    supa.storage.from('media').download(`${item.remotePath}.jpg`),
    supa.storage.from('media').download(`${item.remotePath}.thumb.jpg`),
  ]);
  if (full.error || !full.data) throw full.error ?? new Error('download failed');
  await db.blobs.put({ id: mediaId, full: full.data, thumb: thumb.data ?? full.data });
  return 'done';
});
