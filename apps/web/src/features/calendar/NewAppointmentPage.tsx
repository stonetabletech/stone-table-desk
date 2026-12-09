import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  addMinutes,
  calloutFeeFor,
  clientName,
  formatAddress,
  formatDate,
  formatDuration,
  formatTime,
  hourlyRateFor,
  publicHolidayName,
  referTo,
  TIER_LABEL,
  tierFor,
  toLocalInput,
  whatsappPhone,
  type AppointmentKind,
  type Client,
  type Interval,
} from '@stt/core';
import { Page } from '../../app/Page';
import { useClient, useClientJobs } from '../../data/hooks';
import { useSettings } from '../../data/settings';
import { createAppointment, updateAppointment } from '../../services/work';
import { appointmentVars, composeMessage, openExternal, whatsappUrl } from '../../lib/links';
import { ClientPicker } from '../../components/ClientPicker';
import { DictationArea } from '../../components/MicInput';
import { Badge, Button, Check, Chip, Field, Input, money, Section, Select, Spinner } from '../../components/ui';
import { toast } from '../../lib/events';
import { busyIntervals, suggestSlots, useAppointmentsBetween, useExternalBetween } from './shared';

const KINDS: { id: AppointmentKind; label: string }[] = [
  { id: 'callout', label: '🚗 Call-out' },
  { id: 'remote', label: '💻 Remote' },
  { id: 'dropoff', label: '📦 Drop-off / collect' },
  { id: 'meeting', label: '☕ Meeting' },
];

