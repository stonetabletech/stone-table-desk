/**
 * Start-up wiring: registers background task handlers, keeps storage persistent, and
 * syncs whenever the phone comes back online, the app is reopened, or data changes.
 */
import '../integrations/google/calendar'; // registers gcal.* tasks
import '../integrations/google/contacts'; // registers gcontacts.* tasks
import { scheduleSync, syncNow } from '../sync/cloud'; // also registers media.* tasks
import { runTasks } from '../sync/tasks';
import { getPrefs, getSettings } from '../data/settings';
import { on, toast } from '../lib/events';
import { loadGis } from '../integrations/google/auth';
import { lockVault } from '../services/vault';
import { watchSharedDevice } from '../sync/device';
import { googleCatchUp } from '../integrations/google/catchup';
import { autoPullContacts } from '../integrations/google/contacts';

export function applyTheme(theme = getPrefs().theme): void {
  if (theme === 'auto') document.documentElement.removeAttribute('data-theme');
  else document.documentElement.setAttribute('data-theme', theme);
}

let started = false;

export async function bootstrap(): Promise<void> {
  if (started) return;
  started = true;
  applyTheme();
  window.addEventListener('stt-prefs', () => applyTheme());

  // Ask the browser not to evict our offline database under storage pressure.
  try {
    await navigator.storage?.persist?.();
  } catch {
    /* not supported */
  }

  const settings = await getSettings();
  if (settings.google.clientId) loadGis().catch(() => undefined);

  const kick = () => {
    void runTasks();
    void syncNow();
    void googleCatchUp(); // finish Google work that devices without Google couldn't do
    void autoPullContacts(); // bring in edits made in Google Contacts
  };
  window.addEventListener('online', () => {
    toast('Back online — syncing', 'info');
    kick();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') kick();
  });
  // Live updates push changes instantly; this catch-up is the safety net if that connection drops.
  window.setInterval(() => document.visibilityState === 'visible' && kick(), 30_000);
  watchSharedDevice();
  on('entity.saved', () => scheduleSync());
  window.setTimeout(kick, 1500);

  // Lock the password vault when the app is sent to the background for a while.
  let hiddenAt = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') hiddenAt = Date.now();
    else if (hiddenAt && Date.now() - hiddenAt > settings.vault.autoLockMinutes * 60_000) lockVault();
  });

  void registerPwa();
}

async function registerPwa(): Promise<void> {
  if (import.meta.env.DEV) return;
  try {
    const { registerSW } = await import('virtual:pwa-register');
    const update = registerSW({
      onNeedRefresh() {
        toast('A new version is ready', 'info', { label: 'Update', run: () => void update(true) });
      },
      onOfflineReady() {
        toast('Ready to work offline', 'success');
      },
    });
  } catch {
    /* service worker unavailable (e.g. http) */
  }
}
