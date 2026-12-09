/** Small sheets shared by field mode and the job page: parts, reminders, time corrections, manual time. */
import { useEffect, useState } from 'react';
import { addDays, addMinutes, formatDuration, minutesBetween, toLocalInput, type Material, type Reminder, type SessionKind, type TimeSegment, type WorkSession } from '@stt/core';
import { materialsRepo, remindersRepo } from '../../data/repos';
import { addManualSession, updateSegments } from '../../services/work';
import { Button, Check, Chip, Field, Input, MoneyInput, Sheet } from '../../components/ui';
import { toast } from '../../lib/events';

export function MaterialSheet({ open, onClose, clientId, jobId, material }: { open: boolean; onClose: () => void; clientId: string; jobId: string; material?: Material | null }) {
  const [description, setDescription] = useState('');
  const [qty, setQty] = useState('1');
  const [unitPrice, setUnitPrice] = useState<number | null>(null);
  const [unitCost, setUnitCost] = useState<number | null>(null);
  const [supplier, setSupplier] = useState('');
  useEffect(() => {
    if (!open) return;
    setDescription(material?.description ?? '');
    setQty(String(material?.qty ?? 1));
    setUnitPrice(material?.unitPrice ?? null);
    setUnitCost(material?.unitCost ?? null);
    setSupplier(material?.supplier ?? '');
  }, [open, material]);
  return (
    <Sheet open={open} onClose={onClose} title={material ? 'Edit part' : 'Add part / material'}>
      <div className="stack">
        <Field label="What">
          <Input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="8 GB DDR4 SO-DIMM, 2 m HDMI cable…" autoFocus />
        </Field>
        <div className="grid3">
          <Field label="Qty">
            <Input inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} />
          </Field>
          <Field label="Price each (charge)">
            <MoneyInput value={unitPrice} onChange={setUnitPrice} />
          </Field>
          <Field label="Cost each (you paid)">
            <MoneyInput value={unitCost} onChange={setUnitCost} />
          </Field>
        </div>
        <Field label="Supplier">
          <Input value={supplier} onChange={(e) => setSupplier(e.target.value)} />
        </Field>
        <div className="row">
          {material ? (
            <Button
              variant="danger"
              disabled={!!material.invoiceId}
              onClick={async () => {
                await materialsRepo.remove(material.id);
                onClose();
              }}
            >
              Delete
            </Button>
          ) : null}
          <Button
            variant="primary"
            className="grow"
            disabled={!description.trim() || unitPrice === null}
            onClick={async () => {
              await materialsRepo.save({
                ...(material ?? {}),
                clientId,
                jobId,
                description: description.trim(),
                qty: Number(qty.replace(',', '.')) || 1,
                unitPrice: unitPrice ?? 0,
                unitCost,
                supplier,
                invoiceId: material?.invoiceId ?? null,
              } as Material);
              toast('Part saved — it will go on the invoice', 'success');
              onClose();
            }}
          >
            Save
          </Button>
        </div>
      </div>
    </Sheet>
  );
}

export function ReminderSheet({ open, onClose, clientId, jobId, defaultTitle }: { open: boolean; onClose: () => void; clientId?: string | null; jobId?: string | null; defaultTitle?: string }) {
  const [title, setTitle] = useState('');
  const [due, setDue] = useState(() => addDays(new Date(), 7));
  useEffect(() => {
    if (open) {
      setTitle(defaultTitle ?? '');
      const d = addDays(new Date(), 7);
      d.setHours(9, 0, 0, 0);
      setDue(d);
    }
  }, [open, defaultTitle]);
  const preset = (days: number) => {
    const d = addDays(new Date(), days);
    d.setHours(9, 0, 0, 0);
    setDue(d);
  };
  return (
    <Sheet open={open} onClose={onClose} title="Follow-up reminder">
      <div className="stack">
        <Field label="Remind me to…">
          <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Check the backup ran, phone about new printer…" autoFocus />
        </Field>
        <div className="chips">
          {[
            [1, 'Tomorrow'],
            [3, '3 days'],
            [7, '1 week'],
            [14, '2 weeks'],
            [30, '1 month'],
            [90, '3 months'],
          ].map(([d, l]) => (
            <Chip key={d} onClick={() => preset(d as number)}>
              {l}
            </Chip>
          ))}
        </div>
        <Input type="datetime-local" value={toLocalInput(due)} onChange={(e) => e.target.value && setDue(new Date(e.target.value))} />
        <Button
          variant="primary"
          disabled={!title.trim()}
          onClick={async () => {
            await remindersRepo.save({ clientId: clientId ?? null, jobId: jobId ?? null, title: title.trim(), dueAt: due.toISOString(), done: false } as Reminder);
            toast('Reminder set', 'success');
            onClose();
          }}
        >
          Save reminder
        </Button>
      </div>
    </Sheet>
  );
}

