import { useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  activeMinutes,
  chargeSessions,
  clientName,
  formatDate,
  formatDuration,
  formatTime,
  sessionBounds,
  type Job,
  type Material,
  type WorkSession,
} from '@stt/core';
import { Page } from '../../app/Page';
import { useClient, useJobAppointments, useJobMaterials, useJobMedia, useJobNotes, useJobSessions, useRecord } from '../../data/hooks';
import { useSettings } from '../../data/settings';
import { jobsRepo } from '../../data/repos';
import { addNote, setJobStatus, startSession } from '../../services/work';
import { toSessionInput } from '../../services/invoicing';
import { AddPhotos, Gallery } from '../../components/Gallery';
import { DictationArea } from '../../components/MicInput';
import { Badge, Button, Check, Empty, Field, Input, money, MoneyInput, Section, Select, TextArea } from '../../components/ui';
import { toast } from '../../lib/events';
import { JOB_LABEL, JOB_TONE } from './JobsPage';
import { ManualTimeSheet, MaterialSheet, SegmentsSheet } from './WorkSheets';

export function JobPage() {
  const { id } = useParams();
  const job = useRecord<Job>('jobs', id);
  const client = useClient(job?.clientId);
  const sessions = useJobSessions(id) ?? [];
  const appts = useJobAppointments(id) ?? [];
  const notes = useJobNotes(id) ?? [];
  const materials = useJobMaterials(id) ?? [];
  const media = useJobMedia(id) ?? [];
  const settings = useSettings();
  const nav = useNavigate();
  const [note, setNote] = useState('');
  const [manual, setManual] = useState(false);
  const [editSeg, setEditSeg] = useState<WorkSession | null>(null);
  const [mat, setMat] = useState<{ m: Material | null } | null>(null);
  const [editing, setEditing] = useState(false);

  const unbilled = useMemo(() => sessions.filter((s) => !s.invoiceId && s.billable && s.state === 'stopped'), [sessions]);
  const preview = useMemo(() => {
    if (!job) return null;
    return chargeSessions(
      unbilled.map((s) => toSessionInput(s, job)),
      settings.rateCard,
      client?.rates,
    );
  }, [unbilled, job, settings.rateCard, client?.rates]);

  if (job === undefined) return <Page title="" back>{null}</Page>;
  if (!job) return <Page title="Job not found" back="/jobs"><Empty title="This job was deleted" /></Page>;

  const unbilledMaterials = materials.filter((m) => !m.invoiceId);
  const labour = preview?.lines.reduce((s, l) => s + l.amount, 0) ?? 0;
  const parts = unbilledMaterials.reduce((s, m) => s + Math.round(m.qty * m.unitPrice), 0);
  const onsiteMin = sessions.filter((s) => s.kind === 'onsite').reduce((s, x) => s + activeMinutes(x.segments), 0);
  const offsiteMin = sessions.filter((s) => s.kind === 'offsite').reduce((s, x) => s + activeMinutes(x.segments), 0);
  const timeline = [...sessions].sort((a, b) => sessionBounds(b.segments).start.getTime() - sessionBounds(a.segments).start.getTime());

  const start = async (kind: 'onsite' | 'offsite') => {
    const s = await startSession({ clientId: job.clientId, jobId: job.id, kind });
    nav(`/field/${s.id}`);
  };

  return (
    <Page title={`${job.number} ${job.title}`} back>
      <div className="stack">
        <div className="card stack-sm">
          <div className="row between">
            <a href={`#/clients/${job.clientId}`} className="bold">
              👤 {clientName(client)}
            </a>
            <Badge tone={JOB_TONE[job.status]}>{JOB_LABEL[job.status]}</Badge>
          </div>
          {job.description ? <div className="small pre">{job.description}</div> : null}
          <div className="row wrap small muted">
            <span>🚗 {formatDuration(Math.round(onsiteMin))} on-site</span>
            <span>🏠 {formatDuration(Math.round(offsiteMin))} off-site</span>
            <span>{appts.length} visit{appts.length === 1 ? '' : 's'}</span>
          </div>
          <Button size="sm" variant="ghost" onClick={() => setEditing(!editing)}>
            {editing ? 'Done' : '⚙️ Job settings'}
          </Button>
          {editing ? <JobSettings job={job} /> : null}
        </div>

        <div className="kpis">
          <div className="kpi">
            <div className="k-label">Unbilled time</div>
            <div className="k-value">{money(job.fixedPrice ?? labour)}</div>
            <div className="k-sub">{job.fixedPrice ? 'fixed price' : `${unbilled.length} session${unbilled.length === 1 ? '' : 's'}`}</div>
          </div>
          <div className="kpi">
            <div className="k-label">Unbilled parts</div>
            <div className="k-value">{money(parts)}</div>
            <div className="k-sub">{unbilledMaterials.length} item{unbilledMaterials.length === 1 ? '' : 's'}</div>
          </div>
        </div>

        <div className="row wrap">
          <Button variant="primary" className="grow" onClick={() => nav(`/invoices/new?clientId=${job.clientId}&jobId=${job.id}`)} disabled={!unbilled.length && !unbilledMaterials.length && !job.fixedPrice}>
            🧾 Invoice this job
          </Button>
          {job.status !== 'completed' && job.status !== 'invoiced' ? (
            <Button
              onClick={async () => {
                await setJobStatus(job.id, 'completed');
                toast('Marked complete — ready to invoice', 'success');
              }}
            >
              ✓ Mark complete
            </Button>
          ) : null}
        </div>
        <div className="row wrap">
          <Button className="grow" onClick={() => start('onsite')}>
            ⏱ Start on-site timer
          </Button>
          <Button className="grow" onClick={() => start('offsite')}>
            🏠 Start off-site timer
          </Button>
          <Button className="grow" onClick={() => setManual(true)}>
            ✏️ Add time manually
          </Button>
          <Button className="grow" onClick={() => nav(`/calendar/new?clientId=${job.clientId}&jobId=${job.id}`)}>
            📅 Book visit
          </Button>
        </div>

        <Section title="Time">
          {timeline.length ? (
            <div className="list">
              {timeline.map((s) => {
                const b = sessionBounds(s.segments);
                const charge = preview?.charges.find((c) => c.sessionId === s.id);
                return (
                  <div key={s.id} className="item" onClick={() => (s.state === 'stopped' ? setEditSeg(s) : nav(`/field/${s.id}`))}>
                    <span>{s.kind === 'offsite' ? '🏠' : '🚗'}</span>
                    <div className="grow">
                      <div className="title">
                        {formatDate(b.start)} · {formatTime(b.start)}–{s.state === 'stopped' ? formatTime(b.end) : 'now'}
                      </div>
                      <div className="sub">
                        {formatDuration(Math.round(activeMinutes(s.segments)))} actual
                        {charge ? ` → ${formatDuration(charge.billedMinutes)} billed` : ''}
                        {s.segments.length > 1 ? ` · ${s.segments.length - 1} pause${s.segments.length > 2 ? 's' : ''}` : ''}
                        {s.emergency ? ' · 🚨' : ''}
                        {!s.billable ? ' · not billable' : ''}
                      </div>
                    </div>
                    {s.invoiceId ? <Badge tone="good">invoiced</Badge> : s.state !== 'stopped' ? <Badge tone="warning">{s.state}</Badge> : null}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="empty small">No time recorded yet</div>
          )}
          {settings.rateCard.offsiteRounding === 'per_invoice' && offsiteMin > 0 ? (
            <div className="tiny muted mt">Off-site time is added up across the whole invoice and rounded once.</div>
          ) : null}
        </Section>

        <Section title="Work log">
          <div className="stack-sm">
            <DictationArea value={note} onChange={setNote} rows={2} placeholder="Add a note to this job…" />
            <Button
              disabled={!note.trim()}
              onClick={async () => {
                await addNote({ clientId: job.clientId, jobId: job.id, text: note.trim(), kind: 'task', billable: true });
                setNote('');
              }}
            >
              Add note
            </Button>
          </div>
          {notes.length ? (
            <div className="card mt">
              {[...notes]
                .sort((a, b) => b.at.localeCompare(a.at))
                .map((n) => (
                  <div key={n.id} className="log-item">
                    <span className="t">{formatDate(n.at, false).replace(/^\w+ /, '')}</span>
                    <span className="grow small pre">{n.text}</span>
                    {n.billable ? <span className="tiny muted">on invoice</span> : null}
                  </div>
                ))}
            </div>
          ) : null}
        </Section>

        <Section
          title="Parts & materials"
          right={
            <Button size="sm" onClick={() => setMat({ m: null })}>
              + Add
            </Button>
          }
        >
          {materials.length ? (
            <div className="list">
              {materials.map((m) => (
                <div key={m.id} className="item" onClick={() => setMat({ m })}>
                  <div className="grow">
                    <div className="title">{m.description}</div>
                    <div className="sub">
                      {m.qty} × {money(m.unitPrice)}
                      {m.unitCost ? ` (cost ${money(m.unitCost)})` : ''}
                    </div>
                  </div>
                  <div className="bold">{money(Math.round(m.qty * m.unitPrice))}</div>
                  {m.invoiceId ? <Badge tone="good">invoiced</Badge> : null}
                </div>
              ))}
            </div>
          ) : (
            <div className="empty small">No parts</div>
          )}
        </Section>

        <Section title="Photos">
          <div className="stack">
            <AddPhotos clientId={job.clientId} jobId={job.id} />
            <Gallery items={media} />
          </div>
        </Section>
      </div>

      <ManualTimeSheet open={manual} onClose={() => setManual(false)} clientId={job.clientId} jobId={job.id} />
      {editSeg ? <SegmentsSheet open onClose={() => setEditSeg(null)} session={editSeg} /> : null}
      <MaterialSheet open={!!mat} onClose={() => setMat(null)} clientId={job.clientId} jobId={job.id} material={mat?.m} />
    </Page>
  );
}

function JobSettings({ job }: { job: Job }) {
  const [title, setTitle] = useState(job.title);
  const [description, setDescription] = useState(job.description ?? '');
  const save = (changes: Partial<Job>) => jobsRepo.patch(job.id, changes);
  return (
    <div className="stack">
      <Field label="Title">
        <Input value={title} onChange={(e) => setTitle(e.target.value)} onBlur={() => title.trim() && title !== job.title && save({ title: title.trim() })} />
      </Field>
      <Field label="Description">
        <TextArea rows={2} value={description} onChange={(e) => setDescription(e.target.value)} onBlur={() => description !== (job.description ?? '') && save({ description })} />
      </Field>
      <Field label="Status">
        <Select value={job.status} onChange={(e) => setJobStatus(job.id, e.target.value as Job['status'])}>
          {(Object.keys(JOB_LABEL) as Job['status'][]).map((s) => (
            <option key={s} value={s}>
              {JOB_LABEL[s]}
            </option>
          ))}
        </Select>
      </Field>
      <Check checked={!!job.waiveCallout} onChange={(v) => save({ waiveCallout: v })} label="No call-out fee for this job" hint="e.g. warranty follow-up" />
      <Field label="Fixed price (optional)" hint="Replaces time-based charges on the invoice">
        <MoneyInput value={job.fixedPrice} onChange={(v) => save({ fixedPrice: v })} placeholder="time-based" />
      </Field>
      <Button
        variant="danger"
        size="sm"
        onClick={async () => {
          if (!confirm('Delete this job? Its time sessions stay in the client history.')) return;
          await jobsRepo.remove(job.id);
          history.back();
        }}
      >
        Delete job
      </Button>
    </div>
  );
}
