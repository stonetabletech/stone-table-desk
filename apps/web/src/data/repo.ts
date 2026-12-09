/**
 * Repository layer: the ONLY way features write data.
 * Every write stamps timestamps, records a change in the outbox for cloud sync, and emits an event.
 */
import { newId, nowISO, type Entity } from '@stt/core';
import type { Table } from 'dexie';
import { db, type SyncTable } from './db';
import { emit } from '../lib/events';

type Writable<T extends Entity> = Omit<T, 'id' | 'createdAt' | 'updatedAt'> & Partial<Pick<T, 'id' | 'createdAt' | 'updatedAt'>>;

export function table<T>(name: SyncTable): Table<T, string> {
  return db.table(name) as Table<T, string>;
}

export const alive = <T extends Entity>(x: T | undefined | null): x is T => !!x && !x.deletedAt;

export function createRepo<T extends Entity>(name: SyncTable) {
  const t = () => table<T>(name);

  async function get(id: string | null | undefined): Promise<T | undefined> {
    if (!id) return undefined;
    const row = await t().get(id);
    return alive(row) ? row : undefined;
  }

  async function all(): Promise<T[]> {
    return (await t().toArray()).filter((r) => !r.deletedAt);
  }

  async function where(index: string, value: string): Promise<T[]> {
    return (await t().where(index).equals(value).toArray()).filter((r) => !r.deletedAt);
  }

  async function save(data: Writable<T>): Promise<T> {
    const ts = nowISO();
    const existing = data.id ? await t().get(data.id) : undefined;
    const rec = {
      ...existing,
      ...data,
      id: data.id ?? newId(),
      createdAt: existing?.createdAt ?? data.createdAt ?? ts,
      updatedAt: ts,
    } as T;
    await db.transaction('rw', t(), db.outbox, async () => {
      await t().put(rec);
      await db.outbox.put({ key: `${name}:${rec.id}`, table: name, id: rec.id, at: ts });
    });
    emit('entity.saved', { table: name, id: rec.id });
    return rec;
  }

  async function patch(id: string, changes: Partial<T>): Promise<T> {
    const existing = await t().get(id);
    if (!existing) throw new Error(`${name} ${id} not found`);
    return save({ ...existing, ...changes, id } as Writable<T>);
  }

  /** Soft delete so other devices learn about it during sync. */
  async function remove(id: string): Promise<void> {
    const existing = await t().get(id);
    if (!existing) return;
    await save({ ...existing, deletedAt: nowISO() } as Writable<T>);
  }

  return { name, table: t, get, all, where, save, patch, remove };
}
