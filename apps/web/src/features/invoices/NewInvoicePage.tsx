/** Pick the unbilled visits, off-site sessions and parts to bill — across one or many jobs — and draft the invoice. */
import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  activeMinutes,
  buildInvoiceLines,
  clientName,
  computeTotals,
  formatDate,
  formatDuration,
  formatTime,
  sessionBounds,
  type Job,
} from '@stt/core';
import { useLiveQuery } from 'dexie-react-hooks';
import { Page } from '../../app/Page';
import { useClient } from '../../data/hooks';
import { useSettings } from '../../data/settings';
import { createDraftInvoice, toSessionInput, unbilledForClient, unbilledSummary } from '../../services/invoicing';
import { ClientPicker } from '../../components/ClientPicker';
import { Button, Empty, money, Spinner } from '../../components/ui';
import { db } from '../../data/db';
import { toast } from '../../lib/events';

export function NewInvoicePage() {
  const [params] = useSearchParams();
  const [clientId, setClientId] = useState<string | undefined>(params.get('clientId') ?? undefined);
  const onlyJob = params.get('jobId');
  const client = useClient(clientId);
  const settings = useSettings();
  const nav = useNavigate();
  const [busy, setBusy] = useState(false);

  // re-query whenever sessions/materials/jobs change
  const unbilled = useLiveQuery(async () => {
    if (!clientId) return null;
    await db.sessions.count(); // subscribe
    const u = await unbilledForClient(clientId);
    // fixed-price jobs with no timed work still need billing
    const fixed = (await db.jobs.where('clientId').equals(clientId).toArray()).filter(
      (j) => !j.deletedAt && j.fixedPrice != null && !['invoiced', 'cancelled'].includes(j.status) && !u.jobs.some((x) => x.id === j.id),
    );
    return { ...u, jobs: [...u.jobs, ...fixed] };
  }, [clientId]);
  const summary = useLiveQuery(() => unbilledSummary(), []);

  const [selS, setSelS] = useState<Set<string>>(new Set());
  const [selM, setSelM] = useState<Set<string>>(new Set());
  const [selJ, setSelJ] = useState<Set<string>>(new Set());
  const [initialised, setInitialised] = useState(false);
  useEffect(() => {
    if (!unbilled || initialised) return;
    const inJob = (jobId: string) => !onlyJob || jobId === onlyJob;
    setSelS(new Set(unbilled.sessions.filter((s) => inJob(s.jobId)).map((s) => s.id)));
    setSelM(new Set(unbilled.materials.filter((m) => inJob(m.jobId)).map((m) => m.id)));
    setSelJ(new Set(unbilled.jobs.filter((j) => j.fixedPrice != null && inJob(j.id)).map((j) => j.id)));
    setInitialised(true);
  }, [unbilled, initialised, onlyJob]);

  const preview = useMemo(() => {
    if (!unbilled) return null;
    const jobById = new Map(unbilled.jobs.map((j) => [j.id, j]));
    const sessions = unbilled.sessions.filter((s) => selS.has(s.id));
    const materials = unbilled.materials.filter((m) => selM.has(m.id));
    const jobIds = new Set([...selJ, ...sessions.map((s) => s.jobId), ...materials.map((m) => m.jobId)]);
    const fixedPriceJobs = unbilled.jobs
      .filter((j) => jobIds.has(j.id) && j.fixedPrice != null)
      .map((j) => ({ jobId: j.id, title: `${j.title} (${j.number})`, price: j.fixedPrice!, sessionIds: sessions.filter((s) => s.jobId === j.id).map((s) => s.id) }));
    const { lines } = buildInvoiceLines({
      card: settings.rateCard,
      overrides: client?.rates,
      sessions: sessions.map((s) => toSessionInput(s, jobById.get(s.jobId))),
      materials,
      fixedPriceJobs,
    });
    return { lines, totals: computeTotals(lines, settings.rateCard.vat) };
  }, [unbilled, selS, selM, selJ, settings.rateCard, client?.rates]);

  if (!clientId) {
    const withWork = new Set((summary ?? []).map((s) => s.clientId));
    return (
      <Page title="New invoice — for whom?" back>
        <div className="stack">
          {withWork.size ? <div className="tiny muted">{withWork.size} client(s) have unbilled work.</div> : null}
          <ClientPicker allowCreate={false} onPick={(c) => setClientId(c.id)} />
        </div>
      </Page>
    );
  }
  if (!unbilled || !client) return <Page title="New invoice" back><Spinner /></Page>;

  const toggle = (set: Set<string>, setter: (s: Set<string>) => void, id: string) => {
    const n = new Set(set);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    setter(n);
  };

  const byJob = new Map<string, Job | undefined>();
  for (const s of unbilled.sessions) byJob.set(s.jobId, unbilled.jobs.find((j) => j.id === s.jobId));
  for (const m of unbilled.materials) byJob.set(m.jobId, unbilled.jobs.find((j) => j.id === m.jobId));
  for (const j of unbilled.jobs) byJob.set(j.id, j);

  const nothing = !unbilled.sessions.length && !unbilled.materials.length && !unbilled.jobs.length;

  return (
    <Page title={`Invoice ${clientName(client)}`} back>
      <div className="stack">
        {nothing ? (
          <Empty icon="✅" title="Nothing to bill">
            All of {clientName(client)}'s recorded work has been invoiced. Finished visits appear here automatically.
          </Empty>
        ) : (
          [...byJob.entries()].map(([jobId, job]) => {
            const sessions = unbilled.sessions.filter((s) => s.jobId === jobId).sort((a, b) => sessionBounds(a.segments).start.getTime() - sessionBounds(b.segments).start.getTime());
            const materials = unbilled.materials.filter((m) => m.jobId === jobId);
            return (
              <div key={jobId} className="card stack-sm">
                <div className="row between">
                  <div className="bold">
                    {job?.number} {job?.title}
                  </div>
                  {job ? <span className="tiny muted">{job.status.replace('_', ' ')}</span> : null}
                </div>
                {job?.fixedPrice != null ? (
                  <label className="check">
                    <input type="checkbox" checked={selJ.has(jobId)} onChange={() => toggle(selJ, setSelJ, jobId)} />
                    <span>Fixed price {money(job.fixedPrice)}</span>
                  </label>
                ) : null}
                {sessions.map((s) => {
                  const b = sessionBounds(s.segments);
                  return (
                    <label key={s.id} className="check">
                      <input type="checkbox" checked={selS.has(s.id)} onChange={() => toggle(selS, setSelS, s.id)} />
                      <span>
                        {s.kind === 'offsite' ? '🏠' : '🚗'} {formatDate(b.start)} {formatTime(b.start)}–{formatTime(b.end)} · {formatDuration(Math.round(activeMinutes(s.segments)))}
                        {s.emergency ? ' · 🚨' : ''}
                      </span>
                    </label>
                  );
                })}
                {materials.map((m) => (
                  <label key={m.id} className="check">
                    <input type="checkbox" checked={selM.has(m.id)} onChange={() => toggle(selM, setSelM, m.id)} />
                    <span>
                      🔌 {m.qty} × {m.description} · {money(Math.round(m.qty * m.unitPrice))}
                    </span>
                  </label>
                ))}
              </div>
            );
          })
        )}

        {preview && preview.lines.length ? (
          <div className="card">
            <table className="table">
              <tbody>
                {preview.lines.map((l) => (
                  <tr key={l.id}>
                    <td>
                      {l.description}
                      {l.detail ? <div className="tiny muted">{l.detail}</div> : null}
                    </td>
                    <td className="num">{money(l.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="totals mt">
              {preview.totals.vat ? (
                <>
                  <div className="row">
                    <span>Subtotal</span>
                    <span>{money(preview.totals.subtotal)}</span>
                  </div>
                  <div className="row">
                    <span>VAT {Math.round(preview.totals.vatRate * 100)}%</span>
                    <span>{money(preview.totals.vat)}</span>
                  </div>
                </>
              ) : null}
              <div className="row grand">
                <span>Total</span>
                <span>{money(preview.totals.total)}</span>
              </div>
            </div>
          </div>
        ) : null}

        <Button
          variant="primary"
          size="lg"
          block
          busy={busy}
          disabled={!selS.size && !selM.size && !selJ.size}
          onClick={async () => {
            setBusy(true);
            try {
              const inv = await createDraftInvoice({ clientId: client.id, sessionIds: [...selS], materialIds: [...selM], jobIds: [...selJ] });
              nav(`/invoices/${inv.id}`, { replace: true });
            } catch (e) {
              toast(e instanceof Error ? e.message : 'Could not create invoice', 'error');
            } finally {
              setBusy(false);
            }
          }}
        >
          Create draft invoice
        </Button>
        <div className="tiny muted center">You can still edit lines before issuing. The invoice number is assigned when you issue it.</div>
      </div>
    </Page>
  );
}
