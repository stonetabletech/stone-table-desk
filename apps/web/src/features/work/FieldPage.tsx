/**
 * Field mode: everything needed while standing in a client's lounge.
 * Big timer (start at the door, pause, finish back in the car), live "per hour or part thereof"
 * billing preview, typed/dictated work log, and one-tap photo / password / part / device / reminder.
 */
import { useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  activeMinutes,
  chargeSession,
  clientName,
  formatClock,
  formatDuration,
  formatTime,
  pausedMinutes,
  previewIncrement,
  referTo,
  sessionBounds,
  TIER_LABEL,
  type Appointment,
  type Job,
  type NoteKind,
  type WorkSession,
} from '@stt/core';
import { Page } from '../../app/Page';
import { useClient, useClientDevices, useClientNotes, useNow, useRecord } from '../../data/hooks';
import { useSettings } from '../../data/settings';
import { notesRepo, sessionsRepo } from '../../data/repos';
import { addNote, pauseSession, resumeSession, setJobStatus, stopSession } from '../../services/work';
import { toSessionInput } from '../../services/invoicing';
import { DictationArea } from '../../components/MicInput';
import { AddPhotos } from '../../components/Gallery';
import { Badge, Button, Check, Chip, cx, Empty, money, Section, Sheet } from '../../components/ui';
import { toast } from '../../lib/events';
import { ClientVault, SecretEditor } from '../vault/VaultParts';
import { DeviceEditor } from '../clients/DevicesPanel';
import { MaterialSheet, ReminderSheet, SegmentsSheet } from './WorkSheets';

const KIND_CHIPS: { id: NoteKind; label: string }[] = [
  { id: 'task', label: '✅ Done' },
  { id: 'note', label: '📝 Note' },
  { id: 'issue', label: '⚠️ Problem found' },
  { id: 'followup', label: '⏰ To follow up' },
];
const KIND_ICON: Record<NoteKind, string> = { task: '✅', note: '📝', issue: '⚠️', followup: '⏰' };

