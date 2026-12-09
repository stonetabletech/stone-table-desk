/** Customer history: one timeline built automatically from everything recorded for a client. */
import {
  activeMinutes,
  formatDuration,
  formatMoney,
  sessionBounds,
  type Appointment,
  type Device,
  type Invoice,
  type Job,
  type MediaItem,
  type Note,
  type Payment,
  type VaultEntry,
  type WorkSession,
} from '@stt/core';

export interface TimelineItem {
  id: string;
  at: string;
  icon: string;
  title: string;
  detail?: string;
  route?: string;
  kind: 'visit' | 'session' | 'note' | 'invoice' | 'payment' | 'photo' | 'device' | 'password' | 'job';
  mediaId?: string;
}

const NOTE_ICON: Record<Note['kind'], string> = { task: '✅', note: '📝', issue: '⚠️', followup: '⏰' };

export function buildTimeline(d: {
  jobs: Job[];
  appointments: Appointment[];
  sessions: WorkSession[];
  notes: Note[];
  invoices: Invoice[];
  payments: Payment[];
  media: MediaItem[];
  devices: Device[];
  vault: VaultEntry[];
}): TimelineItem[] {
  const jobTitle = new Map(d.jobs.map((j) => [j.id, `${j.number} ${j.title}`]));
  const items: TimelineItem[] = [];
  for (const a of d.appointments) {
    items.push({
      id: `a:${a.id}`,
      at: a.start,
      icon: a.status === 'cancelled' ? '🚫' : a.emergency ? '🚨' : '📅',
      title: `${a.kind === 'remote' ? 'Remote session' : 'Call-out'}: ${a.title}`,
      detail: a.status.replace('_', ' '),
      route: `/appointments/${a.id}`,
      kind: 'visit',
    });
  }
  for (const s of d.sessions) {
    const { start } = sessionBounds(s.segments);
    items.push({
      id: `s:${s.id}`,
      at: start.toISOString(),
      icon: s.kind === 'offsite' ? '🏠' : '⏱️',
      title: `${s.kind === 'offsite' ? 'Off-site work' : 'Time on site'}: ${formatDuration(activeMinutes(s.segments))}`,
      detail: `${jobTitle.get(s.jobId) ?? ''}${s.state !== 'stopped' ? ' · timer ' + s.state : ''}${s.invoiceId ? ' · invoiced' : ''}`,
      route: `/jobs/${s.jobId}`,
      kind: 'session',
    });
  }
  for (const n of d.notes) {
    items.push({ id: `n:${n.id}`, at: n.at, icon: NOTE_ICON[n.kind], title: n.text, detail: n.jobId ? jobTitle.get(n.jobId) : undefined, route: n.jobId ? `/jobs/${n.jobId}` : undefined, kind: 'note' });
  }
  for (const i of d.invoices) {
    if (i.status === 'draft') continue;
    items.push({ id: `i:${i.id}`, at: `${i.issueDate}T08:00:00`, icon: i.status === 'void' ? '🗑️' : '🧾', title: `Invoice ${i.number} · ${formatMoney(i.total)}`, detail: i.status === 'void' ? 'void' : undefined, route: `/invoices/${i.id}`, kind: 'invoice' });
  }
  for (const p of d.payments) {
    items.push({ id: `p:${p.id}`, at: `${p.date}T09:00:00`, icon: '💰', title: `Payment received · ${formatMoney(p.amount)}`, detail: p.method.toUpperCase(), kind: 'payment' });
  }
  // photos grouped per day to keep the timeline readable
  const byDay = new Map<string, MediaItem[]>();
  for (const m of d.media) byDay.set(m.takenAt.slice(0, 10), [...(byDay.get(m.takenAt.slice(0, 10)) ?? []), m]);
  for (const [day, list] of byDay) {
    items.push({
      id: `m:${day}`,
      at: list[0]!.takenAt,
      icon: '📷',
      title: `${list.length} photo${list.length > 1 ? 's' : ''}`,
      detail: list.map((m) => m.caption).filter(Boolean).join(', ').slice(0, 120),
      kind: 'photo',
      mediaId: list[0]!.id,
      route: `?tab=media`,
    });
  }
  for (const dv of d.devices) {
    items.push({ id: `d:${dv.id}`, at: dv.createdAt, icon: '💻', title: `Device added: ${[dv.make, dv.model].filter(Boolean).join(' ') || dv.type}`, kind: 'device', route: '?tab=devices' });
  }
  for (const v of d.vault) {
    items.push({ id: `v:${v.id}`, at: v.createdAt, icon: '🔑', title: 'Account details saved to vault', kind: 'password', route: '?tab=vault' });
  }
  return items.sort((a, b) => b.at.localeCompare(a.at));
}
