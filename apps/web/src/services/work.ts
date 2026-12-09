/**
 * Jobs, appointments (call-outs), timer sessions and notes.
 */
import {
  addMinutes,
  formatAddress,
  nowISO,
  type Appointment,
  type AppointmentKind,
  type Job,
  type Note,
  type NoteKind,
  type SessionKind,
  type TimeSegment,
  type WorkSession,
} from '@stt/core';
import { db } from '../data/db';
import { appointmentsRepo, clientsRepo, jobsRepo, notesRepo, sessionsRepo } from '../data/repos';
import { takeJobNumber } from '../data/settings';
import { emit } from '../lib/events';
import { enqueue } from '../sync/tasks';
import { isGoogleConfigured } from '../integrations/google/auth';

/* ───────────── jobs ───────────── */

export async function createJob(input: { clientId: string; title: string; description?: string; status?: Job['status'] }): Promise<Job> {
  return jobsRepo.save({
    clientId: input.clientId,
    title: input.title.trim() || 'General support',
    description: input.description,
    status: input.status ?? 'open',
    number: await takeJobNumber(),
    tags: [],
  });
}

export async function setJobStatus(jobId: string, status: Job['status']): Promise<void> {
  await jobsRepo.patch(jobId, { status, completedAt: status === 'completed' ? nowISO() : undefined });
}

export async function openJobsForClient(clientId: string): Promise<Job[]> {
  return (await jobsRepo.where('clientId', clientId)).filter((j) => !['invoiced', 'cancelled'].includes(j.status));
}

/* ───────────── appointments ───────────── */

export interface NewAppointment {
  clientId: string;
  jobId?: string | null;
  jobTitle?: string;
  title?: string;
  start: Date;
  durationMin: number;
  kind: AppointmentKind;
  emergency: boolean;
  notes?: string;
}

export async function createAppointment(input: NewAppointment): Promise<Appointment> {
  const client = await clientsRepo.get(input.clientId);
  if (!client) throw new Error('Client not found');
  let jobId = input.jobId ?? null;
  const title = (input.title || input.jobTitle || 'Call-out').trim();
  if (!jobId) jobId = (await createJob({ clientId: client.id, title, status: 'scheduled' })).id;
  else {
    const job = await jobsRepo.get(jobId);
    if (job && job.status === 'open') await jobsRepo.patch(jobId, { status: 'scheduled' });
  }
  const appt = await appointmentsRepo.save({
    clientId: client.id,
    jobId,
    title,
    start: input.start.toISOString(),
    end: addMinutes(input.start, input.durationMin).toISOString(),
    kind: input.kind,
    status: 'scheduled',
    emergency: input.emergency,
    notes: input.notes,
    location: { address: formatAddress(client.physicalAddress), pin: client.pin ?? null },
  } as Appointment);
  await syncAppointmentToGoogle(appt.id);
  emit('appointment.saved', { appointmentId: appt.id });
  return appt;
}

export async function updateAppointment(id: string, changes: Partial<Appointment>): Promise<Appointment> {
  const appt = await appointmentsRepo.patch(id, changes);
  await syncAppointmentToGoogle(id);
  emit('appointment.saved', { appointmentId: id });
  return appt;
}

export async function cancelAppointment(id: string, status: 'cancelled' | 'no_show' = 'cancelled'): Promise<void> {
  const appt = await appointmentsRepo.patch(id, { status });
  if (appt.google?.eventId && status === 'cancelled') {
    await enqueue('gcal.delete', { appointmentId: id, calendarId: appt.google.calendarId, eventId: appt.google.eventId }, id);
  }
}

async function syncAppointmentToGoogle(appointmentId: string) {
  if (isGoogleConfigured()) await enqueue('gcal.upsert', { appointmentId }, appointmentId);
}

/* ───────────── timer sessions ───────────── */

const closeOpen = (segments: TimeSegment[], at: string): TimeSegment[] =>
  segments.map((s) => (s.end ? s : { ...s, end: at }));

export interface StartSessionInput {
  clientId: string;
  kind: SessionKind;
  jobId?: string | null;
  jobTitle?: string;
  appointmentId?: string | null;
  emergency?: boolean;
}

