import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { clientName, referTo, type VaultEntry, type VaultSecret } from '@stt/core';
import { Page } from '../../app/Page';
import { useAll, useClients } from '../../data/hooks';
import { lockVault, secretSearchText, useVaultUnlocked } from '../../services/vault';
import { Button } from '../../components/ui';
import { MicButton } from '../../components/MicInput';
import { SecretCard, SecretEditor, useDecrypted, VaultGate } from './VaultParts';

/** Search every client's saved accounts at once: "gran botha gmail", "amber valley wifi". */
export function VaultPage() {
  const entries = useAll<VaultEntry>('vault');
  const clients = useClients();
  const rows = useDecrypted(entries);
  const unlocked = useVaultUnlocked();
  const [q, setQ] = useState('');
  const [edit, setEdit] = useState<{ clientId: string; id: string; secret: VaultSecret } | null>(null);

  const byId = useMemo(() => new Map((clients ?? []).map((c) => [c.id, c])), [clients]);
  const list = useMemo(() => {
    const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
    return rows
      .map((r) => {
        const c = byId.get(r.entry.clientId);
        const hay = `${secretSearchText(r.secret)} ${c ? `${clientName(c)} ${referTo(c)} ${c.physicalAddress?.complex ?? ''} ${c.physicalAddress?.suburb ?? ''}` : ''}`.toLowerCase();
        return { ...r, client: c, hay };
      })
      .filter((r) => terms.every((t) => r.hay.includes(t)))
      .sort((a, b) => b.entry.updatedAt.localeCompare(a.entry.updatedAt))
      .slice(0, 100);
  }, [rows, q, byId]);

  return (
    <Page
      title="Password vault"
      back
      actions={
        unlocked ? (
          <Button size="sm" variant="ghost" onClick={lockVault}>
            🔒 Lock
          </Button>
        ) : null
      }
    >
      <VaultGate>
        <div className="stack">
          <div className="searchbar">
            <input placeholder="Client, service, email… e.g. “botha gmail”" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
            <MicButton continuous={false} onText={setQ} />
          </div>
          <div className="tiny muted">
            {rows.length} saved account{rows.length === 1 ? '' : 's'} across {new Set(rows.map((r) => r.entry.clientId)).size} clients. Add new ones from a client's Passwords tab.
          </div>
          {list.map((r) => (
            <SecretCard
              key={r.entry.id}
              secret={r.secret}
              onEdit={() => setEdit({ clientId: r.entry.clientId, id: r.entry.id, secret: r.secret })}
              clientLabel={
                r.client ? (
                  <Link to={`/clients/${r.client.id}?tab=vault`} className="tiny">
                    👤 {clientName(r.client)}
                  </Link>
                ) : null
              }
            />
          ))}
          {!list.length ? <div className="empty small">{q ? 'Nothing matches' : 'No passwords saved yet'}</div> : null}
        </div>
      </VaultGate>
      {edit ? <SecretEditor open onClose={() => setEdit(null)} clientId={edit.clientId} entryId={edit.id} initial={edit.secret} /> : null}
    </Page>
  );
}
