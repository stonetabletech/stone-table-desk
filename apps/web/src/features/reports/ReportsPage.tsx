import { useMemo, useState } from 'react';
import {
  activeMinutes,
  addMonths,
  clientName,
  formatDuration,
  formatMoney,
  MONTH_NAMES,
  sessionBounds,
  startOfMonth,
  startOfYear,
  toISODate,
  type Invoice,
  type Payment,
  type WorkSession,
} from '@stt/core';
import { Page } from '../../app/Page';
import { useAll, useClients } from '../../data/hooks';
import { useSettings } from '../../data/settings';
import { Button, Chip, KPI, money, Section } from '../../components/ui';

interface MonthRow {
  key: string; // YYYY-MM
  label: string;
  invoiced: number;
  collected: number;
}

export function ReportsPage() {
  const invoices = useAll<Invoice>('invoices') ?? [];
  const payments = useAll<Payment>('payments') ?? [];
  const sessions = useAll<WorkSession>('sessions') ?? [];
  const clients = useClients() ?? [];
  const settings = useSettings();
  const [year, setYear] = useState(new Date().getFullYear());

  const issued = invoices.filter((i) => i.status === 'issued');
  const yStart = toISODate(startOfYear(new Date(year, 0, 1)));
  const yEnd = `${year}-12-31`;
  const inYear = (d: string) => d >= yStart && d <= yEnd;

  const months: MonthRow[] = useMemo(() => {
    const now = new Date();
    const out: MonthRow[] = [];
    for (let i = 11; i >= 0; i--) {
      const m = startOfMonth(addMonths(now, -i));
      const key = toISODate(m).slice(0, 7);
      out.push({ key, label: `${MONTH_NAMES[m.getMonth()]!.slice(0, 3)}${m.getMonth() === 0 || i === 11 ? ` ’${String(m.getFullYear()).slice(2)}` : ''}`, invoiced: 0, collected: 0 });
    }
    const idx = new Map(out.map((r, i) => [r.key, i]));
    for (const inv of issued) {
      const i = idx.get(inv.issueDate.slice(0, 7));
      if (i !== undefined) out[i]!.invoiced += inv.total;
    }
    for (const p of payments) {
      const i = idx.get(p.date.slice(0, 7));
      if (i !== undefined) out[i]!.collected += p.amount;
    }
    return out;
  }, [issued, payments]);

  const yInvoiced = issued.filter((i) => inYear(i.issueDate)).reduce((s, i) => s + i.total, 0);
  const yCollected = payments.filter((p) => inYear(p.date)).reduce((s, p) => s + p.amount, 0);
  const ySessions = sessions.filter((s) => inYear(toISODate(sessionBounds(s.segments).start)));
  const onsite = ySessions.filter((s) => s.kind === 'onsite').reduce((t, s) => t + activeMinutes(s.segments), 0);
  const offsite = ySessions.filter((s) => s.kind === 'offsite').reduce((t, s) => t + activeMinutes(s.segments), 0);
  const hours = (onsite + offsite) / 60;
  const visits = ySessions.filter((s) => s.kind === 'onsite').length;

  const topClients = useMemo(() => {
    const m = new Map<string, number>();
    for (const i of issued) if (inYear(i.issueDate)) m.set(i.clientId, (m.get(i.clientId) ?? 0) + i.total);
    const byId = new Map(clients.map((c) => [c.id, c]));
    return [...m.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([id, total]) => ({ name: clientName(byId.get(id)), total }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [issued, clients, year]);
  const topMax = Math.max(1, ...topClients.map((t) => t.total));

  return (
    <Page title="Reports" back>
      <div className="stack">
        <div className="chips">
          {[year - 1, year, year + 1]
            .filter((y) => y <= new Date().getFullYear())
            .map((y) => (
              <Chip key={y} active={y === year} onClick={() => setYear(y)}>
                {y}
              </Chip>
            ))}
        </div>
        <div className="kpis">
          <KPI label={`Collected ${year}`} value={money(yCollected)} />
          <KPI label={`Invoiced ${year}`} value={money(yInvoiced)} />
          <KPI label="Hours worked" value={hours.toFixed(1)} sub={`${formatDuration(Math.round(onsite))} on-site · ${formatDuration(Math.round(offsite))} off-site`} />
          <KPI label="Earned per hour worked" value={hours ? money(Math.round(yInvoiced / hours)) : '—'} sub={`${visits} visits`} />
        </div>

        <Section title="Last 12 months">
          <MonthChart rows={months} symbol={settings.rateCard.currencySymbol} />
        </Section>

        {topClients.length ? (
          <Section title={`Top clients ${year}`}>
            <div className="card stack-sm">
              {topClients.map((t) => (
                <div key={t.name} className="row small">
                  <span style={{ width: 130 }} className="ellipsis">
                    {t.name}
                  </span>
                  <div className="meter grow" role="img" aria-label={`${t.name}: ${money(t.total)}`}>
                    <i style={{ width: `${(t.total / topMax) * 100}%` }} />
                  </div>
                  <span style={{ width: 96 }} className="right">
                    {money(t.total)}
                  </span>
                </div>
              ))}
            </div>
          </Section>
        ) : null}

        <Section title="Export (for your accountant / spreadsheet)">
          <div className="row wrap">
            <Button onClick={() => downloadCsv(`invoices-${year}.csv`, invoicesCsv(issued.filter((i) => inYear(i.issueDate)), payments))}>⬇ Invoices CSV</Button>
            <Button onClick={() => downloadCsv(`payments-${year}.csv`, paymentsCsv(payments.filter((p) => inYear(p.date)), invoices))}>⬇ Payments CSV</Button>
            <Button onClick={() => downloadCsv(`time-${year}.csv`, sessionsCsv(ySessions, clients))}>⬇ Time CSV</Button>
          </div>
        </Section>
      </div>
    </Page>
  );
}

/* ───────── grouped column chart: invoiced vs collected per month ───────── */

const H = 200;
const PAD_L = 44;
const PAD_B = 22;
const BAR = 14; // ≤ 24px
const GAP = 2; // surface gap between the two bars in a group

function niceMax(v: number): number {
  if (v <= 0) return 100_00;
  const exp = Math.pow(10, Math.floor(Math.log10(v)));
  const f = v / exp;
  const nice = f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10;
  return nice * exp;
}

/** Bar with only the data end (top) rounded, anchored square to the baseline. */
function barPath(x: number, y: number, w: number, h: number, r = 4): string {
  if (h <= 0) return '';
  const rr = Math.min(r, h, w / 2);
  return `M${x},${y + h}V${y + rr}Q${x},${y} ${x + rr},${y}H${x + w - rr}Q${x + w},${y} ${x + w},${y + rr}V${y + h}Z`;
}

function short(c: number, sym: string) {
  const r = c / 100;
  if (r >= 1_000_000) return `${sym}${(r / 1_000_000).toFixed(1)}m`;
  if (r >= 1000) return `${sym}${Math.round(r / 1000)}k`;
  return `${sym}${Math.round(r)}`;
}

function MonthChart({ rows, symbol }: { rows: MonthRow[]; symbol: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const W = 640;
  const plotW = W - PAD_L - 8;
  const groupW = plotW / rows.length;
  const max = niceMax(Math.max(...rows.map((r) => Math.max(r.invoiced, r.collected))));
  const yOf = (v: number) => (H - PAD_B) * (1 - v / max);
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => f * max);

  if (table)
    return (
      <div className="card stack-sm">
        <table className="table">
          <thead>
            <tr>
              <th>Month</th>
              <th className="num">Invoiced</th>
              <th className="num">Collected</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key}>
                <td>{r.label}</td>
                <td className="num">{money(r.invoiced)}</td>
                <td className="num">{money(r.collected)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <Button size="sm" variant="ghost" onClick={() => setTable(false)}>
          Show chart
        </Button>
      </div>
    );

  const hr = hover !== null ? rows[hover] : null;
  return (
    <div className="card stack-sm">
      <div className="row between">
        <div className="legend" aria-hidden>
          <span>
            <i style={{ background: 'var(--series-1)' }} />
            Invoiced
          </span>
          <span>
            <i style={{ background: 'var(--series-2)' }} />
            Collected
          </span>
        </div>
        <Button size="sm" variant="ghost" onClick={() => setTable(true)}>
          Table
        </Button>
      </div>
      <div className="chart" onMouseLeave={() => setHover(null)}>
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Invoiced and collected per month for the last 12 months">
          {ticks.map((t) => (
            <g key={t}>
              <line className="gridline" x1={PAD_L} x2={W} y1={yOf(t)} y2={yOf(t)} />
              <text className="axis" x={PAD_L - 6} y={yOf(t) + 4} textAnchor="end">
                {short(t, symbol)}
              </text>
            </g>
          ))}
          {rows.map((r, i) => {
            const cx = PAD_L + groupW * i + groupW / 2;
            const x1 = cx - BAR - GAP / 2;
            const x2 = cx + GAP / 2;
            return (
              <g key={r.key}>
                <rect
                  className={hover === i ? 'hit hover' : 'hit'}
                  x={PAD_L + groupW * i}
                  y={0}
                  width={groupW}
                  height={H - PAD_B}
                  onMouseEnter={() => setHover(i)}
                  onClick={() => setHover(hover === i ? null : i)}
                />
                <path className="bar-1" d={barPath(x1, yOf(r.invoiced), BAR, H - PAD_B - yOf(r.invoiced))} pointerEvents="none" />
                <path className="bar-2" d={barPath(x2, yOf(r.collected), BAR, H - PAD_B - yOf(r.collected))} pointerEvents="none" />
                <text className="axis" x={cx} y={H - 6} textAnchor="middle">
                  {r.label}
                </text>
              </g>
            );
          })}
        </svg>
        {hr && hover !== null ? (
          <div className="tooltip" style={{ left: `${Math.min(70, ((PAD_L + groupW * hover) / W) * 100)}%`, top: 8 }}>
            <div className="bold">{hr.label}</div>
            <div className="row between">
              <span>
                <i style={{ display: 'inline-block', width: 8, height: 8, borderRadius: 2, background: 'var(--series-1)', marginRight: 6 }} />
                Invoiced
              </span>
              <span>{formatMoney(hr.invoiced, symbol)}</span>
            </div>
            <div className="row between">
              <span>
                <i style={{ display: 'inline-block', width: 8, height: 8, borderRadius: 2, background: 'var(--series-2)', marginRight: 6 }} />
                Collected
              </span>
              <span>{formatMoney(hr.collected, symbol)}</span>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}

/* ───────── CSV export ───────── */

function csv(rows: (string | number | null | undefined)[][]): string {
  return rows.map((r) => r.map((v) => (v == null ? '' : /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v))).join(',')).join('\r\n');
}
const rands = (c: number) => (c / 100).toFixed(2);

function invoicesCsv(invoices: Invoice[], payments: Payment[]): string {
  return csv([
    ['Number', 'Date', 'Due', 'Client', 'Subtotal', 'VAT', 'Total', 'Paid', 'Outstanding'],
    ...invoices.map((i) => {
      const paid = payments.filter((p) => p.invoiceId === i.id && !p.deletedAt).reduce((s, p) => s + p.amount, 0);
      return [i.number, i.issueDate, i.dueDate, i.billTo.name, rands(i.subtotal), rands(i.vat), rands(i.total), rands(paid), rands(i.total - paid)];
    }),
  ]);
}

function paymentsCsv(payments: Payment[], invoices: Invoice[]): string {
  const num = new Map(invoices.map((i) => [i.id, i.number]));
  return csv([['Date', 'Amount', 'Method', 'Reference', 'Invoice'], ...payments.map((p) => [p.date, rands(p.amount), p.method, p.reference, p.invoiceId ? num.get(p.invoiceId) : ''])]);
}

function sessionsCsv(sessions: WorkSession[], clients: { id: string; firstName: string; lastName?: string; kind: 'person' | 'business'; companyName?: string; title?: string }[]): string {
  const byId = new Map(clients.map((c) => [c.id, c]));
  return csv([
    ['Start', 'End', 'Client', 'Kind', 'Minutes', 'Emergency', 'Invoiced'],
    ...sessions.map((s) => {
      const b = sessionBounds(s.segments);
      return [b.start.toISOString(), b.end.toISOString(), clientName(byId.get(s.clientId)), s.kind, Math.round(activeMinutes(s.segments)), s.emergency ? 'yes' : '', s.invoiceId ? 'yes' : ''];
    }),
  ]);
}

function downloadCsv(name: string, body: string) {
  const blob = new Blob(['﻿', body], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}
