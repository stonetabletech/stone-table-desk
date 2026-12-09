import {
  activeMinutes,
  clientName,
  clientPlaces,
  effectiveGender,
  formatDuration,
  formatMoney,
  invoiceState,
  isAfterHours,
  paidFor,
  parseQuery,
  referTo,
  runSearch,
  sessionBounds,
  type Client,
  type SearchDoc,
  type SearchResult,
} from '@stt/core';
import { db } from '../data/db';
import { getSettings } from '../data/settings';
import { aiAvailable, aiInterpretQuery } from '../integrations/ai';
import { decryptAll, isUnlocked } from './vault';

const alive = <T extends { deletedAt?: string | null }>(rows: T[]) => rows.filter((r) => !r.deletedAt);

function genderOf(c?: Client): 'female' | 'male' | '' {
  if (!c) return '';
  const g = effectiveGender(c);
  return g === 'female' || g === 'male' ? g : '';
}

export async function searchContext(): Promise<{ places: string[]; people: string[] }> {
  const clients = alive(await db.clients.toArray());
  const places = new Set<string>();
  const people = new Set<string>();
  for (const c of clients) {
    clientPlaces(c).forEach((p) => p.length > 2 && places.add(p));
    const name = clientName(c);
    if (name) people.add(name);
    if (c.lastName && c.lastName.length > 3) people.add(c.lastName);
    if (c.title && c.lastName) people.add(`${c.title} ${c.lastName}`);
    if (c.referAs && c.referAs.length > 4 && !/^(sir|ma'?am|madam)$/i.test(c.referAs)) people.add(c.referAs);
    if (c.companyName) people.add(c.companyName);
  }
  return { places: [...places], people: [...people] };
}

export async function buildSearchDocs(): Promise<SearchDoc[]> {
  const [clients, jobs, appts, sessions, notes, invoices, payments, media, devices, materials, settings] = await Promise.all([
    db.clients.toArray().then(alive),
    db.jobs.toArray().then(alive),
    db.appointments.toArray().then(alive),
    db.sessions.toArray().then(alive),
    db.notes.toArray().then(alive),
    db.invoices.toArray().then(alive),
    db.payments.toArray().then(alive),
    db.media.toArray().then(alive),
    db.devices.toArray().then(alive),
    db.materials.toArray().then(alive),
    getSettings(),
  ]);
  const clientById = new Map(clients.map((c) => [c.id, c]));
  const jobById = new Map(jobs.map((j) => [j.id, j]));
  const docs: SearchDoc[] = [];

  const who = (c?: Client) => ({
    clientId: c?.id,
    clientName: c ? clientName(c) : undefined,
    personNames: c ? [referTo(c), c.title && c.lastName ? `${c.title} ${c.lastName}` : '', c.spouse ? clientName({ ...c.spouse, kind: 'person' }) : ''].filter(Boolean) : [],
    gender: genderOf(c),
    places: c ? clientPlaces(c) : [],
  });

  for (const c of clients) {
    docs.push({
      id: `client:${c.id}`,
      type: 'client',
      title: clientName(c),
      subtitle: `Refer to as: ${referTo(c)}`,
      text: [c.notes, c.directions, c.accessNotes, c.tags.join(' '), c.phones.map((p) => p.number).join(' '), c.emails.map((e) => e.address).join(' '), c.spouse?.firstName].filter(Boolean).join(' '),
      ...who(c),
      route: `/clients/${c.id}`,
    });
  }

  // one "visit" document per appointment and per session not tied to an appointment
  const sessionsByAppt = new Map<string, typeof sessions>();
  for (const s of sessions) if (s.appointmentId) sessionsByAppt.set(s.appointmentId, [...(sessionsByAppt.get(s.appointmentId) ?? []), s]);
  const jobsWithVisits = new Set<string>();

  const visitText = (jobId: string, filter: (n: (typeof notes)[number]) => boolean) => {
    const job = jobById.get(jobId);
    const jobNotes = notes.filter((n) => n.jobId === jobId && filter(n)).map((n) => n.text);
    const parts = materials.filter((m) => m.jobId === jobId).map((m) => m.description);
    return [job?.title, job?.description, ...jobNotes, ...parts].filter(Boolean).join('. ');
  };

  for (const a of appts) {
    if (a.status === 'cancelled') continue;
    const c = clientById.get(a.clientId);
    const job = jobById.get(a.jobId);
    const ss = sessionsByAppt.get(a.id) ?? [];
    const actualStart = ss.length ? sessionBounds(ss.flatMap((s) => s.segments)).start : new Date(a.start);
    const minutes = ss.reduce((t, s) => t + activeMinutes(s.segments), 0);
    const invoiceId = ss.find((s) => s.invoiceId)?.invoiceId ?? job?.invoiceIds?.[0];
    jobsWithVisits.add(a.jobId);
    docs.push({
      id: `visit:${a.id}`,
      type: 'visit',
      title: `${a.kind === 'remote' ? 'Remote session' : 'Call-out'}: ${a.title}`,
      subtitle: minutes ? `${formatDuration(minutes)} on site` : a.status,
      text: [a.notes, visitText(a.jobId, (n) => !n.appointmentId || n.appointmentId === a.id)].filter(Boolean).join('. '),
      date: actualStart,
      ...who(c),
      afterHours: isAfterHours(actualStart, settings.rateCard) || a.emergency,
      route: `/appointments/${a.id}`,
      related: { invoiceId: invoiceId ?? undefined, jobId: a.jobId, appointmentId: a.id },
    });
  }
  for (const s of sessions) {
    if (s.appointmentId) continue;
    const c = clientById.get(s.clientId);
    const job = jobById.get(s.jobId);
    const { start } = sessionBounds(s.segments);
    jobsWithVisits.add(s.jobId);
    docs.push({
      id: `session:${s.id}`,
      type: 'visit',
      title: `${s.kind === 'offsite' ? 'Off-site work' : 'On-site work'}: ${job?.title ?? ''}`,
      subtitle: formatDuration(activeMinutes(s.segments)),
      text: visitText(s.jobId, (n) => !n.sessionId || n.sessionId === s.id),
      date: start,
      ...who(c),
      route: `/jobs/${s.jobId}`,
      related: { invoiceId: s.invoiceId ?? job?.invoiceIds?.[0], jobId: s.jobId },
    });
  }
  for (const j of jobs) {
    if (jobsWithVisits.has(j.id)) continue;
    const c = clientById.get(j.clientId);
    docs.push({
      id: `job:${j.id}`,
      type: 'job',
      title: `${j.number}: ${j.title}`,
      subtitle: j.status,
      text: visitText(j.id, () => true),
      date: new Date(j.createdAt),
      ...who(c),
      route: `/jobs/${j.id}`,
      related: { jobId: j.id, invoiceId: j.invoiceIds?.[0] },
    });
  }
  for (const n of notes) {
    if (n.jobId) continue;
    const c = clientById.get(n.clientId);
    docs.push({ id: `note:${n.id}`, type: 'note', title: n.text.slice(0, 80), text: n.text, date: new Date(n.at), ...who(c), route: `/clients/${n.clientId}?tab=history` });
  }
  for (const inv of invoices) {
    const c = clientById.get(inv.clientId);
    const paid = paidFor(inv.id, payments);
    const st = invoiceState(inv, paid);
    docs.push({
      id: `invoice:${inv.id}`,
      type: 'invoice',
      title: `Invoice ${inv.number ?? '(draft)'}`,
      subtitle: `${formatMoney(inv.total)} · ${st}`,
      text: [...inv.lines.map((l) => `${l.description} ${l.detail ?? ''}`), ...inv.workSummary, inv.notes].filter(Boolean).join('. '),
      date: new Date(`${inv.issueDate}T12:00:00`),
      ...who(c),
      status: st === 'due' || st === 'partial' ? 'unpaid' : st === 'overdue' ? 'overdue' : st === 'paid' ? 'paid' : st,
      route: `/invoices/${inv.id}`,
      related: { invoiceId: inv.id, jobId: inv.jobIds[0] },
    });
  }
  for (const m of media) {
    const c = clientById.get(m.clientId);
    docs.push({
      id: `photo:${m.id}`,
      type: 'photo',
      title: m.caption || 'Photo',
      subtitle: m.tags.join(', '),
      text: [m.caption, ...m.tags, m.jobId ? jobById.get(m.jobId)?.title : ''].filter(Boolean).join(' '),
      date: new Date(m.takenAt),
      ...who(c),
      route: `/clients/${m.clientId}?tab=media&photo=${m.id}`,
    });
  }
  for (const d of devices) {
    const c = clientById.get(d.clientId);
    docs.push({
      id: `device:${d.id}`,
      type: 'device',
      title: [d.name, d.make, d.model].filter(Boolean).join(' ') || d.type,
      subtitle: d.type,
      text: [d.type, d.make, d.model, d.serial, d.os, d.specs, d.room, d.ports, d.notes].filter(Boolean).join(' '),
      date: new Date(d.createdAt),
      ...who(c),
      route: `/clients/${d.clientId}?tab=devices`,
    });
  }
  for (const p of payments) {
    const c = clientById.get(p.clientId);
    docs.push({
      id: `payment:${p.id}`,
      type: 'payment',
      title: `Payment ${formatMoney(p.amount)}`,
      subtitle: p.method,
      text: [p.reference, p.notes, p.method].filter(Boolean).join(' '),
      date: new Date(`${p.date}T12:00:00`),
      ...who(c),
      route: `/clients/${p.clientId}?tab=account`,
    });
  }
  if (isUnlocked()) {
    for (const { entry, secret } of await decryptAll()) {
      const c = clientById.get(entry.clientId);
      docs.push({
        id: `password:${entry.id}`,
        type: 'password',
        title: secret.service,
        subtitle: secret.username || secret.email,
        text: [secret.service, secret.category, secret.username, secret.email, secret.url, secret.notes, secret.source].filter(Boolean).join(' '),
        ...who(c),
        route: `/clients/${entry.clientId}?tab=vault&entry=${entry.id}`,
      });
    }
  }
  return docs;
}

export async function smartSearch(text: string, opts: { ai?: boolean } = {}): Promise<SearchResult & { usedAI: boolean; aiError?: string }> {
  const ctx = await searchContext();
  const now = new Date();
  let usedAI = false;
  let aiError: string | undefined;
  let q = parseQuery(text, { now, ...ctx });
  if (opts.ai && aiAvailable()) {
    try {
      q = await aiInterpretQuery(text, { now, ...ctx });
      usedAI = true;
    } catch (e) {
      aiError = e instanceof Error ? e.message : String(e);
    }
  }
  const docs = await buildSearchDocs();
  return { ...runSearch(docs, q), usedAI, aiError };
}
