/**
 * Your own phone or computer stays signed in. A shared or borrowed computer is signed out and
 * wiped when the browser is closed, or after 30 minutes without use, whichever comes first.
 *
 * "Browser closed" is detected with a session cookie: browsers delete cookies without an expiry
 * date when they close. (Browsers set to restore the last session may keep it; the idle timer
 * covers that case.) Nothing is wiped while changes made on this device are still waiting to
 * upload, unless the session has expired, in which case it tries to upload them first.
 */
import { db } from '../data/db';
import { cloudSignOut, lastSyncError, syncNow } from './cloud';

const SHARED_KEY = 'stt.sharedDevice';
const ACTIVE_KEY = 'stt.lastActive';
const COOKIE = 'stt_open';
export const SHARED_IDLE_MINUTES = 30;

export const isSharedDevice = (): boolean => localStorage.getItem(SHARED_KEY) === '1';

const cookiePath = () => location.pathname.replace(/[^/]*$/, '') || '/';
const hasOpenCookie = () => document.cookie.split('; ').some((c) => c.startsWith(`${COOKIE}=`));

/** Call right after signing in. */
export function rememberDevice(shared: boolean): void {
  if (!shared) {
    localStorage.removeItem(SHARED_KEY);
    return;
  }
  localStorage.setItem(SHARED_KEY, '1');
  document.cookie = `${COOKIE}=1; path=${cookiePath()}; SameSite=Strict`; // no expiry: gone when the browser closes
  touchActivity(true);
}

let lastTouch = 0;
export function touchActivity(force = false): void {
  const now = Date.now();
  if (!force && now - lastTouch < 15_000) return;
  lastTouch = now;
  if (isSharedDevice()) localStorage.setItem(ACTIVE_KEY, String(now));
}

/** A shared computer's session is over: the browser was closed, or it sat unused too long. */
export function sharedSessionExpired(): boolean {
  if (!isSharedDevice()) return false;
  const last = Number(localStorage.getItem(ACTIVE_KEY) ?? 0);
  return !hasOpenCookie() || Date.now() - last > SHARED_IDLE_MINUTES * 60_000;
}

/**
 * Signs this device out (your other devices stay signed in) and removes everything this app
 * stored in this browser. Refuses while changes made here haven't reached the cloud, unless
 * `force` (used when a shared session has already expired, after one last upload attempt).
 */
export async function signOutAndErase({ force = false } = {}): Promise<void> {
  if ((await db.outbox.count()) > 0) {
    await Promise.race([syncNow(), new Promise((r) => setTimeout(r, 10_000))]);
  }
  const waiting = await db.outbox.count();
  if (waiting > 0 && !force) {
    throw new Error(
      `${waiting} change${waiting === 1 ? '' : 's'} made on this device ${waiting === 1 ? "hasn't" : "haven't"} reached the cloud yet` +
        `${lastSyncError() ? ` (${lastSyncError()})` : ''}. Connect to the internet, let it sync, then sign out.`,
    );
  }
  // Cancel this browser's Google access too (it only lasts an hour, but don't leave it behind).
  try {
    const google = JSON.parse(localStorage.getItem('stt.google.token') ?? 'null') as { token?: string } | null;
    if (google?.token) await fetch('https://oauth2.googleapis.com/revoke', { method: 'POST', mode: 'no-cors', body: new URLSearchParams({ token: google.token }) });
  } catch {
    /* offline: the token expires within the hour anyway */
  }
  try {
    await cloudSignOut();
  } catch {
    /* offline: the saved sign-in is removed below anyway */
  }
  await db.delete();
  for (const key of Object.keys(localStorage)) if (key.startsWith('stt.')) localStorage.removeItem(key);
  sessionStorage.clear();
  document.cookie = `${COOKIE}=; path=${cookiePath()}; max-age=0`;
  location.replace(location.pathname); // start again at the sign-in page
}

/** Watches a shared computer for inactivity. Call once at start-up. */
export function watchSharedDevice(): void {
  if (!isSharedDevice()) return;
  for (const ev of ['pointerdown', 'keydown', 'scroll', 'touchstart'] as const) {
    window.addEventListener(ev, () => touchActivity(), { passive: true, capture: true });
  }
  const check = () => {
    if (sharedSessionExpired()) void signOutAndErase({ force: true });
  };
  window.setInterval(check, 60_000);
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && check());
}
