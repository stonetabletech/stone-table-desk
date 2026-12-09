import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { prettyPhone, toInternational } from '@stt/core';
import { useClients } from '../../data/hooks';
import { connectGoogle, GoogleAuthError } from '../../integrations/google/auth';
import { contactsForPicker, personDisplayName, type GPerson } from '../../integrations/google/contacts';
import { Badge, Button, Input, Sheet, Spinner } from '../../components/ui';
import { toast } from '../../lib/events';

const SHOW_AT_MOST = 60;

/** Search your Google contacts and pick one to fill in a client. */
export function GoogleContactPicker({ open, onClose, onPick }: { open: boolean; onClose: () => void; onPick: (p: GPerson) => void }) {
  const clients = useClients();
  const nav = useNavigate();
  const [people, setPeople] = useState<GPerson[] | null>(null);
  const [error, setError] = useState<{ text: string; reconnect: boolean } | null>(null);
  const [q, setQ] = useState('');

  const load = async (fresh = false) => {
    setError(null);
    try {
      setPeople(await contactsForPicker(fresh));
    } catch (e) {
      setError({ text: e instanceof Error ? e.message : String(e), reconnect: e instanceof GoogleAuthError });
    }
  };
  useEffect(() => {
    if (open) void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const clientFor = useMemo(
    () => new Map((clients ?? []).filter((c) => !c.deletedAt && c.google?.resourceName).map((c) => [c.google!.resourceName!, c])),
    [clients],
  );

  const matches = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    const digits = q.replace(/\D/g, '');
    const found = (people ?? []).filter((p) => {
      if (!words.length) return true;
      const text = [personDisplayName(p), p.nicknames?.[0]?.value, ...(p.emailAddresses ?? []).map((e) => e.value)].join(' ').toLowerCase();
      if (words.every((w) => text.includes(w))) return true;
      return digits.length >= 3 && (p.phoneNumbers ?? []).some((n) => n.value.replace(/\D/g, '').includes(digits) || toInternational(n.value).includes(digits));
    });
    return { total: found.length, shown: found.slice(0, SHOW_AT_MOST) };
  }, [people, q]);

  return (
    <Sheet open={open} onClose={onClose} title="Choose from Google Contacts">
      <div className="stack">
        <Input autoFocus type="search" placeholder="Search by name, number or email" value={q} onChange={(e) => setQ(e.target.value)} />
        {error ? (
          <div className="callout small stack-sm">
            <div>{error.reconnect ? 'Google’s sign-in has expired (it lasts an hour).' : `Couldn’t load your contacts. ${error.text}`}</div>
            <div className="row">
              {error.reconnect ? (
                <Button
                  size="sm"
                  variant="primary"
                  onClick={() =>
                    void connectGoogle()
                      .then(() => load(true))
                      .catch((e: unknown) => toast(e instanceof Error ? e.message : String(e), 'error'))
                  }
                >
                  Reconnect Google
                </Button>
              ) : (
                <Button size="sm" onClick={() => void load(true)}>
                  Try again
                </Button>
              )}
            </div>
          </div>
        ) : !people ? (
          <div className="row muted small">
            <Spinner /> Loading your contacts…
          </div>
        ) : !matches.total ? (
          <div className="empty small">{people.length ? 'No contact matches that.' : 'No contacts found in your Google account.'}</div>
        ) : (
          <>
            <div className="list">
              {matches.shown.map((p) => {
                const already = clientFor.get(p.resourceName);
                const phone = p.phoneNumbers?.[0]?.value;
                const email = p.emailAddresses?.[0]?.value;
                return (
                  <div
                    key={p.resourceName}
                    className="item"
                    onClick={() => {
                      if (already) {
                        toast(`${personDisplayName(p)} is already a client`, 'info');
                        onClose();
                        nav(`/clients/${already.id}`);
                      } else onPick(p);
                    }}
                  >
                    <div className="grow">
                      <div className="title">{personDisplayName(p)}</div>
                      <div className="sub">{[phone && prettyPhone(phone), email].filter(Boolean).join(' · ') || 'No number or email'}</div>
                    </div>
                    {already ? <Badge>Already a client</Badge> : null}
                  </div>
                );
              })}
            </div>
            {matches.total > SHOW_AT_MOST ? (
              <div className="tiny muted center">
                Showing {SHOW_AT_MOST} of {matches.total}. Type more of the name to narrow it down.
              </div>
            ) : null}
          </>
        )}
      </div>
    </Sheet>
  );
}
