import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { clientBalance, clientName, formatAddress, initials, referTo, type Invoice, type Payment } from '@stt/core';
import { Page } from '../../app/Page';
import { useAll, useClients } from '../../data/hooks';
import { clientSearchText } from '../../services/clients';
import { Badge, Button, Chip, Empty, money } from '../../components/ui';
import { MicButton } from '../../components/MicInput';

type Filter = 'active' | 'lead' | 'inactive' | 'owing' | 'all';

export function ClientsPage() {
  const clients = useClients();
  const invoices = useAll<Invoice>('invoices');
  const payments = useAll<Payment>('payments');
  const nav = useNavigate();
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<Filter>('active');
  const [sort, setSort] = useState<'recent' | 'az'>('az');

  const balances = useMemo(() => {
    const m = new Map<string, number>();
    const byClient = new Map<string, { inv: Invoice[]; pay: Payment[] }>();
    for (const i of invoices ?? []) {
      const e = byClient.get(i.clientId) ?? { inv: [], pay: [] };
      e.inv.push(i);
      byClient.set(i.clientId, e);
    }
    for (const p of payments ?? []) {
      const e = byClient.get(p.clientId) ?? { inv: [], pay: [] };
      e.pay.push(p);
      byClient.set(p.clientId, e);
    }
    byClient.forEach((v, k) => m.set(k, clientBalance(v.inv, v.pay)));
    return m;
  }, [invoices, payments]);

  const list = useMemo(() => {
    const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
    let rows = (clients ?? []).filter((c) => {
      if (filter === 'owing') return (balances.get(c.id) ?? 0) > 0;
      if (filter === 'all') return true;
      return (c.status ?? 'active') === filter;
    });
    if (terms.length) rows = rows.filter((c) => { const t = clientSearchText(c); return terms.every((w) => t.includes(w)); });
    return rows.sort((a, b) => (sort === 'az' ? clientName(a).localeCompare(clientName(b)) : b.updatedAt.localeCompare(a.updatedAt)));
  }, [clients, q, filter, sort, balances]);

  return (
    <Page
      title={`Clients${clients ? ` (${clients.length})` : ''}`}
      actions={
        <Button size="sm" variant="primary" onClick={() => nav('/clients/new')}>
          + New
        </Button>
      }
    >
      <div className="stack">
        <div className="searchbar">
          <input placeholder="Name, phone, estate, street, ID…" value={q} onChange={(e) => setQ(e.target.value)} />
          <MicButton continuous={false} onText={setQ} />
        </div>
        <div className="row wrap">
          <div className="chips grow">
            {(
              [
                ['active', 'Active'],
                ['lead', 'Leads'],
                ['owing', 'Owe money'],
                ['inactive', 'Inactive'],
                ['all', 'All'],
              ] as [Filter, string][]
            ).map(([id, label]) => (
              <Chip key={id} active={filter === id} onClick={() => setFilter(id)}>
                {label}
              </Chip>
            ))}
          </div>
          <Chip onClick={() => setSort(sort === 'az' ? 'recent' : 'az')}>{sort === 'az' ? 'A–Z' : 'Recent'}</Chip>
        </div>
        {clients && !clients.length ? (
          <Empty icon="👵" title="No clients yet">
            Add your first client, or import them from Google Contacts in <a href="#/settings">Settings</a>.
          </Empty>
        ) : (
          <div className="list">
            {list.map((c) => {
              const bal = balances.get(c.id) ?? 0;
              return (
                <div key={c.id} className="item" onClick={() => nav(`/clients/${c.id}`)}>
                  <div className="avatar">{initials(clientName(c))}</div>
                  <div className="grow">
                    <div className="title ellipsis">{clientName(c)}</div>
                    <div className="sub ellipsis">
                      “{referTo(c)}”{c.physicalAddress ? ` · ${formatAddress({ complex: c.physicalAddress.complex, suburb: c.physicalAddress.suburb })}` : ''}
                    </div>
                  </div>
                  {bal > 0 ? <Badge tone="warning">Owes {money(bal)}</Badge> : c.status === 'lead' ? <Badge tone="accent">Lead</Badge> : null}
                </div>
              );
            })}
            {!list.length && clients?.length ? <div className="empty small">No clients match</div> : null}
          </div>
        )}
      </div>
    </Page>
  );
}
