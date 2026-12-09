/** Who owes what: invoice state, balances and aging. */
import type { Cents, Invoice, Payment } from './types';
import { daysBetween, parseISODate, startOfDay } from './dates';

export type InvoiceState = 'draft' | 'void' | 'paid' | 'partial' | 'overdue' | 'due';

export const INVOICE_STATE_LABEL: Record<InvoiceState, string> = {
  draft: 'Draft',
  void: 'Void',
  paid: 'Paid',
  partial: 'Part-paid',
  overdue: 'Overdue',
  due: 'Unpaid',
};

export function paidFor(invoiceId: string, payments: Pick<Payment, 'invoiceId' | 'amount' | 'deletedAt'>[]): Cents {
  return payments.filter((p) => p.invoiceId === invoiceId && !p.deletedAt).reduce((s, p) => s + p.amount, 0);
}

export function invoiceState(inv: Pick<Invoice, 'status' | 'total' | 'dueDate'>, paid: Cents, today: Date = new Date()): InvoiceState {
  if (inv.status === 'draft') return 'draft';
  if (inv.status === 'void') return 'void';
  if (paid >= inv.total) return 'paid';
  if (startOfDay(today) > parseISODate(inv.dueDate)) return 'overdue';
  return paid > 0 ? 'partial' : 'due';
}

export function daysOverdue(inv: Pick<Invoice, 'dueDate'>, today: Date = new Date()): number {
  return Math.max(0, daysBetween(parseISODate(inv.dueDate), today));
}

export interface AgingBuckets {
  current: Cents;
  d1_30: Cents;
  d31_60: Cents;
  d61_90: Cents;
  d90plus: Cents;
  total: Cents;
}

export function agingBuckets(
  invoices: Pick<Invoice, 'id' | 'status' | 'total' | 'dueDate'>[],
  payments: Pick<Payment, 'invoiceId' | 'amount' | 'deletedAt'>[],
  today: Date = new Date(),
): AgingBuckets {
  const b: AgingBuckets = { current: 0, d1_30: 0, d31_60: 0, d61_90: 0, d90plus: 0, total: 0 };
  for (const inv of invoices) {
    if (inv.status !== 'issued') continue;
    const outstanding = inv.total - paidFor(inv.id, payments);
    if (outstanding <= 0) continue;
    const d = daysOverdue(inv, today);
    if (d <= 0) b.current += outstanding;
    else if (d <= 30) b.d1_30 += outstanding;
    else if (d <= 60) b.d31_60 += outstanding;
    else if (d <= 90) b.d61_90 += outstanding;
    else b.d90plus += outstanding;
    b.total += outstanding;
  }
  return b;
}

/** Outstanding = issued invoices − all payments (unallocated payments count as credit). */
export function clientBalance(
  invoices: Pick<Invoice, 'status' | 'total' | 'deletedAt'>[],
  payments: Pick<Payment, 'amount' | 'deletedAt'>[],
): Cents {
  const billed = invoices.filter((i) => i.status === 'issued' && !i.deletedAt).reduce((s, i) => s + i.total, 0);
  const paid = payments.filter((p) => !p.deletedAt).reduce((s, p) => s + p.amount, 0);
  return billed - paid;
}
