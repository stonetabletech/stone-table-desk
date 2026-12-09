/** Password vault UI: unlock gate, entry card, editor, and a client's list. */
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { generatePassword, toISODate, VAULT_PRESETS, type VaultEntry, type VaultSecret } from '@stt/core';
import { useSettings } from '../../data/settings';
import { useClientVault } from '../../data/hooks';
import { decryptAll, deleteSecret, lockVault, saveSecret, secretSearchText, setupVault, touchVault, unlockVault, useVaultUnlocked } from '../../services/vault';
import { Button, Chip, copyText, Field, Input, Select, Sheet, TextArea } from '../../components/ui';
import { toast } from '../../lib/events';

/** Shows children only once the vault is unlocked; handles first-time setup. */
export function VaultGate({ children }: { children: ReactNode }) {
  const unlocked = useVaultUnlocked();
  const settings = useSettings();
  const setUp = !!settings.vault.check;
  const [pass, setPass] = useState('');
  const [pass2, setPass2] = useState('');
  const [busy, setBusy] = useState(false);

  if (unlocked) return <>{children}</>;

  if (!setUp)
    return (
      <div className="card stack">
        <div className="card-title">🔐 Set up the password vault</div>
        <div className="small">
          Clients' passwords are encrypted on this phone with a vault passphrase before they are saved or synced. Nobody — not even the cloud server — can read them without it.
        </div>
        <div className="callout">
          <b>Write your passphrase down somewhere safe.</b> If you forget it, the saved passwords cannot be recovered.
        </div>
        <Field label="Vault passphrase (min. 6 characters)">
          <Input type="password" autoComplete="new-password" value={pass} onChange={(e) => setPass(e.target.value)} />
        </Field>
        <Field label="Type it again">
          <Input type="password" autoComplete="new-password" value={pass2} onChange={(e) => setPass2(e.target.value)} />
        </Field>
        <Button
          variant="primary"
          busy={busy}
          disabled={pass.length < 6 || pass !== pass2}
          onClick={async () => {
            setBusy(true);
            try {
              await setupVault(pass);
              toast('Vault ready', 'success');
            } catch (e) {
              toast(e instanceof Error ? e.message : 'Could not set up vault', 'error');
            } finally {
              setBusy(false);
            }
          }}
        >
          Create vault
        </Button>
      </div>
    );

  return (
    <form
      className="card stack"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        const ok = await unlockVault(pass);
        setBusy(false);
        if (!ok) toast('Wrong passphrase', 'error');
        setPass('');
      }}
    >
      <div className="card-title">🔒 Vault locked</div>
      <Field label="Vault passphrase">
        <Input type="password" autoComplete="current-password" value={pass} onChange={(e) => setPass(e.target.value)} autoFocus />
      </Field>
      <Button variant="primary" type="submit" busy={busy} disabled={!pass}>
        Unlock
      </Button>
    </form>
  );
}

function SecretField({ k, v, secret }: { k: string; v?: string; secret?: boolean }) {
  const [show, setShow] = useState(!secret);
  if (!v) return null;
  return (
    <div className="secret-row">
      <span className="k">{k}</span>
      <span className="v">{show ? v : '••••••••'}</span>
      {secret ? (
        <Button size="sm" variant="ghost" onClick={() => { setShow(!show); touchVault(); }} aria-label={show ? 'Hide' : 'Show'}>
          {show ? '🙈' : '👁'}
        </Button>
      ) : null}
      <Button size="sm" variant="ghost" onClick={() => { void copyText(v, `${k} copied`); touchVault(); }} aria-label={`Copy ${k}`}>
        📋
      </Button>
    </div>
  );
}

