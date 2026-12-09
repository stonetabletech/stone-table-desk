import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  agingBuckets,
  clientName,
  formatDate,
  formatDuration,
  INVOICE_STATE_LABEL,
  invoiceState,
  paidFor,
  startOfMonth,
  toISODate,
  type Invoice,
  type InvoiceState,
  type Payment,
} from '@stt/core';
import { Page } from '../../app/Page';
import { useAll, useClients } from '../../data/hooks';
import { unbilledSummary } from '../../services/invoicing';
import { Badge, Button, Chip, Empty, KPI, money, Section } from '../../components/ui';
import { STATE_TONE } from '../clients/ClientPage';

type Filter = 'unpaid' | 'overdue' | 'draft' | 'paid' | 'all';

export function InvoicesPage() {
  const invoices = useAll<Invoice>('invoices');
  const payments = useAll<Payment>('payments');
  const clients = useClients();
  const unbilled = useLiveQuery(() => unbilledSummary(), []);
  const nav = useNavigate();
  const [filter, setFilter] = useState<Filter>('unpaid');
  const byId = useMemo(() => new Map((clients ?? []).map((c) => [c.id, c])), [clients]);

  const rows = useMemo(() => {
    const ps = payments ?? [];
    return (invoices ?? []).map((inv) => {
      const paid = paidFor(inv.id, ps);
      return { inv, paid, state: invoiceState(inv, paid) as InvoiceState };
    });
  }, [invoices, payments]);

  const aging = agingBuckets(invoices ?? [], payments ?? []);
  const monthStart = toISODate(startOfMonth(new Date()));
  const collected = (payments ?? []).filter((p) => p.date >= monthStart).reduce((s, p) => s + p.amount, 0);
  const invoicedMonth = rows.filter((r) => r.inv.status === 'issued' && r.inv.issueDate >= monthStart).reduce((s, r) => s + r.inv.total, 0);
  const overdue = aging.total - aging.current;

  const list = rows
    .filter(({ state }) =>
      filter === 'all' ? true : filter === 'unpaid' ? state === 'due' || state === 'partial' || state === 'overdue' : filter === 'overdue' ? state === 'overdue' : state === filter,
    )
    .sort((a, b) => (b.inv.issueDate + b.inv.createdAt).localeCompare(a.inv.issueDate + a.inv.createdAt));

  const buckets: [string, number][] = [
    ['Not yet due', aging.current],
    ['1–30 days late', aging.d1_30],
    ['31–60 days', aging.d31_60],
    ['61–90 days', aging.d61_90],
    ['90+ days', aging.d90plus],
  ];
  const maxBucket = Math.max(1, ...buckets.map(([, v]) => v));

  return (
    <Page
      title="Money"
      actions={
        <Button size="sm" variant="primary" onClick={() => nav('/invoices/new')}>
          + Invoice
        </Button>
      }
    >
      <div className="stack">
        <div className="kpis">
          <KPI label="Owed to you" value={money(aging.total)} sub={`${rows.filter((r) => ['due', 'partial', 'overdue'].includes(r.state)).length} unpaid invoices`} onClick={() => setFilter('unpaid')} />
          <KPI label="Overdue" value={money(overdue)} sub={overdue ? '⚠ needs a reminder' : 'nothing overdue ✓'} onClick={() => setFilter('overdue')} />
          <KPI label="Invoiced this month" value={money(invoicedMonth)} />
          <KPI label="Collected this month" value={money(collected)} />
        </div>

        {aging.total > 0 ? (
          <div className="card stack-sm">
            <div className="small bold">Who owes how long</div>
            {buckets.map(([label, v], i) => (
              <div key={label} className="row small">
                <span style={{ width: 110 }} className="muted">
                  {label}
                </span>
                <div className="meter grow" role="img" aria-label={`${label}: ${money(v)}`}>
                  <i style={{ width: `${(v / maxBucket) * 100}%`, background: i === 0 ? 'var(--series-1)' : i === 1 ? 'var(--warning)' : 'var(--critical)' }} />
                </div>
                <span style={{ width: 96 }} className="right">
                  {money(v)}
                </span>
              </div>
            ))}
          </div>
        ) : null}

        {unbilled?.length ? (
          <Section title="Unbilled work — ready to invoice">
            <div className="list">
              {unbilled.map((u) => (
                <div key={u.clientId} className="item" onClick={() => nav(`/invoices/new?clientId=${u.clientId}`)}>
                  <span>🧾</span>
                  <div className="grow">
                    <div className="title">{clientName(byId.get(u.clientId))}</div>
                    <div className="sub">
                      {u.sessions} session{u.sessions === 1 ? '' : 's'} · {formatDuration(Math.round(u.minutes))}
                      {u.materials ? ` · ${u.materials} part${u.materials === 1 ? '' : 's'}` : ''}
                    </div>
                  </div>
                  <span className="tiny muted">invoice ›</span>
                </div>
              ))}
            </div>
          </Section>
        ) : null}

        <div className="chips">
          {(
            [
              ['unpaid', 'Unpaid'],
              ['overdue', 'Overdue'],
              ['draft', 'Drafts'],
              ['paid', 'Paid'],
              ['all', 'All'],
            ] as [Filter, string][]
          ).map(([id, l]) => (
            <Chip key={id} active={filter === id} onClick={() => setFilter(id)}>
              {l}
            </Chip>
          ))}
        </div>
        {list.length ? (
          <div className="list">
            {list.map(({ inv, paid, state }) => (
              <div key={inv.id} className="item" onClick={() => nav(`/invoices/${inv.id}`)}>
                <div className="grow">
                  <div className="title ellipsis">{clientName(byId.get(inv.clientId)) || inv.billTo.name}</div>
                  <div className="sub">
                    {inv.number ?? 'Draft'} · {formatDate(inv.issueDate)}
                  </div>
                </div>
                <div className="right">
                  <div className="bold">{money(state === 'partial' ? inv.total - paid : inv.total)}</div>
                  <Badge tone={STATE_TONE[state]}>{INVOICE_STATE_LABEL[state]}</Badge>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <Empty icon="🧾" title={filter === 'unpaid' ? 'Everyone is paid up 🎉' : 'No invoices here'} />
        )}
        <div className="row wrap">
          <Button size="sm" variant="ghost" onClick={() => nav('/reports')}>
            📊 Reports
          </Button>
          <Button size="sm" variant="ghost" onClick={() => nav('/jobs')}>
            🧰 Jobs
          </Button>
        </div>
      </div>
    </Page>
  );
}
