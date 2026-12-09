/**
 * Smart invoicing: picks up unbilled time, call-outs and parts for a client, applies the rate
 * card (per hour or part thereof, after-hours, emergency), fills in the client's details and
 * the work done from your notes, and numbers the invoice when you issue it.
 */
import {
  addDays,
  buildInvoiceLines,
  clientName,
  computeTotals,
  formatAddress,
  formatDocNumber,
  lineAmount,
  newId,
  nowISO,
  primaryEmail,
  primaryPhone,
  toISODate,
  workSummaryFromNotes,
  type Client,
  type Invoice,
  type InvoiceLine,
  type Job,
  type Material,
  type Payment,
  type SessionInput,
  type WorkSession,
} from '@stt/core';
import { db } from '../data/db';
import { clientsRepo, invoicesRepo, jobsRepo, materialsRepo, paymentsRepo, sessionsRepo } from '../data/repos';
import { getSettings, takeInvoiceSeq } from '../data/settings';
import { emit } from '../lib/events';

export interface Unbilled {
  sessions: WorkSession[];
  materials: Material[];
  jobs: Job[];
}

export async function unbilledForClient(clientId: string): Promise<Unbilled> {
  const [sessions, materials, jobs] = await Promise.all([
    db.sessions.where('clientId').equals(clientId).toArray(),
    db.materials.where('clientId').equals(clientId).toArray(),
    db.jobs.where('clientId').equals(clientId).toArray(),
  ]);
  const s = sessions.filter((x) => !x.deletedAt && x.billable && x.state === 'stopped' && !x.invoiceId);
  const m = materials.filter((x) => !x.deletedAt && !x.invoiceId);
  const jobIds = new Set([...s.map((x) => x.jobId), ...m.map((x) => x.jobId)]);
  return { sessions: s, materials: m, jobs: jobs.filter((j) => !j.deletedAt && jobIds.has(j.id)) };
}

/** All clients with unbilled work, for the dashboard. */
export async function unbilledSummary(): Promise<{ clientId: string; sessions: number; minutes: number; materials: number }[]> {
  const sessions = (await db.sessions.toArray()).filter((x) => !x.deletedAt && x.billable && x.state === 'stopped' && !x.invoiceId);
  const materials = (await db.materials.toArray()).filter((x) => !x.deletedAt && !x.invoiceId);
  const map = new Map<string, { clientId: string; sessions: number; minutes: number; materials: number }>();
  const get = (id: string) => map.get(id) ?? map.set(id, { clientId: id, sessions: 0, minutes: 0, materials: 0 }).get(id)!;
  for (const s of sessions) {
    const e = get(s.clientId);
    e.sessions++;
    e.minutes += s.segments.reduce((t, g) => t + (g.end ? (Date.parse(g.end) - Date.parse(g.start)) / 60000 : 0), 0);
  }
  for (const m of materials) get(m.clientId).materials++;
  return [...map.values()];
}

export function toSessionInput(s: WorkSession, job?: Job): SessionInput {
  return {
    id: s.id,
    kind: s.kind,
    segments: s.segments,
    emergency: s.emergency,
    appointmentId: s.appointmentId,
    chargeCallout: !job?.waiveCallout,
  };
}

function billTo(c: Client): Invoice['billTo'] {
  return {
    name: c.kind === 'business' && c.companyName ? c.companyName : clientName(c),
    attention: c.kind === 'business' ? clientName(c) : undefined,
    address: formatAddress(c.postalSameAsPhysical === false ? c.postalAddress : c.physicalAddress, true),
    email: c.billingEmail || primaryEmail(c),
    phone: primaryPhone(c),
    vatNumber: c.vatNumber,
  };
}

