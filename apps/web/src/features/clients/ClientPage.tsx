import { useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  clientBalance,
  clientName,
  daysBetween,
  formatAddress,
  formatDate,
  formatTime,
  fullName,
  initials,
  INVOICE_STATE_LABEL,
  invoiceState,
  nextAnniversary,
  paidFor,
  prettyPhone,
  referTo,
  yearsSince,
  type Client,
  type Device,
  type MediaItem,
  type Payment,
  type Invoice,
  type InvoiceState,
  type PersonDetails,
} from '@stt/core';
import { Page } from '../../app/Page';
import {
  useClient,
  useClientAppointments,
  useClientDevices,
  useClientInvoices,
  useClientJobs,
  useClientMedia,
  useClientNotes,
  useClientPayments,
  useClientSessions,
  useClientVault,
} from '../../data/hooks';
import { buildTimeline } from '../../services/history';
import { createJob } from '../../services/work';
import { composeMessage, moneyVar, openExternal, telUrl, whatsappUrl } from '../../lib/links';
import { Badge, Button, Chip, Empty, money, Section, Tabs, type Tone } from '../../components/ui';
import { Action, ContactActions } from '../../components/ContactActions';
import { MapPin } from '../../components/MapPin';
import { AddPhotos, Gallery } from '../../components/Gallery';
import { Timeline } from '../../components/Timeline';
import { ClientVault } from '../vault/VaultParts';
import { DevicesPanel } from './DevicesPanel';
import { PaymentSheet } from '../invoices/PaymentSheet';
import { PHOTO_TAGS } from '../../services/media';

type Tab = 'overview' | 'history' | 'vault' | 'media' | 'devices' | 'jobs' | 'account';

export const STATE_TONE: Record<InvoiceState, Tone> = { paid: 'good', partial: 'warning', overdue: 'critical', due: 'accent', draft: undefined, void: undefined };

export function ClientPage() {
  const { id } = useParams();
  const client = useClient(id);
  const [params, setParams] = useSearchParams();
  const tab = (params.get('tab') as Tab) || 'overview';
  const setTab = (t: string) => setParams({ tab: t }, { replace: true });
  const nav = useNavigate();

  const jobs = useClientJobs(id) ?? [];
  const appts = useClientAppointments(id) ?? [];
  const sessions = useClientSessions(id) ?? [];
  const notes = useClientNotes(id) ?? [];
  const invoices = useClientInvoices(id) ?? [];
  const payments = useClientPayments(id) ?? [];
  const media = useClientMedia(id) ?? [];
  const devices = useClientDevices(id) ?? [];
  const vault = useClientVault(id) ?? [];

  const timeline = useMemo(
    () => buildTimeline({ jobs, appointments: appts, sessions, notes, invoices, payments, media, devices, vault }),
    [jobs, appts, sessions, notes, invoices, payments, media, devices, vault],
  );

  if (client === undefined) return <Page title="" back>{null}</Page>;
  if (client === null) return <Page title="Client not found" back="/clients"><Empty title="This client was deleted or doesn't exist" /></Page>;

  const balance = clientBalance(invoices, payments);

  return (
    <Page
      title={clientName(client)}
      back
      actions={
        <Button size="sm" onClick={() => nav(`/clients/${client.id}/edit`)}>
          Edit
        </Button>
      }
    >
      <div className="stack">
        <div className="row">
          <div className="avatar lg">{initials(clientName(client))}</div>
          <div className="grow">
            <div className="refer-banner">
              <span className="tiny muted">Say</span>
              <span className="say">“{referTo(client)}”</span>
            </div>
            {client.spouse?.firstName ? <div className="tiny muted mt">Spouse: “{referTo(client.spouse)}” ({fullName(client.spouse)})</div> : null}
          </div>
        </div>
        {balance > 0 ? (
          <div className="callout danger row between" onClick={() => setTab('account')} style={{ cursor: 'pointer' }}>
            <span>
              Owes <b>{money(balance)}</b>
            </span>
            <span className="tiny">View account ›</span>
          </div>
        ) : null}

        <Tabs<Tab>
          value={tab}
          onChange={setTab}
          tabs={[
            { id: 'overview', label: 'Overview' },
            { id: 'history', label: 'History', count: timeline.length },
            { id: 'vault', label: 'Passwords', count: vault.length },
            { id: 'media', label: 'Photos', count: media.length },
            { id: 'devices', label: 'Devices', count: devices.length },
            { id: 'jobs', label: 'Jobs', count: jobs.filter((j) => !['invoiced', 'cancelled'].includes(j.status)).length },
            { id: 'account', label: 'Account' },
          ]}
        />

        {tab === 'overview' ? <Overview client={client} appts={appts} jobs={jobs} /> : null}
        {tab === 'history' ? <Timeline items={timeline} onTab={setTab} /> : null}
        {tab === 'vault' ? <ClientVault clientId={client.id} /> : null}
        {tab === 'media' ? <MediaTab clientId={client.id} media={media} devices={devices} /> : null}
        {tab === 'devices' ? <DevicesPanel clientId={client.id} devices={devices} media={media} /> : null}
        {tab === 'jobs' ? <JobsTab clientId={client.id} jobs={jobs} /> : null}
        {tab === 'account' ? <AccountTab client={client} invoices={invoices} payments={payments} /> : null}
      </div>
    </Page>
  );
}