export function FieldPage() {
  const { sessionId } = useParams();
  const session = useRecord<WorkSession>('sessions', sessionId);
  const client = useClient(session?.clientId);
  const job = useRecord<Job>('jobs', session?.jobId);
  const appt = useRecord<Appointment>('appointments', session?.appointmentId ?? undefined);
  const allNotes = useClientNotes(session?.clientId) ?? [];
  const devices = useClientDevices(session?.clientId) ?? [];
  const settings = useSettings();
  const now = useNow(1000);
  const nav = useNavigate();

  const [text, setText] = useState('');
  const [kind, setKind] = useState<NoteKind>('task');
  const [sheet, setSheet] = useState<null | 'password' | 'vault' | 'part' | 'device' | 'reminder' | 'times' | 'finish' | 'context'>(null);
  const [finished, setFinished] = useState(false);

  const notes = useMemo(() => allNotes.filter((n) => n.sessionId === sessionId).sort((a, b) => a.at.localeCompare(b.at)), [allNotes, sessionId]);
  const lastVisit = useMemo(() => allNotes.filter((n) => n.sessionId !== sessionId).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 8), [allNotes, sessionId]);

  if (session === undefined) return <Page title="" back>{null}</Page>;
  if (!session) return <Page title="Session not found" back="/"><Empty title="This timer was deleted" /></Page>;

  const card = settings.rateCard;
  const actual = activeMinutes(session.segments, now);
  const secs = Math.floor(actual * 60);
  const paused = pausedMinutes(session.segments, now);
  const { charge, lines } = chargeSession(toSessionInput(session, job ?? undefined), card, client?.rates, now);
  const estimate = lines.reduce((s, l) => s + l.amount, 0);
  const rounding = session.kind === 'offsite' ? card.offsite : card.onsite;
  const inc = previewIncrement(actual, rounding);
  const running = session.state === 'running';
  const stopped = session.state === 'stopped';

  const log = async (t: string, k: NoteKind = kind, source: 'typed' | 'voice' = 'typed') => {
    if (!t.trim()) return;
    await addNote({ clientId: session.clientId, jobId: session.jobId, sessionId: session.id, appointmentId: session.appointmentId, text: t.trim(), kind: k, billable: k === 'task', source });
    setText('');
  };

  return (
    <Page title={client ? clientName(client) : 'Visit'} back hideTimer>
      <div className="stack">
        {client ? (
          <div className="refer-banner" onClick={() => setSheet('context')} style={{ cursor: 'pointer' }}>
            <span className="tiny muted">Say</span>
            <span className="say grow">“{referTo(client)}”</span>
            {client.spouse?.firstName ? <span className="tiny">& “{referTo(client.spouse)}”</span> : null}
            <span className="tiny">ⓘ</span>
          </div>
        ) : null}

        <div className="card stack-sm" style={{ paddingTop: 20, paddingBottom: 20 }}>
          <div className={cx('timer-state', running && 'running', session.state === 'paused' && 'paused')}>
            {running ? '● Timer running' : session.state === 'paused' ? '❚❚ Paused' : '■ Finished'}
            {session.kind === 'offsite' ? ' · off-site' : ''}
          </div>
          <div className="timer-big">{formatClock(secs)}</div>
          <div className="center tiny muted">
            Started {formatTime(sessionBounds(session.segments, now).start)}
            {paused >= 1 ? ` · paused ${formatDuration(Math.round(paused))}` : ''}
            {job ? ` · ${job.number} ${job.title}` : ''}
          </div>
          {!stopped ? (
            <div className="row mt">
              {running ? (
                <Button size="lg" variant="warn" className="grow" onClick={() => pauseSession(session.id)}>
                  ❚❚ Pause
                </Button>
              ) : (
                <Button size="lg" variant="primary" className="grow" onClick={() => resumeSession(session.id)}>
                  ▶ Resume
                </Button>
              )}
              <Button size="lg" variant="danger" className="grow" onClick={() => setSheet('finish')}>
                ■ Finish
              </Button>
            </div>
          ) : (
            <div className="row mt">
              <Button className="grow" onClick={() => resumeSession(session.id)}>
                ▶ Continue this session
              </Button>
              <Button className="grow" onClick={() => setSheet('times')}>
                ✏️ Correct times
              </Button>
            </div>
          )}
        </div>

        <div className="billing-preview">
          <div>
            <div className="tiny muted">Billed time</div>
            <div className="bold">
              {formatDuration(Math.round(actual))} → {formatDuration(charge.billedMinutes)}
            </div>
            {!stopped && inc.minutesUntilNext > 0 ? <div className="tiny muted">Next {formatDuration(rounding.incrementMinutes)} starts in {Math.ceil(inc.minutesUntilNext)} min</div> : null}
          </div>
          <div className="right">
            <div className="tiny muted">
              <Badge tone={charge.tier === 'standard' ? 'good' : charge.tier === 'after_hours' ? 'warning' : 'critical'}>{TIER_LABEL[charge.tier]}</Badge>
            </div>
            <div className="bold">{money(estimate)}</div>
            <div className="tiny muted">{session.kind === 'onsite' ? 'incl. call-out' : 'estimate'}</div>
          </div>
        </div>
        <div className="row wrap">
          <Check checked={!!session.emergency} onChange={(v) => sessionsRepo.patch(session.id, { emergency: v })} label="🚨 Emergency" />
          <Check checked={session.billable} onChange={(v) => sessionsRepo.patch(session.id, { billable: v })} label="Billable" />
          {!stopped ? (
            <Button size="sm" variant="ghost" onClick={() => setSheet('times')}>
              ✏️ Times
            </Button>
          ) : null}
        </div>

        <Section title="What I did">
          <div className="stack-sm">
            <div className="chips">
              {KIND_CHIPS.map((k) => (
                <Chip key={k.id} active={kind === k.id} onClick={() => setKind(k.id)}>
                  {k.label}
                </Chip>
              ))}
            </div>
            <DictationArea value={text} onChange={setText} rows={2} placeholder="Type or tap the mic and speak: “Upgraded RAM to 16 GB, cleaned fan”" />
            <Button variant="primary" disabled={!text.trim()} onClick={() => log(text)}>
              Add to log
            </Button>
            <div className="chips scroll">
              {settings.quickTasks.map((t) => (
                <Chip key={t} onClick={() => log(t, 'task')}>
                  + {t}
                </Chip>
              ))}
            </div>
          </div>
          {notes.length ? (
            <div className="card mt">
              {notes.map((n) => (
                <div key={n.id} className="log-item">
                  <span className="t">{formatTime(n.at)}</span>
                  <span>{KIND_ICON[n.kind]}</span>
                  <span className="grow small pre">{n.text}</span>
                  <button
                    className="btn ghost sm"
                    aria-label="Delete note"
                    onClick={async () => {
                      if (confirm('Delete this log entry?')) await notesRepo.remove(n.id);
                    }}
                  >
                    ✕
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <div className="tiny muted mt">✅ entries go onto the invoice as “work done”; all entries go into the client's history.</div>
          )}
        </Section>

        <Section title="Quick add">
          <div className="stack-sm">
            <AddPhotos clientId={session.clientId} jobId={session.jobId} devices={devices} />
            <div className="actions">
              <button className="action" onClick={() => setSheet('password')}>
                <span className="ic">🔑</span>Password
              </button>
              <button className="action" onClick={() => setSheet('vault')}>
                <span className="ic">🗝️</span>Their vault
              </button>
              <button className="action" onClick={() => setSheet('part')}>
                <span className="ic">🔌</span>Part used
              </button>
              <button className="action" onClick={() => setSheet('device')}>
                <span className="ic">💻</span>Device
              </button>
              <button className="action" onClick={() => setSheet('reminder')}>
                <span className="ic">⏰</span>Reminder
              </button>
            </div>
          </div>
        </Section>
      </div>

      <SecretEditor open={sheet === 'password'} onClose={() => setSheet(null)} clientId={session.clientId} />
      <Sheet open={sheet === 'vault'} onClose={() => setSheet(null)} title="Saved passwords">
        <ClientVault clientId={session.clientId} />
      </Sheet>
      <MaterialSheet open={sheet === 'part'} onClose={() => setSheet(null)} clientId={session.clientId} jobId={session.jobId} />
      {sheet === 'device' ? <DeviceEditor open onClose={() => setSheet(null)} clientId={session.clientId} /> : null}
      <ReminderSheet open={sheet === 'reminder'} onClose={() => setSheet(null)} clientId={session.clientId} jobId={session.jobId} />
      <SegmentsSheet open={sheet === 'times'} onClose={() => setSheet(null)} session={session} />

      <Sheet open={sheet === 'context'} onClose={() => setSheet(null)} title={client ? clientName(client) : ''}>
        <div className="stack">
          {client?.accessNotes ? <div className="callout small">🔑 {client.accessNotes}</div> : null}
          {appt?.notes ? <div className="callout info small">📅 {appt.notes}</div> : null}
          <div className="label">Previous notes</div>
          {lastVisit.length ? (
            <div className="card">
              {lastVisit.map((n) => (
                <div key={n.id} className="log-item">
                  <span className="t">{new Date(n.at).toLocaleDateString('en-ZA', { day: 'numeric', month: 'short' })}</span>
                  <span className="grow small pre">{n.text}</span>
                </div>
              ))}
            </div>
          ) : (
            <div className="tiny muted">First visit — no history yet.</div>
          )}
          <Button onClick={() => nav(`/clients/${session.clientId}`)}>Open full client profile</Button>
        </div>
      </Sheet>

      <Sheet open={sheet === 'finish'} onClose={() => { setSheet(null); setFinished(false); }} title={finished ? 'Visit finished ✓' : 'Finish this visit?'}>
        {!finished ? (
          <div className="stack">
            <div className="billing-preview">
              <span>Actual time</span>
              <b>{formatDuration(Math.round(actual))}</b>
            </div>
            <div className="billing-preview">
              <span>Billed as</span>
              <b>
                {formatDuration(charge.billedMinutes)} · {money(estimate)}
              </b>
            </div>
            {!notes.some((n) => n.kind === 'task') ? <div className="callout small">Nothing logged under “What I did” yet — add a line or two so the invoice explains the work.</div> : null}
            <Button
              variant="danger"
              size="lg"
              block
              onClick={async () => {
                await stopSession(session.id);
                setFinished(true);
              }}
            >
              ■ Stop the timer (I'm back in the car)
            </Button>
          </div>
        ) : (
          <div className="stack">
            <div className="small">What's next for {job ? `${job.number} “${job.title}”` : 'this job'}?</div>
            <Button
              variant="primary"
              block
              onClick={async () => {
                await setJobStatus(session.jobId, 'completed');
                nav(`/invoices/new?clientId=${session.clientId}&jobId=${session.jobId}`);
              }}
            >
              🧾 Job done — invoice now
            </Button>
            <Button
              block
              onClick={async () => {
                await setJobStatus(session.jobId, 'completed');
                toast('Job marked complete — it will show under “Ready to invoice”', 'success');
                nav('/');
              }}
            >
              ✓ Job done — invoice later
            </Button>
            <Button
              block
              onClick={async () => {
                await setJobStatus(session.jobId, 'on_hold');
                toast('Kept open — more visits or off-site work will add to the same invoice', 'success');
                nav('/');
              }}
            >
              ⏳ More work to come (keep job open)
            </Button>
            <Button block onClick={() => nav(`/calendar/new?clientId=${session.clientId}&jobId=${session.jobId}`)}>
              📅 Book a follow-up visit
            </Button>
          </div>
        )}
      </Sheet>
    </Page>
  );
}