/** Builds a draft invoice and reserves the selected work so it can't be billed twice. */
export async function createDraftInvoice(input: { clientId: string; sessionIds: string[]; materialIds: string[]; /** extra jobs to include, e.g. fixed-price jobs with no timed work */ jobIds?: string[] }): Promise<Invoice> {
  const settings = await getSettings();
  const client = await clientsRepo.get(input.clientId);
  if (!client) throw new Error('Client not found');
  const sessions = (await db.sessions.bulkGet(input.sessionIds)).filter((x): x is WorkSession => !!x);
  const materials = (await db.materials.bulkGet(input.materialIds)).filter((x): x is Material => !!x);
  const jobIds = [...new Set([...(input.jobIds ?? []), ...sessions.map((s) => s.jobId), ...materials.map((m) => m.jobId)])];
  const jobs = (await db.jobs.bulkGet(jobIds)).filter((x): x is Job => !!x);
  const jobById = new Map(jobs.map((j) => [j.id, j]));

  const fixedPriceJobs = jobs
    .filter((j) => j.fixedPrice != null)
    .map((j) => ({ jobId: j.id, title: `${j.title} (${j.number})`, price: j.fixedPrice!, sessionIds: sessions.filter((s) => s.jobId === j.id).map((s) => s.id) }));

  const { lines } = buildInvoiceLines({
    card: settings.rateCard,
    overrides: client.rates,
    sessions: sessions.map((s) => toSessionInput(s, jobById.get(s.jobId))),
    materials,
    fixedPriceJobs,
  });

  const notes = (await db.notes.where('jobId').anyOf(jobIds.length ? jobIds : ['-']).toArray()).filter((n) => !n.deletedAt);
  const sessionIdSet = new Set(input.sessionIds);
  // notes taken during the selected sessions, plus job notes not tied to any session
  const relevant = notes.filter((n) => !n.sessionId || sessionIdSet.has(n.sessionId));
  const totals = computeTotals(lines, settings.rateCard.vat);
  const today = new Date();
  const terms = client.paymentTermsDays ?? settings.invoice.termsDays;
  const appointments = (await db.appointments.where('jobId').anyOf(jobIds.length ? jobIds : ['-']).toArray()).filter((a) => !a.deletedAt);
  const serviceAddress = appointments.find((a) => a.location?.address)?.location?.address || formatAddress(client.physicalAddress);

  const id = newId();
  const invoice = await invoicesRepo.save({
    id,
    number: null,
    seq: null,
    clientSeq: null,
    clientId: client.id,
    jobIds,
    sessionIds: input.sessionIds,
    materialIds: input.materialIds,
    status: 'draft',
    issueDate: toISODate(today),
    dueDate: toISODate(addDays(today, terms)),
    billTo: billTo(client),
    serviceAddress,
    lines,
    workSummary: workSummaryFromNotes(relevant),
    notes: jobs.length === 1 ? `${jobs[0]!.number}: ${jobs[0]!.title}` : jobs.map((j) => `${j.number}: ${j.title}`).join('\n'),
    ...totals,
  } as Invoice);

  for (const s of sessions) await sessionsRepo.patch(s.id, { invoiceId: id });
  for (const m of materials) await materialsRepo.patch(m.id, { invoiceId: id });
  for (const j of jobs) await jobsRepo.patch(j.id, { invoiceIds: [...new Set([...(j.invoiceIds ?? []), id])] });
  return invoice;
}

/** Recomputes totals after lines were edited. */
export async function saveInvoiceLines(invoiceId: string, lines: InvoiceLine[], extra: Partial<Invoice> = {}): Promise<Invoice> {
  const settings = await getSettings();
  const fixed = lines.map((l) => ({ ...l, amount: lineAmount(l) }));
  const totals = computeTotals(fixed, settings.rateCard.vat);
  return invoicesRepo.patch(invoiceId, { ...extra, lines: fixed, ...totals });
}

/** Issues the invoice: assigns its number (global + per-client sequence). */
export async function issueInvoice(invoiceId: string): Promise<Invoice> {
  const inv = await invoicesRepo.get(invoiceId);
  if (!inv) throw new Error('Invoice not found');
  if (inv.status === 'issued') return inv;
  const settings = await getSettings();
  const client = await clientsRepo.get(inv.clientId);
  const previous = (await db.invoices.where('clientId').equals(inv.clientId).toArray()).filter((i) => i.number && i.id !== inv.id);
  const clientSeq = previous.reduce((m, i) => Math.max(m, i.clientSeq ?? 0), 0) + 1;
  const seq = await takeInvoiceSeq();
  const today = new Date();
  const number = formatDocNumber(settings.invoice.numberFormat, { seq, clientSeq, clientCode: client?.code ?? 'CLIENT', date: today });
  const terms = client?.paymentTermsDays ?? settings.invoice.termsDays;
  const issued = await invoicesRepo.patch(invoiceId, {
    status: 'issued',
    number,
    seq,
    clientSeq,
    issueDate: toISODate(today),
    dueDate: toISODate(addDays(today, terms)),
  });
  for (const jobId of inv.jobIds) {
    const job = await jobsRepo.get(jobId);
    if (job && job.status === 'completed') await jobsRepo.patch(jobId, { status: 'invoiced' });
  }
  emit('invoice.issued', { invoiceId, clientId: inv.clientId });
  return issued;
}

async function releaseWork(inv: Invoice) {
  for (const id of inv.sessionIds) {
    const s = await sessionsRepo.get(id);
    if (s?.invoiceId === inv.id) await sessionsRepo.patch(id, { invoiceId: null });
  }
  for (const id of inv.materialIds) {
    const m = await materialsRepo.get(id);
    if (m?.invoiceId === inv.id) await materialsRepo.patch(id, { invoiceId: null });
  }
}

/** Voiding keeps the number (for your records) and frees the work so it can be re-billed. */
export async function voidInvoice(invoiceId: string, reason: string): Promise<void> {
  const inv = await invoicesRepo.get(invoiceId);
  if (!inv) return;
  await releaseWork(inv);
  await invoicesRepo.patch(invoiceId, { status: 'void', voidReason: reason });
}

export async function deleteDraft(invoiceId: string): Promise<void> {
  const inv = await invoicesRepo.get(invoiceId);
  if (!inv || inv.status !== 'draft') return;
  await releaseWork(inv);
  await invoicesRepo.remove(invoiceId);
}

export async function markSent(invoiceId: string, via: string): Promise<void> {
  await invoicesRepo.patch(invoiceId, { sentAt: nowISO(), sentVia: via });
}

export async function recordPayment(input: Omit<Payment, 'id' | 'createdAt' | 'updatedAt'>): Promise<Payment> {
  const p = await paymentsRepo.save(input as Payment);
  emit('payment.recorded', { paymentId: p.id, clientId: p.clientId, invoiceId: p.invoiceId });
  return p;
}
