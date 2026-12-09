/**
 * Invoice builder: sessions + materials + notes → invoice lines, totals and a "work done" summary.
 */
import type { Cents, InvoiceLine, Material, Note, RateOverrides } from './types';
import { chargeSessions, type RateCard, type SessionCharge, type SessionInput } from './billing';
import { newId } from './ids';
import { formatDate, toDate } from './dates';

export interface BuildInvoiceInput {
  card: RateCard;
  overrides?: RateOverrides | null;
  sessions: SessionInput[];
  materials: Pick<Material, 'id' | 'description' | 'qty' | 'unitPrice'>[];
  /** Fixed-price jobs replace their labour/call-out lines with one line. */
  fixedPriceJobs?: { jobId: string; title: string; price: Cents; sessionIds: string[] }[];
  now?: Date;
}

export interface BuiltInvoice {
  lines: InvoiceLine[];
  charges: SessionCharge[];
}

export function buildInvoiceLines(input: BuildInvoiceInput): BuiltInvoice {
  const fixedSessionIds = new Set((input.fixedPriceJobs ?? []).flatMap((j) => j.sessionIds));
  const timeSessions = input.sessions.filter((s) => !fixedSessionIds.has(s.id));
  const { charges, lines: chargeLines } = chargeSessions(timeSessions, input.card, input.overrides, input.now);

  const lines: InvoiceLine[] = [];
  for (const j of input.fixedPriceJobs ?? []) {
    lines.push({
      id: newId(),
      kind: 'fee',
      description: j.title,
      detail: 'Fixed price as quoted',
      quantity: 1,
      unit: 'ea',
      unitPrice: j.price,
      amount: j.price,
      ref: { type: 'session', ids: j.sessionIds },
    });
  }
  for (const c of chargeLines) {
    lines.push({
      id: newId(),
      kind: c.kind,
      description: c.description,
      detail: c.detail,
      quantity: c.quantity,
      unit: c.unit,
      unitPrice: c.unitPrice,
      amount: c.amount,
      ref: { type: 'session', ids: c.sessionIds },
    });
  }
  for (const m of input.materials) {
    lines.push({
      id: newId(),
      kind: 'material',
      description: m.description,
      quantity: m.qty,
      unit: 'ea',
      unitPrice: m.unitPrice,
      amount: Math.round(m.qty * m.unitPrice),
      ref: { type: 'material', ids: [m.id] },
    });
  }
  return { lines, charges };
}

export function lineAmount(l: Pick<InvoiceLine, 'quantity' | 'unitPrice' | 'kind'>): Cents {
  const amt = Math.round(l.quantity * l.unitPrice);
  return l.kind === 'discount' ? -Math.abs(amt) : amt;
}

export function computeTotals(lines: InvoiceLine[], vat: { registered: boolean; rate: number }): { subtotal: Cents; vat: Cents; total: Cents; vatRate: number } {
  const subtotal = lines.reduce((s, l) => s + l.amount, 0);
  const vatRate = vat.registered ? vat.rate : 0;
  const vatAmt = Math.round(subtotal * vatRate);
  return { subtotal, vat: vatAmt, total: subtotal + vatAmt, vatRate };
}

/**
 * Work-done summary for the invoice from the notes taken during the work, grouped by date:
 *   "Tue 3 Dec 2024: Upgraded RAM to 16GB; Installed Windows updates"
 */
export function workSummaryFromNotes(notes: Pick<Note, 'at' | 'text' | 'kind' | 'billable'>[]): string[] {
  const byDay = new Map<string, string[]>();
  const sorted = [...notes].filter((n) => n.billable && n.text.trim()).sort((a, b) => a.at.localeCompare(b.at));
  for (const n of sorted) {
    const day = formatDate(toDate(n.at));
    const list = byDay.get(day) ?? [];
    const text = n.text.trim().replace(/\s+/g, ' ');
    if (!list.includes(text)) list.push(text);
    byDay.set(day, list);
  }
  if (byDay.size <= 1) return [...byDay.values()].flat();
  return [...byDay.entries()].map(([day, items]) => `${day}: ${items.join('; ')}`);
}
