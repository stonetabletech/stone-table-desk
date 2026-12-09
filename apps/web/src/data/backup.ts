/**
 * Full local backup / restore (JSON file including photos). Works with no cloud at all —
 * a safety net, and an easy way to move to a new phone.
 */
import { nowISO } from '@stt/core';
import { db, SYNC_TABLES } from './db';

interface BackupFile {
  format: 'stone-table-desk-backup';
  version: 1;
  exportedAt: string;
  tables: Record<string, unknown[]>;
  blobs: { id: string; full: string; thumb: string }[];
}

const blobToDataUrl = (b: Blob) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(b);
  });

const dataUrlToBlob = async (url: string) => (await fetch(url)).blob();

export async function exportBackup(includePhotos = true): Promise<Blob> {
  const tables: Record<string, unknown[]> = {};
  for (const t of SYNC_TABLES) tables[t] = await db.table(t).toArray();
  const blobs: BackupFile['blobs'] = [];
  if (includePhotos) {
    for (const b of await db.blobs.toArray()) {
      blobs.push({ id: b.id, full: await blobToDataUrl(b.full), thumb: await blobToDataUrl(b.thumb) });
    }
  }
  const file: BackupFile = { format: 'stone-table-desk-backup', version: 1, exportedAt: nowISO(), tables, blobs };
  return new Blob([JSON.stringify(file)], { type: 'application/json' });
}

/** Merges a backup into the local database; newer records win, nothing is deleted. */
export async function importBackup(file: File): Promise<{ records: number; photos: number }> {
  const parsed = JSON.parse(await file.text()) as BackupFile;
  if (parsed.format !== 'stone-table-desk-backup') throw new Error('This is not a Stone Table Desk backup file');
  let records = 0;
  for (const t of SYNC_TABLES) {
    const rows = (parsed.tables[t] ?? []) as { id?: string; key?: string; updatedAt?: string }[];
    for (const row of rows) {
      const key = t === 'settings' ? row.key : row.id;
      if (!key) continue;
      const local = (await db.table(t).get(key)) as { updatedAt?: string } | undefined;
      if (!local || (local.updatedAt ?? '') < (row.updatedAt ?? '')) {
        await db.table(t).put(row);
        await db.outbox.put({ key: `${t}:${key}`, table: t, id: key, at: nowISO() });
        records++;
      }
    }
  }
  let photos = 0;
  for (const b of parsed.blobs ?? []) {
    if (await db.blobs.get(b.id)) continue;
    await db.blobs.put({ id: b.id, full: await dataUrlToBlob(b.full), thumb: await dataUrlToBlob(b.thumb) });
    photos++;
  }
  return { records, photos };
}

export async function storageEstimate(): Promise<{ usage: number; quota: number; persisted: boolean }> {
  const est = (await navigator.storage?.estimate?.()) ?? {};
  const persisted = (await navigator.storage?.persisted?.()) ?? false;
  return { usage: est.usage ?? 0, quota: est.quota ?? 0, persisted };
}

export async function eraseEverything(): Promise<void> {
  await db.delete();
  localStorage.clear();
}
