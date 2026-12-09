import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { clientName, formatTime, isSameDay, referTo, type SessionKind } from '@stt/core';
import { Page } from '../../app/Page';
import { useActiveSession, useClient, useClientAppointments, useClientJobs } from '../../data/hooks';
import { startSession } from '../../services/work';
import { ClientPicker } from '../../components/ClientPicker';
import { Button, Check, Chip, Field, Input } from '../../components/ui';

/** Pick client → job (or today's appointment) → timer starts. */
export function StartWorkPage() {
  const [params] = useSearchParams();
  const nav = useNavigate();
  const [kind, setKind] = useState<SessionKind>((params.get('kind') as SessionKind) || 'onsite');
  const [clientId, setClientId] = useState<string | undefined>(params.get('clientId') ?? undefined);
  const client = useClient(clientId);
  const jobs = useClientJobs(clientId) ?? [];
  const appts = useClientAppointments(clientId) ?? [];
  const active = useActiveSession();
  const [jobId, setJobId] = useState<string>(params.get('jobId') ?? '');
  const [jobTitle, setJobTitle] = useState('');
  const [emergency, setEmergency] = useState(false);
  const [busy, setBusy] = useState(false);

  const openJobs = jobs.filter((j) => ['open', 'scheduled', 'in_progress', 'on_hold'].includes(j.status)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const todays = appts.filter((a) => isSameDay(a.start, new Date()) && ['scheduled', 'confirmed'].includes(a.status));

  const go = async (appointmentId?: string) => {
    if (!client) return;
    setBusy(true);
    try {
      const s = await startSession({ clientId: client.id, kind, jobId: jobId || null, jobTitle: jobTitle.trim() || undefined, appointmentId: appointmentId ?? null, emergency });
      nav(`/field/${s.id}`, { replace: true });
    } finally {
      setBusy(false);
    }
  };

  const title = kind === 'offsite' ? 'Off-site work timer' : 'Start visit timer';

  if (!client)
    return (
      <Page title={`${title} — which client?`} back>
        <ClientPicker onPick={(c) => setClientId(c.id)} />
      </Page>
    );

  return (
    <Page title={title} back>
      <div className="stack">
        <div className="card">
          <div className="bold">{clientName(client)}</div>
          <div className="tiny muted">“{referTo(client)}”</div>
        </div>
        {active ? <div className="callout small">The timer for another session is running — it will be paused.</div> : null}
        <div className="chips">
          <Chip active={kind === 'onsite'} onClick={() => setKind('onsite')}>
            🚗 At the client (on-site)
          </Chip>
          <Chip active={kind === 'offsite'} onClick={() => setKind('offsite')}>
            🏠 From home / workshop (off-site)
          </Chip>
        </div>

        {kind === 'onsite' && todays.length ? (
          <div className="stack-sm">
            <div className="label">Today's appointment</div>
            {todays.map((a) => (
              <Button key={a.id} variant="primary" block busy={busy} onClick={() => go(a.id)}>
                ▶ {formatTime(a.start)} {a.title}
              </Button>
            ))}
            <div className="tiny muted center">— or start without an appointment —</div>
          </div>
        ) : null}

        <div className="label">Which job is this for?</div>
        <div className="list">
          {openJobs.map((j) => (
            <label key={j.id} className="item">
              <input type="radio" name="job" checked={jobId === j.id} onChange={() => setJobId(j.id)} />
              <div className="grow">
                <div className="title">{j.title}</div>
                <div className="sub">
                  {j.number} · {j.status.replace('_', ' ')}
                </div>
              </div>
            </label>
          ))}
          <label className="item">
            <input type="radio" name="job" checked={!jobId} onChange={() => setJobId('')} />
            <div className="grow">
              <div className="title">New job</div>
            </div>
          </label>
        </div>
        {!jobId ? (
          <Field label="New job title">
            <Input value={jobTitle} onChange={(e) => setJobTitle(e.target.value)} placeholder={kind === 'offsite' ? 'e.g. Restore photos from old drive' : 'e.g. Wi-Fi dropping in bedroom'} />
          </Field>
        ) : null}
        {kind === 'onsite' ? <Check checked={emergency} onChange={setEmergency} label="🚨 Emergency call-out" /> : null}
        <Button variant="primary" size="lg" block busy={busy} onClick={() => go()}>
          ▶ Start timer now
        </Button>
      </div>
    </Page>
  );
}
