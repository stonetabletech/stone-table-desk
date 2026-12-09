import { useMemo, useState } from 'react';
import { clientName, formatAddress, initials, referTo, TITLES, type Client } from '@stt/core';
import { useClients } from '../data/hooks';
import { clientSearchText, quickCreateClient } from '../services/clients';
import { Button, Field, Input, Select } from './ui';
import { MicButton } from './MicInput';

/** Pick an existing client, or create one on the spot (just a name and number). */
export function ClientPicker({ onPick, allowCreate = true }: { onPick: (c: Client) => void; allowCreate?: boolean }) {
  const clients = useClients();
  const [q, setQ] = useState('');
  const [creating, setCreating] = useState(false);
  const [draft, setDraft] = useState({ title: '', firstName: '', lastName: '', phone: '', complex: '', street: '', suburb: '' });
  const [busy, setBusy] = useState(false);

  const list = useMemo(() => {
    const all = (clients ?? []).filter((c) => c.status !== 'inactive');
    const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
    const hits = terms.length ? all.filter((c) => { const t = clientSearchText(c); return terms.every((w) => t.includes(w)); }) : all;
    return hits.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 40);
  }, [clients, q]);

  if (creating) {
    const set = (k: keyof typeof draft) => (e: { target: { value: string } }) => setDraft({ ...draft, [k]: e.target.value });
    return (
      <div className="stack">
        <div className="grid2">
          <Field label="Title">
            <Select value={draft.title} onChange={set('title')}>
              <option value="">—</option>
              {TITLES.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </Select>
          </Field>
          <Field label="Mobile">
            <Input type="tel" inputMode="tel" value={draft.phone} onChange={set('phone')} />
          </Field>
        </div>
        <div className="grid2">
          <Field label="First name">
            <Input value={draft.firstName} onChange={set('firstName')} autoFocus />
          </Field>
          <Field label="Surname">
            <Input value={draft.lastName} onChange={set('lastName')} />
          </Field>
        </div>
        <div className="grid2">
          <Field label="Estate / complex & unit">
            <Input value={draft.complex} onChange={set('complex')} placeholder="e.g. Amber Valley, Unit 14" />
          </Field>
          <Field label="Suburb">
            <Input value={draft.suburb} onChange={set('suburb')} />
          </Field>
        </div>
        <Field label="Street address">
          <Input value={draft.street} onChange={set('street')} />
        </Field>
        <div className="row">
          <Button variant="ghost" onClick={() => setCreating(false)}>
            Back
          </Button>
          <Button
            variant="primary"
            className="grow"
            busy={busy}
            disabled={!draft.firstName.trim()}
            onClick={async () => {
              setBusy(true);
              try {
                onPick(await quickCreateClient(draft));
              } finally {
                setBusy(false);
              }
            }}
          >
            Create client & continue
          </Button>
        </div>
        <div className="tiny muted">You can add everything else (spouse, map pin, ID, birthday…) later.</div>
      </div>
    );
  }

  return (
    <div className="stack">
      <div className="searchbar">
        <input placeholder="Search name, phone, estate…" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
        <MicButton continuous={false} onText={(t) => setQ(t)} />
      </div>
      {allowCreate ? (
        <Button
          onClick={() => {
            const parts = q.trim().split(/\s+/);
            setDraft({ ...draft, firstName: parts[0] ?? '', lastName: parts.slice(1).join(' ') });
            setCreating(true);
          }}
        >
          ➕ New client{q ? ` “${q}”` : ''}
        </Button>
      ) : null}
      <div className="list">
        {list.map((c) => (
          <div key={c.id} className="item" onClick={() => onPick(c)}>
            <div className="avatar">{initials(clientName(c))}</div>
            <div className="grow">
              <div className="title ellipsis">{clientName(c)}</div>
              <div className="sub ellipsis">
                “{referTo(c)}” · {formatAddress(c.physicalAddress) || 'no address'}
              </div>
            </div>
          </div>
        ))}
        {!list.length ? <div className="empty small">No matching clients</div> : null}
      </div>
    </div>
  );
}
