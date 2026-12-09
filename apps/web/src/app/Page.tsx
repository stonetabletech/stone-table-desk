/** Page chrome: top bar (back, title, actions, sync state) + the live timer bar + content. */
import { useSyncExternalStore, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { activeMinutes, clientName, formatClock } from '@stt/core';
import { useActiveSession, useClient, useNow, useOnline } from '../data/hooks';
import { on, type AppEvents } from '../lib/events';
import { cx } from '../components/ui';

/* ── sync status store (fed by the event bus) ── */
let syncState: AppEvents['sync.status'] = { state: 'disabled' };
const listeners = new Set<() => void>();
on('sync.status', (s) => {
  syncState = s;
  listeners.forEach((l) => l());
});
export function useSyncStatus(): AppEvents['sync.status'] {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => syncState,
  );
}

function SyncIndicator() {
  const online = useOnline();
  const s = useSyncStatus();
  const nav = useNavigate();
  if (!online) return <span className="offline-pill" title="Everything is saved on this phone and will sync when you're back online">Offline</span>;
  if (s.state === 'disabled') return null;
  const cls = s.state === 'syncing' ? 'busy' : s.state === 'error' ? 'err' : 'ok';
  const label = s.state === 'syncing' ? 'Syncing…' : s.state === 'error' ? `Sync problem: ${s.message ?? ''}` : 'Synced';
  return <button className={cx('sync-dot', cls)} style={{ border: 0, padding: 0, cursor: 'pointer' }} title={label} aria-label={label} onClick={() => nav('/settings#sync')} />;
}

export function TimerBar() {
  const session = useActiveSession();
  const client = useClient(session?.clientId);
  const now = useNow(1000);
  const nav = useNavigate();
  if (!session) return null;
  const secs = Math.floor(activeMinutes(session.segments, now) * 60);
  const paused = session.state === 'paused';
  return (
    <div className={cx('timerbar', paused && 'paused')} onClick={() => nav(`/field/${session.id}`)} role="button">
      <span>{paused ? '⏸' : session.kind === 'offsite' ? '🏠' : '⏱'}</span>
      <span className="who">
        {paused ? 'Paused · ' : ''}
        {clientName(client)}
      </span>
      <span className="clock">{formatClock(secs)}</span>
    </div>
  );
}

export function Page({
  title,
  back,
  actions,
  children,
  hideTimer,
}: {
  title: ReactNode;
  /** true = go back in history; a string = go to that route. */
  back?: boolean | string;
  actions?: ReactNode;
  children: ReactNode;
  hideTimer?: boolean;
}) {
  const nav = useNavigate();
  const goBack = () => {
    if (typeof back === 'string') nav(back);
    else if ((window.history.state as { idx?: number } | null)?.idx) nav(-1);
    else nav('/');
  };
  return (
    <>
      <header className="topbar">
        {back ? (
          <button className="btn ghost back" onClick={goBack} aria-label="Back">
            ‹
          </button>
        ) : (
          <img src={`${import.meta.env.BASE_URL}icons/icon.svg`} width={28} height={28} alt="" style={{ borderRadius: 7 }} />
        )}
        <div className="title">{title}</div>
        {actions}
        <SyncIndicator />
      </header>
      {hideTimer ? null : <TimerBar />}
      <main className="main">{children}</main>
    </>
  );
}