function PersonContact({ p }: { p: PersonDetails }) {
  return (
    <div className="stack-sm">
      {p.phones.map((ph, i) => (
        <div key={i} className="row">
          <span className="tiny muted" style={{ width: 60 }}>
            {ph.label}
          </span>
          <a className="grow" href={telUrl(ph.number)}>
            {prettyPhone(ph.number)}
          </a>
          {ph.whatsapp ? (
            <Button size="sm" variant="ghost" onClick={() => openExternal(whatsappUrl(ph.number, `Hi ${referTo(p)}, `))} aria-label="WhatsApp">
              💬
            </Button>
          ) : null}
        </div>
      ))}
      {p.emails.map((e, i) => (
        <div key={i} className="row">
          <span className="tiny muted" style={{ width: 60 }}>
            {e.label}
          </span>
          <a className="grow ellipsis" href={`mailto:${e.address}`}>
            {e.address}
          </a>
        </div>
      ))}
    </div>
  );
}

function DateLine({ label, date }: { label: string; date?: string }) {
  if (!date) return null;
  const next = nextAnniversary(date);
  const years = yearsSince(date);
  const inDays = next ? daysBetween(new Date(), next) : null;
  return (
    <div className="row between small">
      <span className="muted">{label}</span>
      <span>
        {date.startsWith('--') ? date.slice(2) : formatDate(date)}
        {years !== null ? ` · ${years} yrs` : ''}
        {inDays !== null && inDays <= 30 ? <Badge tone="accent">{inDays === 0 ? 'today! 🎉' : `in ${inDays} days`}</Badge> : null}
      </span>
    </div>
  );
}

