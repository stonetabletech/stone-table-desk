import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { activeMinutes, clientName, formatDuration, type Job, type WorkSession } from '@stt/core';
import { Page } from '../../app/Page';
import { useAll, useClients } from '../../data/hooks';
import { Badge, Chip, Empty, type Tone } from '../../components/ui';

type Filter = 'active' | 'ready' | 'invoiced' | 'all';

export const JOB_TONE: Record<Job['status'], Tone> = {
  open: 'accent',
  scheduled: 'accent',
  in_progress: 'warning',
  on_hold: undefined,
  completed: 'serious',
  invoiced: 'good',
  cancelled: undefined,
};
export const JOB_LABEL: Record<Job['status'], string> = {
  open: 'Open',
  scheduled: 'Scheduled',
  in_progress: 'In progress',
  on_hold: 'More work to come',
  completed: 'Ready to invoice',
  invoiced: 'Invoiced',
  cancelled: 'Cancelled',
};

export function JobsPage() {
  const jobs = useAll<Job>('jobs');
  const sessions = useAll<WorkSession>('sessions');
  const clients = useClients();
  const nav = useNavigate();
  const [filter, setFilter] = useState<Filter>('active');
  const byClient = useMemo(() => new Map((clients ?? []).map((c) => [c.id, c])), [clients]);

  const unbilled = useMemo(() => {
    const m = new Map<string, number>();
    for (const s of sessions ?? []) if (!s.invoiceId && s.billable) m.set(s.jobId, (m.get(s.jobId) ?? 0) + activeMinutes(s.segments));
    return m;
  }, [sessions]);

  const list = (jobs ?? [])
    .filter((j) =>
      filter === 'all'
        ? true
        : filter === 'ready'
          ? j.status === 'completed' || (j.status !== 'invoiced' && j.status !== 'cancelled' && (unbilled.get(j.id) ?? 0) > 0)
          : filter === 'invoiced'
            ? j.status === 'invoiced'
            : ['open', 'scheduled', 'in_progress', 'on_hold'].includes(j.status),
    )
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

  return (
    <Page title="Jobs & projects" back>
      <div className="stack">
        <div className="chips">
          {(
            [
              ['active', 'Active'],
              ['ready', 'Unbilled work'],
              ['invoiced', 'Invoiced'],
              ['all', 'All'],
            ] as [Filter, string][]
          ).map(([id, l]) => (
            <Chip key={id} active={filter === id} onClick={() => setFilter(id)}>
              {l}
            </Chip>
          ))}
        </div>
        {list.length ? (
          <div className="list">
            {list.map((j) => {
              const mins = unbilled.get(j.id) ?? 0;
              return (
                <div key={j.id} className="item" onClick={() => nav(`/jobs/${j.id}`)}>
                  <div className="grow">
                    <div className="title ellipsis">{j.title}</div>
                    <div className="sub ellipsis">
                      {j.number} · {clientName(byClient.get(j.clientId))}
                      {mins > 0 ? ` · ${formatDuration(Math.round(mins))} unbilled` : ''}
                    </div>
                  </div>
                  <Badge tone={JOB_TONE[j.status]}>{JOB_LABEL[j.status]}</Badge>
                </div>
              );
            })}
          </div>
        ) : (
          <Empty icon="🧰" title="No jobs here" />
        )}
      </div>
    </Page>
  );
}