/** Fix the timer after the fact (forgot to stop it, started late…). */
export function SegmentsSheet({ open, onClose, session }: { open: boolean; onClose: () => void; session: WorkSession }) {
  const [segs, setSegs] = useState<TimeSegment[]>(session.segments);
  useEffect(() => {
    if (open) setSegs(session.segments);
  }, [open, session.segments]);
  const total = segs.reduce((s, x) => s + (x.end ? Math.max(0, minutesBetween(x.start, x.end)) : 0), 0);
  return (
    <Sheet open={open} onClose={onClose} title="Correct the times">
      <div className="stack">
        <div className="tiny muted">Each row is one stretch of work; pauses are the gaps between rows.</div>
        {segs.map((s, i) => (
          <div key={i} className="row wrap">
            <Input type="datetime-local" value={toLocalInput(s.start)} onChange={(e) => e.target.value && setSegs(segs.map((x, j) => (j === i ? { ...x, start: new Date(e.target.value).toISOString() } : x)))} style={{ flex: 1, minWidth: 170 }} />
            <span>→</span>
            {s.end ? (
              <Input type="datetime-local" value={toLocalInput(s.end)} onChange={(e) => e.target.value && setSegs(segs.map((x, j) => (j === i ? { ...x, end: new Date(e.target.value).toISOString() } : x)))} style={{ flex: 1, minWidth: 170 }} />
            ) : (
              <span className="badge">running</span>
            )}
            {segs.length > 1 ? (
              <Button size="sm" variant="ghost" onClick={() => setSegs(segs.filter((_, j) => j !== i))} aria-label="Remove">
                ✕
              </Button>
            ) : null}
          </div>
        ))}
        <div className="small">Worked: {formatDuration(Math.round(total))}</div>
        <Button
          variant="primary"
          onClick={async () => {
            if (segs.some((s) => s.end && s.end <= s.start)) return toast('An end time is before its start time', 'error');
            await updateSegments(session.id, segs);
            toast('Times updated', 'success');
            onClose();
          }}
        >
          Save times
        </Button>
      </div>
    </Sheet>
  );
}

/** Log time worked without the timer. */
export function ManualTimeSheet({ open, onClose, clientId, jobId, defaultKind = 'offsite' }: { open: boolean; onClose: () => void; clientId: string; jobId: string; defaultKind?: SessionKind }) {
  const [kind, setKind] = useState<SessionKind>(defaultKind);
  const [start, setStart] = useState(() => addMinutes(new Date(), -60));
  const [minutes, setMinutes] = useState(60);
  const [emergency, setEmergency] = useState(false);
  return (
    <Sheet open={open} onClose={onClose} title="Add time manually">
      <div className="stack">
        <div className="chips">
          <Chip active={kind === 'onsite'} onClick={() => setKind('onsite')}>
            🚗 On-site visit
          </Chip>
          <Chip active={kind === 'offsite'} onClick={() => setKind('offsite')}>
            🏠 Off-site / home
          </Chip>
        </div>
        <Field label="Started">
          <Input type="datetime-local" value={toLocalInput(start)} onChange={(e) => e.target.value && setStart(new Date(e.target.value))} />
        </Field>
        <div className="chips">
          {[15, 30, 45, 60, 90, 120, 180, 240].map((m) => (
            <Chip key={m} active={minutes === m} onClick={() => setMinutes(m)}>
              {formatDuration(m)}
            </Chip>
          ))}
        </div>
        <Field label="Or minutes worked">
          <Input inputMode="numeric" value={minutes} onChange={(e) => setMinutes(Number(e.target.value) || 0)} />
        </Field>
        {kind === 'onsite' ? <Check checked={emergency} onChange={setEmergency} label="Emergency" /> : null}
        <Button
          variant="primary"
          disabled={minutes <= 0}
          onClick={async () => {
            await addManualSession({ clientId, jobId, kind, start, end: addMinutes(start, minutes), emergency });
            toast(`Added ${formatDuration(minutes)}`, 'success');
            onClose();
          }}
        >
          Add {formatDuration(minutes)}
        </Button>
      </div>
    </Sheet>
  );
}
