/**
 * Vault session: holds the decryption key in memory only while unlocked, auto-locks after
 * inactivity, and keeps decrypted entries in memory (never on disk).
 */
import { useSyncExternalStore } from 'react';
import {
  decryptJSON,
  deriveVaultKey,
  encryptJSON,
  makeKeyCheck,
  randomSalt,
  verifyKey,
  VAULT_KDF_ITERATIONS,
  type VaultEntry,
  type VaultSecret,
} from '@stt/core';
import { db } from '../data/db';
import { vaultRepo } from '../data/repos';
import { getSettings, updateSettings } from '../data/settings';

let key: CryptoKey | null = null;
let lockTimer: number | undefined;
let autoLockMinutes = 10;
const listeners = new Set<() => void>();
const cache = new Map<string, { updatedAt: string; secret: VaultSecret }>();

const notify = () => listeners.forEach((l) => l());

export function isUnlocked(): boolean {
  return key !== null;
}

export function useVaultUnlocked(): boolean {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => key !== null,
  );
}

/** Any vault activity pushes back the auto-lock. */
export function touchVault(): void {
  if (!key) return;
  window.clearTimeout(lockTimer);
  lockTimer = window.setTimeout(lockVault, autoLockMinutes * 60_000);
}

export function lockVault(): void {
  key = null;
  cache.clear();
  window.clearTimeout(lockTimer);
  notify();
}

export async function isVaultSetUp(): Promise<boolean> {
  const s = await getSettings();
  return !!(s.vault.salt && s.vault.check);
}

export async function setupVault(passphrase: string): Promise<void> {
  if (passphrase.length < 6) throw new Error('Use at least 6 characters');
  const salt = randomSalt();
  const k = await deriveVaultKey(passphrase, salt, VAULT_KDF_ITERATIONS);
  const check = await makeKeyCheck(k);
  await updateSettings((s) => {
    s.vault.salt = salt;
    s.vault.check = check;
    s.vault.iterations = VAULT_KDF_ITERATIONS;
  });
  key = k;
  touchVault();
  notify();
}

export async function unlockVault(passphrase: string): Promise<boolean> {
  const s = await getSettings();
  if (!s.vault.salt || !s.vault.check) throw new Error('Vault is not set up yet');
  const k = await deriveVaultKey(passphrase, s.vault.salt, s.vault.iterations ?? VAULT_KDF_ITERATIONS);
  if (!(await verifyKey(k, s.vault.check))) return false;
  key = k;
  autoLockMinutes = s.vault.autoLockMinutes || 10;
  touchVault();
  notify();
  return true;
}

export async function changePassphrase(oldPass: string, newPass: string): Promise<void> {
  if (!(await unlockVault(oldPass))) throw new Error('Current passphrase is wrong');
  const entries = (await db.vault.toArray()).filter((e) => !e.deletedAt);
  const secrets = await Promise.all(entries.map((e) => decryptEntry(e)));
  const salt = randomSalt();
  const k = await deriveVaultKey(newPass, salt, VAULT_KDF_ITERATIONS);
  const check = await makeKeyCheck(k);
  for (let i = 0; i < entries.length; i++) {
    await vaultRepo.save({ ...entries[i]!, enc: await encryptJSON(k, secrets[i]) });
  }
  await updateSettings((s) => {
    s.vault.salt = salt;
    s.vault.check = check;
    s.vault.iterations = VAULT_KDF_ITERATIONS;
  });
  key = k;
  cache.clear();
  notify();
}

function requireKey(): CryptoKey {
  if (!key) throw new Error('Vault is locked');
  touchVault();
  return key;
}

export async function decryptEntry(e: VaultEntry): Promise<VaultSecret> {
  const hit = cache.get(e.id);
  if (hit && hit.updatedAt === e.updatedAt) return hit.secret;
  const secret = await decryptJSON<VaultSecret>(requireKey(), e.enc);
  cache.set(e.id, { updatedAt: e.updatedAt, secret });
  return secret;
}

export async function saveSecret(clientId: string, secret: VaultSecret, id?: string): Promise<VaultEntry> {
  const enc = await encryptJSON(requireKey(), secret);
  const saved = await vaultRepo.save({ id, clientId, enc } as VaultEntry);
  cache.set(saved.id, { updatedAt: saved.updatedAt, secret });
  return saved;
}

export async function deleteSecret(id: string): Promise<void> {
  await vaultRepo.remove(id);
  cache.delete(id);
}

/** Decrypts every entry (for global vault search). */
export async function decryptAll(clientId?: string): Promise<{ entry: VaultEntry; secret: VaultSecret }[]> {
  const rows = clientId ? await db.vault.where('clientId').equals(clientId).toArray() : await db.vault.toArray();
  const out: { entry: VaultEntry; secret: VaultSecret }[] = [];
  for (const entry of rows) {
    if (entry.deletedAt) continue;
    try {
      out.push({ entry, secret: await decryptEntry(entry) });
    } catch {
      /* entry encrypted with a different key (e.g. old device) — skip */
    }
  }
  return out;
}

export function secretSearchText(s: VaultSecret): string {
  return [s.service, s.category, s.username, s.email, s.url, s.notes, s.source, s.phone].filter(Boolean).join(' ').toLowerCase();
}