export function SecretCard({ secret, onEdit, clientLabel }: { secret: VaultSecret; onEdit?: () => void; clientLabel?: ReactNode }) {
  return (
    <div className="card">
      <div className="row between">
        <div>
          <div className="bold">{secret.service || 'Untitled'}</div>
          <div className="tiny muted">
            {[secret.category, secret.owner && secret.owner !== 'client' ? `${secret.owner}'s` : null, secret.lastVerified ? `checked ${secret.lastVerified}` : null]
              .filter(Boolean)
              .join(' · ')}
          </div>
          {clientLabel}
        </div>
        {onEdit ? (
          <Button size="sm" variant="ghost" onClick={onEdit}>
            Edit
          </Button>
        ) : null}
      </div>
      <div className="mt">
        <SecretField k="Username" v={secret.username} />
        <SecretField k="Email" v={secret.email} />
        <SecretField k="Password" v={secret.password} secret />
        <SecretField k="PIN" v={secret.pin} secret />
        <SecretField k="Phone" v={secret.phone} />
        <SecretField k="Recovery" v={secret.recovery} />
        <SecretField k="Website" v={secret.url} />
        {(secret.securityQA ?? []).map((qa, i) => (
          <SecretField key={i} k={qa.q || 'Question'} v={qa.a} secret />
        ))}
        {secret.notes ? <div className="small mt pre">{secret.notes}</div> : null}
        {secret.source ? <div className="tiny muted mt">Source: {secret.source}</div> : null}
      </div>
    </div>
  );
}

const blankSecret = (): VaultSecret => ({ service: '', owner: 'client', lastVerified: toISODate(new Date()) });

export function SecretEditor({ open, onClose, clientId, entryId, initial }: { open: boolean; onClose: () => void; clientId: string; entryId?: string; initial?: VaultSecret }) {
  const [s, setS] = useState<VaultSecret>(initial ?? blankSecret());
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open) setS(initial ?? blankSecret());
  }, [open, initial]);
  const set = <K extends keyof VaultSecret>(k: K, v: VaultSecret[K]) => {
    touchVault();
    setS({ ...s, [k]: v });
  };

  return (
    <Sheet open={open} onClose={onClose} title={entryId ? 'Edit account' : 'Save an account / password'}>
      <VaultGate>
        <div className="stack">
          {!entryId ? (
            <div className="chips">
              {VAULT_PRESETS.slice(0, 14).map((p) => (
                <Chip key={p.service} active={s.service === p.service} onClick={() => setS({ ...s, service: p.service, category: p.category, url: p.url ?? s.url })}>
                  {p.service}
                </Chip>
              ))}
            </div>
          ) : null}
          <div className="grid2">
            <Field label="Service / account">
              <Input value={s.service} onChange={(e) => set('service', e.target.value)} placeholder="Gmail, Netflix, Wi-Fi…" />
            </Field>
            <Field label="Whose?">
              <Select value={s.owner ?? 'client'} onChange={(e) => set('owner', e.target.value as VaultSecret['owner'])}>
                <option value="client">Client</option>
                <option value="spouse">Spouse</option>
                <option value="shared">Shared</option>
              </Select>
            </Field>
          </div>
          <div className="grid2">
            <Field label="Username">
              <Input autoComplete="off" value={s.username ?? ''} onChange={(e) => set('username', e.target.value)} />
            </Field>
            <Field label="Email">
              <Input autoComplete="off" type="email" value={s.email ?? ''} onChange={(e) => set('email', e.target.value)} />
            </Field>
          </div>
          <Field label="Password">
            <div className="row">
              <Input className="grow mono" autoComplete="off" value={s.password ?? ''} onChange={(e) => set('password', e.target.value)} />
              <Button size="sm" onClick={() => set('password', generatePassword('memorable'))} title="Easy to read out and type">
                🎲 Easy
              </Button>
              <Button size="sm" onClick={() => set('password', generatePassword('strong', 16))}>
                🎲 Strong
              </Button>
            </div>
          </Field>
          <div className="grid2">
            <Field label="PIN">
              <Input autoComplete="off" inputMode="numeric" value={s.pin ?? ''} onChange={(e) => set('pin', e.target.value)} />
            </Field>
            <Field label="Phone linked">
              <Input autoComplete="off" type="tel" value={s.phone ?? ''} onChange={(e) => set('phone', e.target.value)} />
            </Field>
          </div>
          <Field label="Recovery email / phone / backup codes">
            <Input autoComplete="off" value={s.recovery ?? ''} onChange={(e) => set('recovery', e.target.value)} />
          </Field>
          <Field label="Website">
            <Input autoComplete="off" value={s.url ?? ''} onChange={(e) => set('url', e.target.value)} />
          </Field>
          <div className="label">Security questions</div>
          {(s.securityQA ?? []).map((qa, i) => (
            <div key={i} className="grid2">
              <Input placeholder="Question" value={qa.q} onChange={(e) => set('securityQA', (s.securityQA ?? []).map((x, j) => (j === i ? { ...x, q: e.target.value } : x)))} />
              <Input placeholder="Answer" value={qa.a} onChange={(e) => set('securityQA', (s.securityQA ?? []).map((x, j) => (j === i ? { ...x, a: e.target.value } : x)))} />
            </div>
          ))}
          <Button size="sm" onClick={() => set('securityQA', [...(s.securityQA ?? []), { q: '', a: '' }])}>
            + Add question
          </Button>
          <Field label="Where did this come from?" hint="e.g. pink note on the fridge, told me on the phone">
            <Input value={s.source ?? ''} onChange={(e) => set('source', e.target.value)} />
          </Field>
          <Field label="Notes">
            <TextArea rows={2} value={s.notes ?? ''} onChange={(e) => set('notes', e.target.value)} />
          </Field>
          <Field label="Last checked it works">
            <Input type="date" value={s.lastVerified ?? ''} onChange={(e) => set('lastVerified', e.target.value)} />
          </Field>
          <div className="row">
            {entryId ? (
              <Button
                variant="danger"
                onClick={async () => {
                  if (!confirm(`Delete the saved ${s.service || 'account'}?`)) return;
                  await deleteSecret(entryId);
                  onClose();
                }}
              >
                Delete
              </Button>
            ) : null}
            <Button
              variant="primary"
              className="grow"
              busy={busy}
              disabled={!s.service.trim()}
              onClick={async () => {
                setBusy(true);
                try {
                  await saveSecret(clientId, s, entryId);
                  toast('Saved to vault (encrypted)', 'success');
                  onClose();
                } finally {
                  setBusy(false);
                }
              }}
            >
              Save
            </Button>
          </div>
        </div>
      </VaultGate>
    </Sheet>
  );
}

