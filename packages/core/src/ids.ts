/**
 * Time-sortable unique ids (similar to ULID): 9 chars of base36 time + 12 random chars.
 * Sortable ids keep IndexedDB/Postgres inserts ordered and make merging across devices safe.
 */
export function newId(): string {
  const time = Date.now().toString(36).padStart(9, '0');
  const rand = new Uint8Array(12);
  globalThis.crypto.getRandomValues(rand);
  let r = '';
  for (const b of rand) r += (b % 36).toString(36);
  return time + r;
}

/** Timestamp helper used by repositories. */
export function nowISO(): string {
  return new Date().toISOString();
}
