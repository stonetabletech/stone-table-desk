/**
 * Google sign-in for Calendar + Contacts using Google Identity Services (token model).
 * Needs an OAuth "Web application" client ID from Google Cloud Console (see docs/SETUP.md).
 * Tokens last ~1 hour; reconnecting is one tap and usually needs no password.
 */
import { settingsSnapshot } from '../../data/settings';
import { emit } from '../../lib/events';

interface TokenResponse {
  access_token: string;
  expires_in: number;
  scope: string;
  error?: string;
  error_description?: string;
}
interface TokenClient {
  requestAccessToken(overrides?: { prompt?: string; login_hint?: string }): void;
}
interface GoogleOAuth2 {
  initTokenClient(cfg: {
    client_id: string;
    scope: string;
    callback: (r: TokenResponse) => void;
    error_callback?: (e: { type: string; message?: string }) => void;
  }): TokenClient;
  revoke(token: string, done?: () => void): void;
}
declare global {
  interface Window {
    google?: { accounts: { oauth2: GoogleOAuth2 } };
  }
}

export const GOOGLE_SCOPES = [
  'https://www.googleapis.com/auth/calendar',
  'https://www.googleapis.com/auth/contacts',
  'openid',
  'email',
].join(' ');

const TOKEN_KEY = 'stt.google.token';
const CONNECTED_KEY = 'stt.google.connected';

export class GoogleAuthError extends Error {}

let gisPromise: Promise<void> | null = null;

/** Load the GIS script early so the sign-in popup opens directly from a tap. */
export function loadGis(): Promise<void> {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  if (!gisPromise) {
    gisPromise = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'https://accounts.google.com/gsi/client';
      s.async = true;
      s.onload = () => resolve();
      s.onerror = () => {
        gisPromise = null;
        reject(new Error('Could not load Google sign-in (are you offline?)'));
      };
      document.head.appendChild(s);
    });
  }
  return gisPromise;
}

/** True once the user has connected Google on this device (even if the token has expired). */
export function isGoogleConfigured(): boolean {
  return !!settingsSnapshot().google.clientId && localStorage.getItem(CONNECTED_KEY) === '1';
}

export function storedToken(): string | null {
  try {
    const t = JSON.parse(localStorage.getItem(TOKEN_KEY) ?? 'null') as { token: string; expiresAt: number } | null;
    if (t && t.expiresAt > Date.now() + 60_000) return t.token;
  } catch {
    /* ignore */
  }
  return null;
}

export function hasValidToken(): boolean {
  return !!storedToken();
}

/** Opens Google's consent popup. Call from a click handler. */
export function connectGoogle(): Promise<string> {
  const clientId = settingsSnapshot().google.clientId;
  if (!clientId) return Promise.reject(new Error('Add your Google OAuth client ID in Settings first'));
  const request = () =>
    new Promise<string>((resolve, reject) => {
      const client = window.google!.accounts.oauth2.initTokenClient({
        client_id: clientId,
        scope: GOOGLE_SCOPES,
        callback: (r) => {
          if (r.error || !r.access_token) {
            reject(new Error(r.error_description || r.error || 'Google sign-in failed'));
            return;
          }
          // Google's permission screen has a tick box per permission; both are needed.
          const granted = (r.scope ?? '').split(' ');
          const missing = [
            ['https://www.googleapis.com/auth/calendar', 'Calendar'],
            ['https://www.googleapis.com/auth/contacts', 'Contacts'],
          ]
            .filter(([scope]) => !granted.includes(scope!))
            .map(([, name]) => name);
          if (missing.length) {
            window.google?.accounts.oauth2.revoke(r.access_token);
            reject(new Error(`Google didn’t give access to ${missing.join(' and ')}. Tap Connect Google again and tick every box on Google’s permission screen.`));
            return;
          }
          localStorage.setItem(TOKEN_KEY, JSON.stringify({ token: r.access_token, expiresAt: Date.now() + r.expires_in * 1000 }));
          localStorage.setItem(CONNECTED_KEY, '1');
          emit('google.status', { connected: true });
          resolve(r.access_token);
        },
        error_callback: (e) => reject(new Error(e.message || e.type)),
      });
      client.requestAccessToken({ prompt: localStorage.getItem(CONNECTED_KEY) === '1' ? '' : 'consent' });
    });
  if (window.google?.accounts?.oauth2) return request();
  return loadGis().then(request);
}

export function disconnectGoogle(): void {
  const t = storedToken();
  if (t) window.google?.accounts.oauth2.revoke(t);
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(CONNECTED_KEY);
  emit('google.status', { connected: false });
}

/** Authenticated fetch against Google APIs. Throws GoogleAuthError when a reconnect is needed. */
export async function googleFetch<T>(url: string, init: RequestInit = {}): Promise<T> {
  const token = storedToken();
  if (!token) {
    emit('google.status', { connected: isGoogleConfigured(), needsReconnect: true });
    throw new GoogleAuthError('Google needs reconnecting');
  }
  const res = await fetch(url, {
    ...init,
    headers: { ...(init.headers ?? {}), Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
  });
  if (res.status === 401) {
    localStorage.removeItem(TOKEN_KEY);
    emit('google.status', { connected: true, needsReconnect: true });
    throw new GoogleAuthError('Google session expired');
  }
  if (res.status === 204) return undefined as T;
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Google API ${res.status}: ${body.slice(0, 300)}`);
  }
  return (await res.json()) as T;
}
