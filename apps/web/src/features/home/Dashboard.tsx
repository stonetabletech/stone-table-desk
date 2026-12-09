import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  addDays,
  agingBuckets,
  clientName,
  formatDate,
  formatDuration,
  formatTime,
  startOfDay,
  upcomingDates,
  whatsappPhone,
  type Invoice,
  type Job,
  type Payment,
  type Reminder,
} from '@stt/core';
import { Page } from '../../app/Page';
import { useAll, useClients, useNow } from '../../data/hooks';
import { useSettings } from '../../data/settings';
import { remindersRepo } from '../../data/repos';
import { unbilledSummary } from '../../services/invoicing';
import { composeMessage, navTargetFor, openExternal, telUrl, wazeUrl, whatsappUrl } from '../../lib/links';
import { Button, KPI, money, Section } from '../../components/ui';
import { IconMic, IconSearch } from '../../components/icons';
import { useAppointmentsBetween } from '../calendar/shared';

export function Dashboard() {
  const nav = useNavigate();
  const now = useNow(60_000);
  const settings = useSettings();
  const clients = useClients() ?? [];
  const invoices = useAll<Invoice>('invoices') ?? [];
  const payments = useAll<Payment>('payments') ?? [];
  const jobs = useAll<Job>('jobs') ?? [];
  const reminders = useAll<Reminder>('reminders') ?? [];
  const unbilled = useLiveQuery(() => unbilledSummary(), []) ?? [];
  const today = startOfDay(now);
  const appts = useAppointmentsBetween(today, addDays(today, 1)).filter((a) => a.status !== 'cancelled').sort((a, b) => a.start.localeCompare(b.start));
  const byId = useMemo(() => new Map(clients.map((c) => [c.id, c])), [clients]);

  const aging = agingBuckets(invoices, payments);
  const ready = jobs.filter((j) => j.status === 'completed');
  const unbilledMin = unbilled.reduce((s, u) => s + u.minutes, 0);
  const due = reminders.filter((r) => !r.done && new Date(r.dueAt) <= addDays(today, 1)).sort((a, b) => a.dueAt.localeCompare(b.dueAt));
  const dates = upcomingDates(clients, now, 14);
  const hour = now.getHours();
  const hello = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';

  return (
    <Page title={settings.business.name || 'Stone Table Desk'}>
      <div className="stack">
        <div>
          <div className="bold" style={{ fontSize: '1.3rem' }}>
            {hello}
            {settings.business.ownerName ? `, ${settings.business.ownerName.split(' ')[0]}` : ''}
          </div>
          <div className="small muted">{formatDate(now)}</div>
        </div>

        <div className="searchbar" onClick={() => nav('/search')} role="button">
          <IconSearch />
          <input readOnly placeholder="Ask: “RAM upgrade in Amber Valley last year…”" onFocus={() => nav('/search')} />
          <button className="mic" aria-label="Ask by voice" onClick={(e) => { e.stopPropagation(); nav('/search'); }}>
            <IconMic />
          </button>
        </div>

        <Section title={`Today · ${appts.length} appointment${appts.length === 1 ? '' : 's'}`} right={<Button size="sm" variant="ghost" onClick={() => nav('/calendar')}>Calendar ›</Button>}>
          {appts.length ? (
            <div className="list">
              {appts.map((a) => {
                const c = byId.get(a.clientId);
                const past = new Date(a.end) < now;
                const waze = c ? wazeUrl({ ...navTargetFor(c), ...(a.location?.pin ? { pin: a.location.pin } : {}) }) : null;
                return (
                  <div key={a.id} className="item" style={past && a.status === 'done' ? { opacity: 0.55 } : undefined} onClick={() => nav(`/appointments/${a.id}`)}>
                    <div style={{ width: 48 }} className="bold small">
                      {formatTime(a.start)}
                    </div>
                    <div className="grow">
                      <div className="title ellipsis">
                        {a.emergency ? '🚨 ' : ''}
                        {clientName(c)}
                      </div>
                      <div className="sub ellipsis">
                        {a.status === 'done' ? '✓ ' : a.status === 'in_progress' ? '⏱ ' : ''}
                        {a.title}
                      </div>
                    </div>
                    {waze && a.status !== 'done' ? (
                      <Button size="sm" onClick={(e) => { e.stopPropagation(); openExternal(waze); }} aria-label="Navigate with Waze">
                        🚗
                      </Button>
                    ) : null}
                    {c?.phones[0] && a.status !== 'done' ? (
                      <Button size="sm" onClick={(e) => { e.stopPropagation(); window.location.href = telUrl(c.phones[0]!.number); }} aria-label="Call">
                        📞
                      </Button>
                    ) : null}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="card row between">
              <span className="small muted">Nothing booked today.</span>
              <Button size="sm" onClick={() => nav('/calendar/new')}>
                + Book
              </Button>
            </div>
          )}
        </Section>

        <div className="kpis">
          <KPI label="Owed to you" value={money(aging.total)} sub={aging.total - aging.current > 0 ? `${money(aging.total - aging.current)} overdue` : 'nothing overdue'} onClick={() => nav('/invoices')} />
          <KPI label="Not yet invoiced" value={formatDuration(Math.round(unbilledMin))} sub={`${unbilled.length} client${unbilled.length === 1 ? '' : 's'}`} onClick={() => nav('/invoices')} />
          <KPI label="Jobs ready to invoice" value={ready.length} sub="marked complete" onClick={() => nav('/jobs')} />
          <KPI label="Open jobs" value={jobs.filter((j) => ['open', 'scheduled', 'in_progress', 'on_hold'].includes(j.status)).length} onClick={() => nav('/jobs')} />
        </div>

        {due.length ? (
          <Section title="Follow-ups due" right={<Button size="sm" variant="ghost" onClick={() => nav('/reminders')}>All ›</Button>}>
            <div className="list">
              {due.map((r) => (
                <div key={r.id} className="item">
                  <input type="checkbox" checked={r.done} onChange={() => remindersRepo.patch(r.id, { done: true })} aria-label="Done" />
                  <div className="grow" onClick={() => r.clientId && nav(`/clients/${r.clientId}`)}>
                    <div className="title">{r.title}</div>
                    <div className="sub">
                      {r.clientId ? `${clientName(byId.get(r.clientId))} · ` : ''}
                      {new Date(r.dueAt) < today ? `overdue since ${formatDate(r.dueAt, false)}` : formatTime(r.dueAt)}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </Section>
        ) : null}

        {dates.length ? (
          <Section title="Birthdays & anniversaries">
            <div className="list">
              {dates.map((d) => {
                const c = byId.get(d.clientId);
                const wa = c ? whatsappPhone(c) : undefined;
                return (
                  <div key={`${d.clientId}-${d.kind}-${d.isSpouse}`} className="item" onClick={() => nav(`/clients/${d.clientId}`)}>
                    <span>{d.kind === 'birthday' ? '🎂' : '💍'}</span>
                    <div className="grow">
                      <div className="title">{d.who}</div>
                      <div className="sub">
                        {d.inDays === 0 ? 'Today!' : d.inDays === 1 ? 'Tomorrow' : `in ${d.inDays} days`} · {formatDate(d.date, false)}
                        {d.turning ? ` · ${d.kind === 'birthday' ? 'turns' : ''} ${d.turning}${d.kind === 'anniversary' ? ' years' : ''}` : ''}
                      </div>
                    </div>
                    {wa ? (
                      <Button
                        size="sm"
                        onClick={(e) => {
                          e.stopPropagation();
                          openExternal(whatsappUrl(wa, composeMessage(d.kind, c, { referAs: d.referAs })));
                        }}
                      >
                        💬
                      </Button>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </Section>
        ) : null}

        {!clients.length ? (
          <div className="card stack-sm">
            <div className="bold">👋 Getting started</div>
            <div className="small">1. Add your business details, bank details and rates in Settings.</div>
            <div className="small">2. Connect Google Calendar & Contacts (Settings → Google).</div>
            <div className="small">3. Add a client, or import them from Google Contacts.</div>
            <div className="small">4. Install this app: browser menu → “Add to Home screen”.</div>
            <Button variant="primary" onClick={() => nav('/settings')}>
              Open Settings
            </Button>
          </div>
        ) : null}
      </div>
    </Page>
  );
}
