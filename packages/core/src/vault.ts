/**
 * Password vault crypto (Web Crypto: PBKDF2-SHA256 → AES-256-GCM).
 *
 * The master passphrase never leaves the device and is never stored. Every vault entry is
 * encrypted individually, so cloud sync only ever sees ciphertext (end-to-end encrypted).
 * If the passphrase is lost the vault cannot be recovered — by design.
 */
import type { EncryptedBlob } from './types';

const te = new TextEncoder();
const td = new TextDecoder();
export const VAULT_KDF_ITERATIONS = 310_000;
const CHECK_PLAINTEXT = 'stt-vault-check-v1';

export function bytesToB64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]!);
  return btoa(s);
}

export function b64ToBytes(b64: string) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function randomSalt(): string {
  return bytesToB64(globalThis.crypto.getRandomValues(new Uint8Array(16)));
}

export async function deriveVaultKey(passphrase: string, saltB64: string, iterations = VAULT_KDF_ITERATIONS): Promise<CryptoKey> {
  const subtle = globalThis.crypto.subtle;
  const base = await subtle.importKey('raw', te.encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  return subtle.deriveKey(
    { name: 'PBKDF2', salt: b64ToBytes(saltB64), iterations, hash: 'SHA-256' },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function encryptJSON(key: CryptoKey, value: unknown): Promise<EncryptedBlob> {
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const ct = await globalThis.crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, te.encode(JSON.stringify(value)));
  return { v: 1, iv: bytesToB64(iv), ct: bytesToB64(new Uint8Array(ct)) };
}

export async function decryptJSON<T>(key: CryptoKey, blob: EncryptedBlob): Promise<T> {
  const pt = await globalThis.crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64ToBytes(blob.iv) }, key, b64ToBytes(blob.ct));
  return JSON.parse(td.decode(pt)) as T;
}

/** Encrypted known value stored in settings, used to check a passphrase without storing it. */
export async function makeKeyCheck(key: CryptoKey): Promise<EncryptedBlob> {
  return encryptJSON(key, CHECK_PLAINTEXT);
}

export async function verifyKey(key: CryptoKey, check: EncryptedBlob): Promise<boolean> {
  try {
    return (await decryptJSON<string>(key, check)) === CHECK_PLAINTEXT;
  } catch {
    return false;
  }
}

/* ───────────── password generator ───────────── */

const WORDS = (
  'apple river garden window yellow orange purple silver golden tiger lion zebra rabbit monkey parrot ' +
  'sunny cloudy rainy summer winter autumn spring flower rose daisy tulip lily maple willow oak pine ' +
  'butter honey sugar coffee teacup biscuit muffin pancake cookie lemon mango banana cherry grape peach ' +
  'happy lucky jolly quiet gentle brave clever bright cosy warm piano violin guitar trumpet drum ' +
  'ocean island beach harbour valley mountain meadow forest canyon desert castle bridge tower garden ' +
  'kettle teapot blanket pillow candle lantern basket bucket ladder pocket button ribbon marble pebble'
).split(/\s+/);

const pick = (arr: string[] | string) => {
  const r = new Uint32Array(1);
  globalThis.crypto.getRandomValues(r);
  return arr[r[0]! % arr.length]!;
};

/**
 * memorable → "Garden-Teapot-4821" (easy to read out to a 90-year-old and write down)
 * strong    → 16 random characters
 */
export function generatePassword(style: 'memorable' | 'strong' = 'memorable', length = 16): string {
  if (style === 'memorable') {
    const cap = (w: string) => w[0]!.toUpperCase() + w.slice(1);
    const digits = Array.from({ length: 4 }, () => pick('0123456789')).join('');
    return `${cap(pick(WORDS))}-${cap(pick(WORDS))}-${digits}`;
  }
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%&*?';
  return Array.from({ length }, () => pick(chars)).join('');
}

export const VAULT_PRESETS: { service: string; category: string; url?: string }[] = [
  { service: 'Google / Gmail', category: 'Email', url: 'https://accounts.google.com' },
  { service: 'Microsoft / Outlook / Hotmail', category: 'Email', url: 'https://account.microsoft.com' },
  { service: 'Apple ID / iCloud', category: 'Device', url: 'https://appleid.apple.com' },
  { service: 'Yahoo Mail', category: 'Email' },
  { service: 'WhatsApp (PIN)', category: 'Messaging' },
  { service: 'Facebook', category: 'Social' },
  { service: 'Instagram', category: 'Social' },
  { service: 'Netflix', category: 'Streaming' },
  { service: 'DStv / Showmax', category: 'Streaming' },
  { service: 'YouTube Premium', category: 'Streaming' },
  { service: 'Banking app', category: 'Banking' },
  { service: 'Takealot', category: 'Shopping' },
  { service: 'Home Wi-Fi', category: 'Network' },
  { service: 'Router admin', category: 'Network', url: 'http://192.168.1.1' },
  { service: 'Fibre / ISP account', category: 'Network' },
  { service: 'Windows login / PIN', category: 'Device' },
  { service: 'Phone unlock PIN', category: 'Device' },
  { service: 'SIM PIN / PUK', category: 'Device' },
  { service: 'Antivirus', category: 'Software' },
  { service: 'Printer / HP account', category: 'Device' },
  { service: 'Municipality / e-services', category: 'Government' },
  { service: 'SARS eFiling', category: 'Government', url: 'https://www.sarsefiling.co.za' },
  { service: 'Medical aid', category: 'Health' },
  { service: 'Other', category: 'Other' },
];
