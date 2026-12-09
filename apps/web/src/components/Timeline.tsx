import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { formatDate, formatTime } from '@stt/core';
import type { TimelineItem } from '../services/history';
import { useMediaUrl } from '../services/media';
import { Chip, cx } from './ui';

const FILTERS: { id: TimelineItem['kind'] | 'all'; label: string }[] = [
  { id: 'all', label: 'Everything' },
  { id: 'visit', label: 'Visits' },
  { id: 'note', label: 'Notes' },
  { id: 'session', label: 'Time' },
  { id: 'invoice', label: 'Invoices' },
  { id: 'payment', label: 'Payments' },
  { id: 'photo', label: 'Photos' },
];

function Thumb({ id }: { id: string }) {
  const url = useMediaUrl(id, 'thumb');
  return url ? <img src={url} alt="" style={{ width: 64, height: 64, objectFit: 'cover', borderRadius: 8, marginTop: 4 }} /> : null;
}

export function Timeline({ items, onTab }: { items: TimelineItem[]; onTab?: (tab: string) => void }) {
  const nav = useNavigate();
  const [filter, setFilter] = useState<(typeof FILTERS)[number]['id']>('all');
  const [limit, setLimit] = useState(80);

  const groups = useMemo(() => {
    const rows = items.filter((i) => filter === 'all' || i.kind === filter).sort((a, b) => b.at.localeCompare(a.at)).slice(0, limit);
    const out: { day: string; items: TimelineItem[] }[] = [];
    for (const it of rows) {
      const day = formatDate(it.at);
      const last = out[out.length - 1];
      if (last && last.day === day) last.items.push(it);
      else out.push({ day, items: [it] });
    }
    return out;
  }, [items, filter, limit]);

  const open = (it: TimelineItem) => {
    if (!it.route) return;
    if (it.route.startsWith('?tab=')) onTab?.(it.route.slice(5));
    else nav(it.route);
  };

  return (
    <div className="stack">
      <div className="chips scroll">
        {FILTERS.map((f) => (
          <Chip key={f.id} active={filter === f.id} onClick={() => setFilter(f.id)}>
            {f.label}
          </Chip>
        ))}
      </div>
      {groups.length ? (
        <div className="timeline">
          {groups.map((g) => (
            <div key={g.day}>
              <div className="tl-day">{g.day}</div>
              {g.items.map((it) => (
                <div key={it.id} className={cx('tl-item', it.route && 'click')} onClick={() => open(it)}>
                  <span className="ic">{it.icon}</span>
                  <div className="row top">
                    <div className="grow pre">{it.title}</div>
                    <span className="tiny muted">{formatTime(it.at)}</span>
                  </div>
                  {it.detail ? <div className="tiny muted">{it.detail}</div> : null}
                  {it.mediaId ? <Thumb id={it.mediaId} /> : null}
                </div>
              ))}
            </div>
          ))}
        </div>
      ) : (
        <div className="empty small">Nothing here yet — history fills in automatically from your visits, notes and invoices.</div>
      )}
      {items.length > limit ? (
        <button className="btn ghost sm" onClick={() => setLimit(limit + 100)}>
          Show older
        </button>
      ) : null}
    </div>
  );
}