/** Starts the timer. Any other running timer is paused first (one active timer at a time). */
export async function startSession(input: StartSessionInput): Promise<WorkSession> {
  const now = nowISO();
  const active = await db.sessions.where('state').equals('running').toArray();
  for (const s of active) if (!s.deletedAt) await pauseSession(s.id);

  let jobId = input.jobId ?? null;
  let emergency = !!input.emergency;
  if (input.appointmentId) {
    const appt = await appointmentsRepo.get(input.appointmentId);
    if (appt) {
      jobId ||= appt.jobId;
      emergency ||= appt.emergency;
      await appointmentsRepo.patch(appt.id, { status: 'in_progress' });
    }
  }
  if (!jobId) {
    jobId = (await createJob({ clientId: input.clientId, title: input.jobTitle || (input.kind === 'offsite' ? 'Off-site work' : 'Call-out') })).id;
  }
  const job = await jobsRepo.get(jobId);
  if (job && ['open', 'scheduled', 'on_hold'].includes(job.status)) await jobsRepo.patch(jobId, { status: 'in_progress' });

  const session = await sessionsRepo.save({
    clientId: input.clientId,
    jobId,
    appointmentId: input.appointmentId ?? null,
    kind: input.kind,
    state: 'running',
    segments: [{ start: now, end: null }],
    emergency,
    billable: true,
    invoiceId: null,
  } as WorkSession);
  emit('session.started', { sessionId: session.id, clientId: input.clientId });
  return session;
}

export async function pauseSession(id: string): Promise<void> {
  const s = await sessionsRepo.get(id);
  if (!s || s.state !== 'running') return;
  await sessionsRepo.patch(id, { state: 'paused', segments: closeOpen(s.segments, nowISO()) });
}

export async function resumeSession(id: string): Promise<void> {
  const s = await sessionsRepo.get(id);
  if (!s || s.state === 'running') return;
  const others = await db.sessions.where('state').equals('running').toArray();
  for (const o of others) if (o.id !== id && !o.deletedAt) await pauseSession(o.id);
  await sessionsRepo.patch(id, { state: 'running', segments: [...closeOpen(s.segments, nowISO()), { start: nowISO(), end: null }] });
}

export async function stopSession(id: string): Promise<WorkSession | undefined> {
  const s = await sessionsRepo.get(id);
  if (!s) return undefined;
  const stopped = await sessionsRepo.patch(id, { state: 'stopped', segments: closeOpen(s.segments, nowISO()) });
  if (s.appointmentId) await appointmentsRepo.patch(s.appointmentId, { status: 'done' });
  emit('session.stopped', { sessionId: id, clientId: s.clientId, jobId: s.jobId });
  return stopped;
}

/** For when the timer was forgotten: add time after the fact. */
export async function addManualSession(input: { clientId: string; jobId: string; kind: SessionKind; start: Date; end: Date; appointmentId?: string | null; emergency?: boolean }): Promise<WorkSession> {
  return sessionsRepo.save({
    clientId: input.clientId,
    jobId: input.jobId,
    appointmentId: input.appointmentId ?? null,
    kind: input.kind,
    state: 'stopped',
    segments: [{ start: input.start.toISOString(), end: input.end.toISOString() }],
    emergency: !!input.emergency,
    billable: true,
    invoiceId: null,
  } as WorkSession);
}

export async function updateSegments(id: string, segments: TimeSegment[]): Promise<void> {
  const sorted = [...segments].sort((a, b) => a.start.localeCompare(b.start));
  await sessionsRepo.patch(id, { segments: sorted });
}

/* ───────────── notes (customer history) ───────────── */

export async function addNote(input: {
  clientId: string;
  text: string;
  kind?: NoteKind;
  jobId?: string | null;
  sessionId?: string | null;
  appointmentId?: string | null;
  billable?: boolean;
  source?: Note['source'];
  at?: string;
}): Promise<Note> {
  const kind = input.kind ?? 'task';
  return notesRepo.save({
    clientId: input.clientId,
    jobId: input.jobId ?? null,
    sessionId: input.sessionId ?? null,
    appointmentId: input.appointmentId ?? null,
    at: input.at ?? nowISO(),
    kind,
    text: input.text.trim(),
    billable: input.billable ?? kind === 'task',
    source: input.source ?? 'typed',
  } as Note);
}
