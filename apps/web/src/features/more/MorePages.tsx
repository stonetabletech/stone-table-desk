import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { clientName, formatDate, formatTime, type Reminder } from '@stt/core';
import { Page } from '../../app/Page';
import { useAll, useClients } from '../../data/hooks';
import { remindersRepo } from '../../data/repos';
import { Button, Chip, Empty } from '../../components/ui';
import { ReminderSheet } from '../work/WorkSheets';

const LINKS: { to: string; icon: string; label: string; sub: string }[] = [
  { to: '/search', icon: '🔎', label: 'Ask / search', sub: 'Find anything by typing or speaking' },
  { to: '/jobs', icon: '🧰', label: 'Jobs & projects', sub: 'Open work, unbilled time' },
  { to: '/vault', icon: '🔐', label: 'Password vault', sub: "Every client's saved accounts" },
  { to: '/reminders', icon: '⏰', label: 'Follow-ups', sub: 'Things you promised to check' },
  { to: '/reports', icon: '📊', label: 'Reports', sub: 'Income, hours, top clients, CSV export' },
  { to: '/work/start?kind=offsite', icon: '🏠', label: 'Off-site work timer', sub: 'Time work done at home for a client' },
  { to: '/settings', icon: '⚙️', label: 'Settings', sub: 'Business, rates, Google, sync, backup' },
];

export function MorePage() {
  const nav = useNavigate();
  return (
    <Page title="More">
      <div className="list">
        {LINKS.map((l) => (
          <div key={l.to} className="item" onClick={() => nav(l.to)}>
            <span style={{ fontSize: '1.4rem' }}>{l.icon}</span>
            <div className="grow">
              <div className="title">{l.label}</div>
              <div className="sub">{l.sub}</div>
            </div>
            <span className="muted">›</span>
          </div>
        ))}
      </div>
      <div className="tiny muted center mt">
        Stone Table Desk v{__APP_VERSION__} · Stone Table Tech Solutions
      </div>
    </Page>
  );
}

export function RemindersPage() {
  const reminders = useAll<Reminder>('reminders') ?? [];
  const clients = useClients() ?? [];
  const nav = useNavigate();
  const [showDone, setShowDone] = useState(false);
  const [adding, setAdding] = useState(false);
  const byId = useMemo(() => new Map(clients.map((c) => [c.id, c])), [clients]);
  const list = reminders.filter((r) => r.done === showDone).sort((a, b) => (showDone ? b.dueAt.localeCompare(a.dueAt) : a.dueAt.localeCompare(b.dueAt)));
  const now = new Date().toISOString();
  return (
    <Page
      title="Follow-ups"
      back
      actions={
        <Button size="sm" variant="primary" onClick={() => setAdding(true)}>
          + New
        </Button>
      }
    >
      <div className="stack">
        <div className="chips">
          <Chip active={!showDone} onClick={() => setShowDone(false)}>
            To do
          </Chip>
          <Chip active={showDone} onClick={() => setShowDone(true)}>
            Done
          </Chip>
        </div>
        {list.length ? (
          <div className="list">
            {list.map((r) => (
              <div key={r.id} className="item">
                <input type="checkbox" checked={r.done} onChange={() => remindersRepo.patch(r.id, { done: !r.done })} aria-label="Done" />
                <div className="grow" onClick={() => r.clientId && nav(`/clients/${r.clientId}`)}>
                  <div className="title">{r.title}</div>
                  <div className="sub" style={!r.done && r.dueAt < now ? { color: 'var(--critical)' } : undefined}>
                    {!r.done && r.dueAt < now ? '⚠ overdue · ' : ''}
                    {formatDate(r.dueAt)} {formatTime(r.dueAt)}
                    {r.clientId ? ` · ${clientName(byId.get(r.clientId))}` : ''}
                  </div>
                </div>
                <button className="btn ghost sm" aria-label="Delete" onClick={() => confirm('Delete this reminder?') && remindersRepo.remove(r.id)}>
                  ✕
                </button>
              </div>
            ))}
          </div>
        ) : (
          <Empty icon="⏰" title={showDone ? 'Nothing done yet' : 'No follow-ups'} />
        )}
      </div>
      <ReminderSheet open={adding} onClose={() => setAdding(false)} />
    </Page>
  );
}
