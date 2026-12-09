import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  activeMinutes,
  addMinutes,
  clientName,
  formatDate,
  formatDuration,
  formatTime,
  minutesBetween,
  referTo,
  toLocalInput,
  whatsappPhone,
  type Appointment,
  type Job,
} from '@stt/core';
import { Page } from '../../app/Page';
import { useClient, useClientMedia, useClientNotes, useClientSessions, useRecord } from '../../data/hooks';
import { cancelAppointment, startSession, updateAppointment } from '../../services/work';
import { appointmentVars, composeMessage, openExternal, whatsappUrl } from '../../lib/links';
import { Action, ContactActions } from '../../components/ContactActions';
import { Gallery } from '../../components/Gallery';
import { Badge, Button, Chip, Empty, Field, Input, Section, Sheet } from '../../components/ui';
import { toast } from '../../lib/events';

export function AppointmentPage() {
  const { id } = useParams();
  const appt = useRecord<Appointment>('appointments', id);
  const client = useClient(appt?.clientId);
  const job = useRecord<Job>('jobs', appt?.jobId);
  const sessions = (useClientSessions(appt?.clientId) ?? []).filter((s) => s.appointmentId === id);
  const notes = useClientNotes(appt?.clientId) ?? [];
  const media = useClientMedia(appt?.clientId) ?? [];
  const nav = useNavigate();
  const [eta, setEta] = useState(false);
  const [resched, setResched] = useState(false);

  if (appt === undefined) return <Page title="" back>{null}</Page>;
  if (!appt) return <Page title="Appointment not found" back="/calendar"><Empty title="This appointment was deleted" /></Page>;

  const active = sessions.find((s) => s.state !== 'stopped');
  const done = sessions.filter((s) => s.state === 'stopped');
  const pin = appt.location?.pin ?? client?.pin;
  const prevNotes = notes.filter((n) => n.appointmentId !== appt.id).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 6);
  const cancelled = appt.status === 'cancelled' || appt.status === 'no_show';

  const start = async () => {
    if (!client) return;
    const s = await startSession({ clientId: client.id, kind: appt.kind === 'remote' ? 'offsite' : 'onsite', jobId: appt.jobId, appointmentId: appt.id, emergency: appt.emergency });
    nav(`/field/${s.id}`);
  };

  const sendConfirm = async () => {
    if (!client) return;
    openExternal(whatsappUrl(whatsappPhone(client), composeMessage('confirmAppointment', client, appointmentVars(appt.start))));
    await updateAppointment(appt.id, { confirmationSentAt: new Date().toISOString(), status: appt.status === 'scheduled' ? 'confirmed' : appt.status });
  };

  return (
    <Page title={appt.title} back>
      <div className="stack">
        <div className="card stack-sm">
          <div className="row between">
            <div className="bold">
              {appt.emergency ? '🚨 ' : ''}
              {formatDate(appt.start)}
            </div>
            <Badge tone={appt.status === 'done' ? 'good' : appt.status === 'confirmed' ? 'accent' : cancelled ? 'critical' : appt.status === 'in_progress' ? 'warning' : undefined}>
              {appt.status.replace('_', ' ')}
            </Badge>
          </div>
          <div className="hero-figure" style={{ fontSize: '2rem' }}>
            {formatTime(appt.start)}–{formatTime(appt.end)}
          </div>
          <div className="tiny muted">
            {appt.kind} · booked {formatDuration(minutesBetween(appt.start, appt.end))}
            {job ? (
              <>
                {' · '}
                <a href={`#/jobs/${job.id}`}>
                  {job.number} {job.title}
                </a>
              </>
            ) : null}
          </div>
          {appt.notes ? <div className="small pre">{appt.notes}</div> : null}
        </div>

        {client ? (
          <>
            <div className="refer-banner" onClick={() => nav(`/clients/${client.id}`)} style={{ cursor: 'pointer' }}>
              <span className="tiny muted">Say</span>
              <span className="say grow">“{referTo(client)}”</span>
              <span className="tiny">{clientName(client)} ›</span>
            </div>
            <ContactActions
              client={client}
              pin={pin}
              extra={<Action icon="🕑" label="On my way" disabled={!whatsappPhone(client)} onClick={() => setEta(true)} />}
            />
            {client.directions ? <div className="callout info small">🧭 {client.directions}</div> : null}
            {client.accessNotes ? <div className="callout small">🔑 {client.accessNotes}</div> : null}
            {appt.location?.address ? <div className="small muted">📍 {appt.location.address}</div> : null}
          </>
        ) : null}

        {!cancelled ? (
          active ? (
            <Button variant="primary" size="lg" block onClick={() => nav(`/field/${active.id}`)}>
              ⏱ Back to the visit ({active.state})
            </Button>
          ) : (
            <Button variant="primary" size="lg" block onClick={start}>
              ▶ I'm at the door — start timer
            </Button>
          )
        ) : null}

        {done.length ? (
          <Section title="Time recorded">
            <div className="list">
              {done.map((s) => (
                <div key={s.id} className="item" onClick={() => nav(`/field/${s.id}`)}>
                  <span>⏱</span>
                  <div className="grow">
                    <div className="title">{formatDuration(Math.round(activeMinutes(s.segments)))}</div>
                    <div className="sub">
                      {formatTime(s.segments[0]!.start)}–{formatTime(s.segments[s.segments.length - 1]!.end ?? new Date())}
                      {s.invoiceId ? ' · invoiced' : ''}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </Section>
        ) : null}

        {!cancelled && appt.status !== 'done' ? (
          <div className="row wrap">
            <Button onClick={sendConfirm} disabled={!client || !whatsappPhone(client)}>
              💬 {appt.confirmationSentAt ? 'Re-send' : 'Send'} confirmation
            </Button>
            <Button onClick={() => setResched(true)}>🔁 Reschedule</Button>
            <Button
              variant="ghost"
              onClick={async () => {
                if (!confirm('Mark as no-show?')) return;
                await cancelAppointment(appt.id, 'no_show');
              }}
            >
              No-show
            </Button>
            <Button
              variant="danger"
              onClick={async () => {
                if (!confirm('Cancel this appointment? It will be removed from Google Calendar too.')) return;
                await cancelAppointment(appt.id, 'cancelled');
                toast('Appointment cancelled');
              }}
            >
              Cancel
            </Button>
          </div>
        ) : null}
        {appt.confirmationSentAt ? <div className="tiny muted">Confirmation sent {formatDate(appt.confirmationSentAt)} {formatTime(appt.confirmationSentAt)}</div> : null}

        {prevNotes.length ? (
          <Section title="Last time at this client">
            <div className="card">
              {prevNotes.map((n) => (
                <div key={n.id} className="log-item">
                  <span className="t">{formatDate(n.at, false)}</span>
                  <span className="grow small pre">{n.text}</span>
                </div>
              ))}
            </div>
          </Section>
        ) : null}
        {media.length ? (
          <Section title="Their photos">
            <Gallery items={media.slice(0, 15)} />
          </Section>
        ) : null}
      </div>

      <EtaSheet
        open={eta}
        onClose={() => setEta(false)}
        onSend={(min) => {
          if (!client) return;
          openExternal(whatsappUrl(whatsappPhone(client), composeMessage('onMyWay', client, { eta: `${min} minutes`, ...appointmentVars(appt.start) })));
          setEta(false);
        }}
      />
      <RescheduleSheet open={resched} onClose={() => setResched(false)} appt={appt} />
    </Page>
  );
}

function EtaSheet({ open, onClose, onSend }: { open: boolean; onClose: () => void; onSend: (min: number) => void }) {
  return (
    <Sheet open={open} onClose={onClose} title="On my way — arriving in…">
      <div className="chips">
        {[5, 10, 15, 20, 30, 45, 60].map((m) => (
          <Chip key={m} onClick={() => onSend(m)}>
            {m} min
          </Chip>
        ))}
      </div>
    </Sheet>
  );
}

function RescheduleSheet({ open, onClose, appt }: { open: boolean; onClose: () => void; appt: Appointment }) {
  const [start, setStart] = useState(() => new Date(appt.start));
  const [dur, setDur] = useState(() => minutesBetween(appt.start, appt.end));
  const [busy, setBusy] = useState(false);
  return (
    <Sheet open={open} onClose={onClose} title="Reschedule">
      <div className="stack">
        <Field label="New date & time">
          <Input type="datetime-local" value={toLocalInput(start)} onChange={(e) => e.target.value && setStart(new Date(e.target.value))} />
        </Field>
        <div className="chips">
          {[30, 60, 90, 120, 180].map((m) => (
            <Chip key={m} active={dur === m} onClick={() => setDur(m)}>
              {formatDuration(m)}
            </Chip>
          ))}
        </div>
        <Button
          variant="primary"
          busy={busy}
          onClick={async () => {
            setBusy(true);
            await updateAppointment(appt.id, { start: start.toISOString(), end: addMinutes(start, dur).toISOString(), status: 'scheduled', confirmationSentAt: null });
            setBusy(false);
            toast('Moved — send a new confirmation', 'success');
            onClose();
          }}
        >
          Save new time
        </Button>
      </div>
    </Sheet>
  );
}
