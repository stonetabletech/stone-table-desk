/**
 * Durable background task queue (stored in IndexedDB, survives restarts and offline periods).
 * Used for anything that talks to an outside service: Google Calendar/Contacts writes,
 * photo uploads, future WhatsApp Cloud API sends, accounting exports...
 */
import { newId, nowISO } from '@stt/core';
import { db, type TaskRow } from '../data/db';

export type TaskResult = 'done' | 'retry' | 'drop';
export type TaskHandler = (payload: Record<string, unknown>, task: TaskRow) => Promise<TaskResult>;

const handlers = new Map<string, TaskHandler>();
let running = false;

export function registerTask(type: string, handler: TaskHandler): void {
  handlers.set(type, handler);
}

/** Queue a task. A `dedupeKey` replaces any pending task with the same key (latest wins). */
export async function enqueue(type: string, payload: Record<string, unknown>, dedupeKey?: string): Promise<void> {
  const id = dedupeKey ? `${type}:${dedupeKey}` : `${type}:${newId()}`;
  await db.tasks.put({ id, type, payload, attempts: 0, nextAt: nowISO(), createdAt: nowISO() });
  void runTasks();
}

export async function pendingTaskCount(type?: string): Promise<number> {
  return type ? db.tasks.where('type').equals(type).count() : db.tasks.count();
}

export async function runTasks(): Promise<void> {
  if (running || !navigator.onLine) return;
  running = true;
  try {
    const due = await db.tasks.where('nextAt').belowOrEqual(nowISO()).toArray();
    for (const task of due) {
      const handler = handlers.get(task.type);
      if (!handler) continue;
      try {
        const res = await handler(task.payload, task);
        if (res === 'done' || res === 'drop') await db.tasks.delete(task.id);
        else await backoff(task, 'waiting');
      } catch (e) {
        await backoff(task, e instanceof Error ? e.message : String(e));
      }
    }
  } finally {
    running = false;
  }
}

async function backoff(task: TaskRow, error: string) {
  const attempts = task.attempts + 1;
  const delayMin = Math.min(60 * 6, 2 ** Math.min(attempts, 8)); // 2,4,8…min, max 6h
  await db.tasks.update(task.id, {
    attempts,
    lastError: error,
    nextAt: new Date(Date.now() + delayMin * 60_000).toISOString(),
  });
}

/** Re-try everything now (e.g. after reconnecting Google). */
export async function retryAllTasks(type?: string): Promise<void> {
  const rows = type ? await db.tasks.where('type').equals(type).toArray() : await db.tasks.toArray();
  await db.tasks.bulkPut(rows.map((r) => ({ ...r, nextAt: nowISO() })));
  await runTasks();
}