function Overview({ client, appts, jobs }: { client: Client; appts: { id: string; start: string; title: string; status: string }[]; jobs: { id: string; number: string; title: string; status: string }[] }) {
  const nav = useNavigate();
  const upcoming = appts.filter((a) => a.start >= new Date().toISOString() && !['cancelled', 'done', 'no_show'].includes(a.status)).sort((a, b) => a.start.localeCompare(b.start));
  const openJobs = jobs.filter((j) => ['open', 'scheduled', 'in_progress', 'on_hold', 'completed'].includes(j.status));
  return (
    <div className="stack">
      <ContactActions
        client={client}
        extra={
          <>
            <Action icon="📅" label="Book" onClick={() => nav(`/calendar/new?clientId=${client.id}`)} />
            <Action icon="⏱" label="Timer" onClick={() => nav(`/work/start?kind=onsite&clientId=${client.id}`)} />
          </>
        }
      />

      {upcoming.length ? (
        <div className="list">
          {upcoming.slice(0, 3).map((a) => (
            <div key={a.id} className="item" onClick={() => nav(`/appointments/${a.id}`)}>
              <span>📅</span>
              <div className="grow">
                <div className="title">{a.title}</div>
                <div className="sub">
                  {formatDate(a.start)} at {formatTime(a.start)}
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : null}

      <div className="card stack">
        <div className="card-title">
          <h3>Contact</h3>
          {client.preferredContact ? <Badge>prefers {client.preferredContact}</Badge> : null}
        </div>
        <PersonContact p={client} />
        {!client.phones.length && !client.emails.length ? <div className="tiny muted">No numbers saved</div> : null}
      </div>

      <div className="card stack">
        <div className="card-title">
          <h3>Address</h3>
        </div>
        <div className="pre">{formatAddress(client.physicalAddress, true) || <span className="muted">No address yet</span>}</div>
        {client.directions ? <div className="callout info small">🧭 {client.directions}</div> : null}
        {client.accessNotes ? <div className="callout small">🔑 {client.accessNotes}</div> : null}
        {client.pin ? <MapPin pin={client.pin} /> : <div className="tiny muted">No map pin — add one in Edit so Waze takes you to the exact house.</div>}
        {client.postalSameAsPhysical === false && client.postalAddress ? (
          <div className="small">
            <span className="muted">Postal: </span>
            {formatAddress(client.postalAddress)}
          </div>
        ) : null}
      </div>

      <div className="card stack-sm">
        <div className="card-title">
          <h3>Personal</h3>
        </div>
        <DateLine label="Birthday" date={client.birthday} />
        <DateLine label="Anniversary" date={client.anniversary} />
        {client.idNumber ? (
          <div className="row between small">
            <span className="muted">ID number</span>
            <span className="mono">{client.idNumber}</span>
          </div>
        ) : null}
        {client.occupation ? (
          <div className="row between small">
            <span className="muted">Background</span>
            <span>{client.occupation}</span>
          </div>
        ) : null}
        {client.referredBy ? (
          <div className="row between small">
            <span className="muted">Referred by</span>
            <span>{client.referredBy}</span>
          </div>
        ) : null}
        {client.tags.length ? (
          <div className="chips">
            {client.tags.map((t) => (
              <Badge key={t}>{t}</Badge>
            ))}
          </div>
        ) : null}
        {client.notes ? <div className="small pre mt">{client.notes}</div> : null}
      </div>

      {client.spouse?.firstName ? (
        <div className="card stack">
          <div className="card-title">
            <h3>Spouse: {fullName(client.spouse, true)}</h3>
            <span className="small">“{referTo(client.spouse)}”</span>
          </div>
          <PersonContact p={client.spouse} />
          <DateLine label="Birthday" date={client.spouse.birthday} />
          {client.spouse.idNumber ? (
            <div className="row between small">
              <span className="muted">ID number</span>
              <span className="mono">{client.spouse.idNumber}</span>
            </div>
          ) : null}
          {client.spouse.notes ? <div className="small pre">{client.spouse.notes}</div> : null}
        </div>
      ) : null}

      {openJobs.length ? (
        <Section title="Open jobs">
          <div className="list">
            {openJobs.map((j) => (
              <div key={j.id} className="item" onClick={() => nav(`/jobs/${j.id}`)}>
                <div className="grow">
                  <div className="title">{j.title}</div>
                  <div className="sub">
                    {j.number} · {j.status.replace('_', ' ')}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </Section>
      ) : null}
    </div>
  );
}

function MediaTab({ clientId, media, devices }: { clientId: string; media: MediaItem[]; devices: Device[] }) {
  const [tag, setTag] = useState<string | null>(null);
  const used = PHOTO_TAGS.filter((t) => media.some((m) => m.tags.includes(t)));
  const shown = tag ? media.filter((m) => m.tags.includes(tag)) : media;
  return (
    <div className="stack">
      <AddPhotos clientId={clientId} devices={devices} />
      {used.length ? (
        <div className="chips scroll">
          <Chip active={!tag} onClick={() => setTag(null)}>
            All
          </Chip>
          {used.map((t) => (
            <Chip key={t} active={tag === t} onClick={() => setTag(t)}>
              {t}
            </Chip>
          ))}
        </div>
      ) : null}
      <Gallery items={shown} empty="Snap the wiring behind the TV, laptop stickers, router labels… they'll be here next time." />
    </div>
  );
}

function JobsTab({ clientId, jobs }: { clientId: string; jobs: { id: string; number: string; title: string; status: string; updatedAt: string }[] }) {
  const nav = useNavigate();
  const sorted = [...jobs].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  return (
    <div className="stack">
      <Button
        onClick={async () => {
          const title = prompt('What is the job? (e.g. "New laptop setup")');
          if (!title?.trim()) return;
          const job = await createJob({ clientId, title: title.trim() });
          nav(`/jobs/${job.id}`);
        }}
      >
        + New job / project
      </Button>
      <div className="tiny muted">A job collects any number of call-outs and off-site sessions so you can invoice them together when it's done.</div>
      {sorted.length ? (
        <div className="list">
          {sorted.map((j) => (
            <div key={j.id} className="item" onClick={() => nav(`/jobs/${j.id}`)}>
              <div className="grow">
                <div className="title">{j.title}</div>
                <div className="sub">{j.number}</div>
              </div>
              <Badge tone={j.status === 'invoiced' ? 'good' : j.status === 'completed' ? 'warning' : j.status === 'cancelled' ? undefined : 'accent'}>{j.status.replace('_', ' ')}</Badge>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function AccountTab({ client, invoices, payments }: { client: Client; invoices: Invoice[]; payments: Payment[] }) {
  const nav = useNavigate();
  const [paying, setPaying] = useState(false);
  const balance = clientBalance(invoices, payments);
  const sorted = [...invoices].sort((a, b) => (b.issueDate + b.createdAt).localeCompare(a.issueDate + a.createdAt));
  const unpaid = sorted.filter((i) => i.status === 'issued' && i.total - paidFor(i.id, payments) > 0);

  const sendStatement = () => {
    const lines = unpaid.map((i) => `• ${i.number} (${formatDate(i.issueDate, true)}): ${moneyVar(i.total - paidFor(i.id, payments))}`).join('\n');
    const text = composeMessage('statement', client, { balance: moneyVar(balance), lines });
    const wa = client.phones.find((p) => p.whatsapp)?.number ?? client.phones[0]?.number;
    openExternal(whatsappUrl(wa, text));
  };

  return (
    <div className="stack">
      <div className="kpis">
        <div className="kpi">
          <div className="k-label">Balance</div>
          <div className="k-value">{money(balance)}</div>
          <div className="k-sub">{balance > 0 ? `${unpaid.length} unpaid invoice${unpaid.length === 1 ? '' : 's'}` : balance < 0 ? 'in credit' : 'up to date ✓'}</div>
        </div>
        <div className="kpi">
          <div className="k-label">Billed all time</div>
          <div className="k-value">{money(invoices.filter((i) => i.status === 'issued').reduce((s, i) => s + i.total, 0))}</div>
          <div className="k-sub">{invoices.filter((i) => i.status === 'issued').length} invoices</div>
        </div>
      </div>
      <div className="row wrap">
        <Button variant="primary" onClick={() => nav(`/invoices/new?clientId=${client.id}`)}>
          🧾 Invoice unbilled work
        </Button>
        <Button onClick={() => setPaying(true)}>💵 Record payment</Button>
        {balance > 0 ? <Button onClick={sendStatement}>💬 Send statement</Button> : null}
      </div>
      <Section title="Invoices">
        {sorted.length ? (
          <div className="list">
            {sorted.map((i) => {
              const st = invoiceState(i, paidFor(i.id, payments));
              return (
                <div key={i.id} className="item" onClick={() => nav(`/invoices/${i.id}`)}>
                  <div className="grow">
                    <div className="title">{i.number ?? 'Draft'}</div>
                    <div className="sub">{formatDate(i.issueDate)}</div>
                  </div>
                  <div className="right">
                    <div className="bold">{money(i.total)}</div>
                    <Badge tone={STATE_TONE[st]}>{INVOICE_STATE_LABEL[st]}</Badge>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="empty small">No invoices yet</div>
        )}
      </Section>
      <Section title="Payments">
        {payments.length ? (
          <div className="list">
            {[...payments]
              .sort((a, b) => b.date.localeCompare(a.date))
              .map((p) => (
                <div key={p.id} className="item">
                  <span>💵</span>
                  <div className="grow">
                    <div className="title">{money(p.amount)}</div>
                    <div className="sub">
                      {formatDate(p.date)} · {p.method.toUpperCase()}
                      {p.reference ? ` · ${p.reference}` : ''}
                      {p.invoiceId ? ` · ${invoices.find((i) => i.id === p.invoiceId)?.number ?? ''}` : ' · unallocated'}
                    </div>
                  </div>
                </div>
              ))}
          </div>
        ) : (
          <div className="empty small">No payments recorded</div>
        )}
      </Section>
      <PaymentSheet open={paying} onClose={() => setPaying(false)} clientId={client.id} invoices={invoices} payments={payments} />
    </div>
  );
}