export function NewAppointmentPage() {
  const [params] = useSearchParams();
  const nav = useNavigate();
  const settings = useSettings();
  const [clientId, setClientId] = useState<string | undefined>(params.get('clientId') ?? undefined);
  const client = useClient(clientId);
  const jobs = useClientJobs(clientId);
  const [start, setStart] = useState<Date>(() => {
    const p = params.get('start');
    if (p) return new Date(p);
    const d = new Date();
    d.setMinutes(Math.ceil(d.getMinutes() / 30) * 30 + 60, 0, 0);
    return d;
  });
  const [dur, setDur] = useState<number>(Number(params.get('dur')) || settings.schedule.defaultDurationMin);
  const [kind, setKind] = useState<AppointmentKind>('callout');
  const [emergency, setEmergency] = useState(false);
  const [title, setTitle] = useState('');
  const [notes, setNotes] = useState('');
  const [jobId, setJobId] = useState<string>(params.get('jobId') ?? '');
  const [sendConfirm, setSendConfirm] = useState(true);
  const [busy, setBusy] = useState(false);
  const [slots, setSlots] = useState<Interval[] | null>(null);

  const openJobs = (jobs ?? []).filter((j) => ['open', 'scheduled', 'in_progress', 'on_hold'].includes(j.status));
  useEffect(() => {
    if (!clientId) return;
    void suggestSlots(settings, dur, new Date(), 10, 8).then(setSlots);
  }, [clientId, dur, settings]);

  // clash check against the day's bookings and personal calendar
  const dayStart = new Date(start);
  dayStart.setHours(0, 0, 0, 0);
  const dayEnd = addMinutes(dayStart, 24 * 60);
  const dayAppts = useAppointmentsBetween(dayStart, dayEnd);
  const dayExt = useExternalBetween(dayStart, dayEnd);
  const end = addMinutes(start, dur);
  const clashes = useMemo(
    () =>
      busyIntervals(dayAppts, dayExt).filter((b) => b.start < end && b.end > start) as (Interval & { label?: string })[],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [dayAppts, dayExt, start.getTime(), dur],
  );

  const card = settings.rateCard;
  const tier = tierFor(start, kind === 'remote' ? 'offsite' : 'onsite', emergency, card);
  const holiday = publicHolidayName(start, card.extraHolidays);

  const save = async (c: Client) => {
    setBusy(true);
    try {
      const appt = await createAppointment({
        clientId: c.id,
        jobId: jobId || null,
        title: title.trim() || (kind === 'remote' ? 'Remote support' : 'Call-out'),
        start,
        durationMin: dur,
        kind,
        emergency,
        notes,
      });
      if (sendConfirm) {
        const wa = whatsappPhone(c);
        if (wa) {
          openExternal(whatsappUrl(wa, composeMessage('confirmAppointment', c, { ...appointmentVars(start), address: formatAddress(c.physicalAddress) })));
          await updateAppointment(appt.id, { confirmationSentAt: new Date().toISOString(), status: 'confirmed' });
        } else toast('No WhatsApp number saved for this client', 'error');
      }
      toast('Appointment booked', 'success');
      nav(`/appointments/${appt.id}`, { replace: true });
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not save', 'error');
    } finally {
      setBusy(false);
    }
  };

  if (!clientId || !client)
    return (
      <Page title="New appointment — who?" back>
        <ClientPicker onPick={(c) => setClientId(c.id)} />
      </Page>
    );

  return (
    <Page title="New appointment" back>
      <div className="stack">
        <div className="card row">
          <div className="grow">
            <div className="bold">{clientName(client)}</div>
            <div className="tiny muted">
              “{referTo(client)}” · {formatAddress(client.physicalAddress) || 'no address'}
              {client.pin ? ' · 📍 pinned' : ''}
            </div>
          </div>
          {!params.get('clientId') ? (
            <Button size="sm" variant="ghost" onClick={() => setClientId(undefined)}>
              Change
            </Button>
          ) : null}
        </div>

        <Field label="What's it about?">
          <DictationArea value={title} onChange={setTitle} rows={2} placeholder="e.g. Laptop very slow, printer not printing" />
        </Field>

        <div className="chips">
          {KINDS.map((k) => (
            <Chip key={k.id} active={kind === k.id} onClick={() => setKind(k.id)}>
              {k.label}
            </Chip>
          ))}
        </div>

        <Section title="When">
          <div className="stack">
            <Input type="datetime-local" value={toLocalInput(start)} onChange={(e) => e.target.value && setStart(new Date(e.target.value))} />
            <div className="chips">
              {[30, 60, 90, 120, 180, 240].map((m) => (
                <Chip key={m} active={dur === m} onClick={() => setDur(m)}>
                  {formatDuration(m)}
                </Chip>
              ))}
            </div>
            <div className="small muted">
              {formatDate(start)} · {formatTime(start)}–{formatTime(end)}
            </div>
            {clashes.length ? (
              <div className="callout danger small">⚠️ Clashes with: {clashes.map((c) => c.label ?? `${formatTime(c.start)}–${formatTime(c.end)}`).join(', ')}</div>
            ) : null}
            <div className="label">Next free slots</div>
            {!slots ? (
              <Spinner />
            ) : (
              <div className="chips scroll">
                {slots.map((s) => (
                  <Chip key={s.start.toISOString()} active={s.start.getTime() === start.getTime()} onClick={() => setStart(s.start)}>
                    {formatDate(s.start, false)} {formatTime(s.start)}
                  </Chip>
                ))}
                {!slots.length ? <span className="tiny muted">none in the next 10 days</span> : null}
              </div>
            )}
          </div>
        </Section>

        <Section title="Fees">
          <div className="card stack-sm">
            <Check checked={emergency} onChange={setEmergency} label="🚨 Emergency call-out" hint={card.emergency.enabled ? `Charged at emergency rates` : 'Emergency rates are switched off in Settings'} />
            <div className="row between small">
              <span>
                Rate tier <Badge tone={tier === 'standard' ? 'good' : tier === 'after_hours' ? 'warning' : 'critical'}>{TIER_LABEL[tier]}</Badge>
              </span>
              <span>
                {kind !== 'remote' ? `${money(calloutFeeFor(tier, card, client.rates))} call-out + ` : ''}
                {money(hourlyRateFor(kind === 'remote' ? 'offsite' : 'onsite', tier, card, client.rates))}/h
              </span>
            </div>
            {holiday ? <div className="tiny muted">📅 {holiday} (public holiday)</div> : null}
            <div className="tiny muted">Billed on the actual time from the visit timer, not the booked length.</div>
          </div>
        </Section>

        <Field label="Job / project">
          <Select value={jobId} onChange={(e) => setJobId(e.target.value)}>
            <option value="">➕ New job for this visit</option>
            {openJobs.map((j) => (
              <option key={j.id} value={j.id}>
                Add to {j.number}: {j.title}
              </option>
            ))}
          </Select>
        </Field>

        <Field label="Notes for the visit">
          <DictationArea value={notes} onChange={setNotes} rows={2} placeholder="Bring spare HDMI cable…" />
        </Field>

        <Check
          checked={sendConfirm}
          onChange={setSendConfirm}
          label="💬 Send WhatsApp confirmation"
          hint={whatsappPhone(client) ? `To ${whatsappPhone(client)}` : 'No WhatsApp number saved'}
        />

        <Button variant="primary" size="lg" block busy={busy} onClick={() => save(client)}>
          Book {formatDate(start, false)} at {formatTime(start)}
        </Button>
      </div>
    </Page>
  );
}