/** Decrypts a set of vault entries whenever they change and the vault is unlocked. */
export function useDecrypted(entries: VaultEntry[] | undefined, clientId?: string) {
  const unlocked = useVaultUnlocked();
  const [rows, setRows] = useState<{ entry: VaultEntry; secret: VaultSecret }[]>([]);
  const stamp = (entries ?? []).map((e) => e.updatedAt).join();
  useEffect(() => {
    let cancel = false;
    if (!unlocked) {
      setRows([]);
      return;
    }
    void decryptAll(clientId).then((r) => !cancel && setRows(r));
    return () => {
      cancel = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unlocked, stamp, clientId]);
  return rows;
}

export function ClientVault({ clientId }: { clientId: string }) {
  const entries = useClientVault(clientId);
  const rows = useDecrypted(entries, clientId);
  const unlocked = useVaultUnlocked();
  const [q, setQ] = useState('');
  const [edit, setEdit] = useState<{ id?: string; secret?: VaultSecret } | null>(null);

  const list = useMemo(() => {
    const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
    return rows
      .filter((r) => terms.every((t) => secretSearchText(r.secret).includes(t)))
      .sort((a, b) => a.secret.service.localeCompare(b.secret.service));
  }, [rows, q]);

  return (
    <div className="stack">
      <div className="row">
        <div className="tiny muted grow">
          {entries?.length ?? 0} saved account{entries?.length === 1 ? '' : 's'} · end-to-end encrypted
        </div>
        {unlocked ? (
          <Button size="sm" variant="ghost" onClick={lockVault}>
            🔒 Lock
          </Button>
        ) : null}
        <Button size="sm" variant="primary" onClick={() => setEdit({})}>
          + Add
        </Button>
      </div>
      <VaultGate>
        {rows.length > 4 ? (
          <div className="searchbar">
            <input placeholder="Search this client's accounts…" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
        ) : null}
        <div className="stack">
          {list.map((r) => (
            <SecretCard key={r.entry.id} secret={r.secret} onEdit={() => setEdit({ id: r.entry.id, secret: r.secret })} />
          ))}
          {!list.length ? <div className="empty small">No passwords saved for this client yet</div> : null}
        </div>
      </VaultGate>
      <SecretEditor open={!!edit} onClose={() => setEdit(null)} clientId={clientId} entryId={edit?.id} initial={edit?.secret} />
    </div>
  );
}
