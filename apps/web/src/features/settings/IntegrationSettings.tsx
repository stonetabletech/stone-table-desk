/** Google (Calendar + Contacts) and cloud sync (Supabase) settings. */
import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { formatDate, formatTime } from '@stt/core';
import { useSettings, updateSettings, setPrefs } from '../../data/settings';
import { usePrefs, useClients } from '../../data/hooks';
import { db, getMeta } from '../../data/db';
import { connectGoogle, disconnectGoogle, hasValidToken, isGoogleConfigured } from '../../integrations/google/auth';
import { listCalendars, refreshExternalEvents, type GCalendar, type RefreshResult } from '../../integrations/google/calendar';
import { importContacts, listConnections, listContactGroups, personDisplayName, personInGroup, pullLinkedContacts, type GGroup, type GPerson } from '../../integrations/google/contacts';
import { apiKeyProblem, cloudConfig, cloudSignIn, cloudUser, hasBuiltInCloud, normaliseSupabaseUrl, queueFullUpload, syncNow } from '../../sync/cloud';
import { isSharedDevice, signOutAndErase } from '../../sync/device';
import { retryAllTasks } from '../../sync/tasks';
import { on, toast } from '../../lib/events';
import { useSyncStatus } from '../../app/Page';
import { Badge, Button, Check, Field, Input, Select, Sheet, Spinner } from '../../components/ui';
import { SText } from './fields';

const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function GoogleSettings() {
  const s = useSettings();
  const clients = useClients() ?? [];
  const [, force] = useState(0);
  useEffect(() => on('google.status', () => force((n) => n + 1)), []);
  const [cals, setCals] = useState<GCalendar[] | null>(null);
  const [groups, setGroups] = useState<GGroup[] | null>(null);
  const [people, setPeople] = useState<GPerson[] | null>(null);
  const [pick, setPick] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<string | null>(null);
  const [report, setReport] = useState<RefreshResult | null>(null);
  const connected = isGoogleConfigured();
  const linked = useMemo(() => new Set(clients.map((c) => c.google?.resourceName).filter(Boolean) as string[]), [clients]);

  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    try {
      await fn();
    } catch (e) {
      toast(errMsg(e), 'error');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="stack">
      <div className="small">
        Shows your personal calendars as busy time, puts bookings in your Google Calendar, and keeps clients in sync with Google Contacts. You need a free Google
        OAuth client ID once — the step-by-step is in <b>docs/SETUP.md</b>. Connect Google on your phone: bookings made on any computer reach your calendar
        through it. Connect it on your own computer too if you want to see your personal calendar there.
      </div>
      {isSharedDevice() ? (
        <div className="callout small">
          This is a shared computer. Connecting Google signs this browser in to your Google account, and signing out of Stone Table Desk does not sign you out of
          Google. Skip it here, or sign out of Google in this browser when you’re done.
        </div>
      ) : null}
      <SText label="Google OAuth client ID" value={s.google.clientId} placeholder="1234-abc.apps.googleusercontent.com" onSave={(v) => updateSettings((x) => void (x.google.clientId = v.trim()))} />
      <div className="row wrap">
        {connected ? <Badge tone={hasValidToken() ? 'good' : 'warning'}>{hasValidToken() ? 'Connected' : 'Connected — sign-in expired'}</Badge> : <Badge>Not connected</Badge>}
        <Button
          variant={connected ? undefined : 'primary'}
          disabled={!s.google.clientId}
          busy={busy === 'connect'}
          onClick={() =>
            run('connect', async () => {
              await connectGoogle();
              toast('Google connected', 'success');
              await retryAllTasks();
            })
          }
        >
          {connected ? 'Reconnect' : 'Connect Google'}
        </Button>
        {connected ? (
          <Button variant="ghost" onClick={() => disconnectGoogle()}>
            Disconnect
          </Button>
        ) : null}
      </div>

      {connected ? (
        <>
          <div className="label">Calendars</div>
          <Button size="sm" busy={busy === 'cals'} onClick={() => run('cals', async () => setCals(await listCalendars()))}>
            Load my calendars
          </Button>
          {cals ? (
            <div className="stack-sm">
              <Field label="Put bookings in" hint="Your business appointments are written to this calendar.">
                <Select value={s.google.businessCalendarId} onChange={({ target: { value } }) => updateSettings((x) => void (x.google.businessCalendarId = value))}>
                  {cals
                    .filter((c) => c.accessRole === 'owner' || c.accessRole === 'writer')
                    .map((c) => (
                      <option key={c.id} value={c.primary ? 'primary' : c.id}>
                        {c.summary}
                        {c.primary ? ' (main)' : ''}
                      </option>
                    ))}
                </Select>
              </Field>
              <div className="tiny muted">Count these calendars as busy time when finding free slots:</div>
              {cals.map((c) => {
                const id = c.primary ? 'primary' : c.id;
                const on_ = s.google.busyCalendarIds.includes(id) || s.google.busyCalendarIds.includes(c.id);
                return (
                  <Check
                    key={c.id}
                    checked={on_}
                    onChange={(v) =>
                      updateSettings((x) => {
                        const set = new Set(x.google.busyCalendarIds.filter((k) => k !== c.id && k !== id));
                        if (v) set.add(id);
                        x.google.busyCalendarIds = [...set];
                      })
                    }
                    label={
                      <>
                        <span style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 3, background: c.backgroundColor ?? 'var(--muted)', marginRight: 6 }} />
                        {c.summary}
                      </>
                    }
                  />
                );
              })}
              <Button
                size="sm"
                busy={busy === 'refresh'}
                onClick={() =>
                  run('refresh', async () => {
                    setReport(null);
                    setReport(await refreshExternalEvents(new Date(Date.now() - 7 * 86_400_000), new Date(Date.now() + 60 * 86_400_000)));
                  })
                }
              >
                Refresh events now
              </Button>
              {report ? (
                <div className="callout small">
                  <div>
                    <b>{report.total}</b> event{report.total === 1 ? '' : 's'} downloaded (last week to 2 months ahead):
                  </div>
                  {report.calendars.map((c) => (
                    <div key={c.calendar}>
                      {c.error ? '⚠️' : c.included ? '✓' : '–'} {c.calendar}:{' '}
                      {c.error ? `couldn’t read it. ${c.error}` : c.included ? `${c.events} event${c.events === 1 ? '' : 's'}` : 'not shown (not ticked above)'}
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}

          <div className="label">Contacts</div>
          <Button size="sm" busy={busy === 'groups'} onClick={() => run('groups', async () => setGroups(await listContactGroups()))}>
            Load contact labels
          </Button>
          {groups ? (
            <Field label="Client label in Google Contacts" hint="New clients are added to this label; import can be limited to it.">
              <Select
                value={s.google.contactsGroup}
                onChange={(e) => {
                  const value = e.target.value; // read now: the save below runs after a database read
                  const g = groups.find((x) => x.resourceName === value);
                  void updateSettings((x) => {
                    x.google.contactsGroup = value;
                    x.google.contactsGroupName = g?.formattedName ?? g?.name ?? '';
                  });
                }}
              >
                <option value="">— no label (all contacts) —</option>
                {groups.map((g) => (
                  <option key={g.resourceName} value={g.resourceName}>
                    {g.formattedName ?? g.name}
                    {g.memberCount ? ` (${g.memberCount})` : ''}
                  </option>
                ))}
              </Select>
            </Field>
          ) : s.google.contactsGroupName ? (
            <div className="tiny muted">Label: {s.google.contactsGroupName}</div>
          ) : null}
          <Check
            checked={s.google.autoPushContacts}
            onChange={(v) => updateSettings((x) => void (x.google.autoPushContacts = v))}
            label="Save client changes to Google Contacts automatically"
            hint="Name, numbers, emails, address, birthday, “refer to as”, spouse."
          />
          <div className="row wrap">
            <Button
              size="sm"
              busy={busy === 'people'}
              onClick={() =>
                run('people', async () => {
                  const all = await listConnections();
                  const list = s.google.contactsGroup ? all.filter((p) => personInGroup(p, s.google.contactsGroup)) : all;
                  setPeople(list);
                  setPick(new Set(list.filter((p) => !linked.has(p.resourceName)).map((p) => p.resourceName)));
                })
              }
            >
              Import contacts…
            </Button>
            <Button
              size="sm"
              busy={busy === 'pull'}
              onClick={() =>
                run('pull', async () => {
                  const n = await pullLinkedContacts();
                  toast(`Updated ${n} client${n === 1 ? '' : 's'} from Google`, 'success');
                })
              }
            >
              Pull changes from Google
            </Button>
          </div>
        </>
      ) : null}

      <Sheet open={!!people} onClose={() => setPeople(null)} title={`Import ${pick.size} contact${pick.size === 1 ? '' : 's'}`}>
        <div className="stack">
          <div className="row">
            <Button size="sm" onClick={() => setPick(new Set(people?.map((p) => p.resourceName)))}>
              All
            </Button>
            <Button size="sm" onClick={() => setPick(new Set())}>
              None
            </Button>
          </div>
          <div className="list" style={{ maxHeight: '50vh', overflow: 'auto' }}>
            {(people ?? [])
              .sort((a, b) => personDisplayName(a).localeCompare(personDisplayName(b)))
              .map((p) => (
                <label key={p.resourceName} className="item">
                  <input
                    type="checkbox"
                    checked={pick.has(p.resourceName)}
                    onChange={() => {
                      const n = new Set(pick);
                      if (n.has(p.resourceName)) n.delete(p.resourceName);
                      else n.add(p.resourceName);
                      setPick(n);
                    }}
                  />
                  <div className="grow">
                    <div className="title">{personDisplayName(p)}</div>
                    <div className="sub">{[p.phoneNumbers?.[0]?.value, p.addresses?.[0]?.city].filter(Boolean).join(' · ')}</div>
                  </div>
                  {linked.has(p.resourceName) ? <Badge tone="good">linked</Badge> : null}
                </label>
              ))}
          </div>
          <Button
            variant="primary"
            busy={busy === 'import'}
            disabled={!pick.size}
            onClick={() =>
              run('import', async () => {
                const n = await importContacts((people ?? []).filter((p) => pick.has(p.resourceName)));
                toast(`Imported ${n} client${n === 1 ? '' : 's'}`, 'success');
                setPeople(null);
              })
            }
          >
            Import / update selected
          </Button>
        </div>
      </Sheet>
    </div>
  );
}

export function CloudSettings() {
  const prefs = usePrefs();
  const status = useSyncStatus();
  const [user, setUser] = useState<{ id: string; email?: string } | null | undefined>(undefined);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const pending = useLiveQuery(() => db.outbox.count(), []);
  const tasks = useLiveQuery(() => db.tasks.count(), []);
  const lastAt = useLiveQuery(() => getMeta<string | null>('sync.lastAt', null), [status.state]);
  const cfg = cloudConfig();
  const configured = !!cfg;

  useEffect(() => {
    if (!configured) {
      setUser(null);
      return;
    }
    void cloudUser()
      .then(setUser)
      .catch(() => setUser(null));
  }, [configured, cfg?.url, cfg?.key]);

  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    try {
      await fn();
    } catch (e) {
      toast(errMsg(e), 'error');
    } finally {
      setBusy(null);
    }
  };

  const projectFields = (
    <>
      <SText
        label="Supabase project URL"
        value={prefs.supabaseUrl}
        placeholder="https://xxxx.supabase.co"
        inputMode="url"
        autoCapitalize="off"
        hint="From Supabase → Project Settings → Data API. Just the https://….supabase.co part; anything after it is removed."
        onSave={(v) => {
          if (!v.trim()) return setPrefs({ supabaseUrl: '' });
          const url = normaliseSupabaseUrl(v);
          if (!url) {
            toast('That doesn’t look like a Supabase project URL. It should look like https://abcdefgh.supabase.co', 'error');
            return;
          }
          setPrefs({ supabaseUrl: url });
        }}
      />
      <SText
        label="Supabase publishable key"
        value={prefs.supabaseAnonKey}
        placeholder="sb_publishable_…"
        hint="From Supabase → Project Settings → API Keys. Older projects call it the “anon public” key. Never the secret key."
        onSave={(v) => {
          const problem = apiKeyProblem(v);
          if (problem) {
            toast(problem, 'error');
            return;
          }
          setPrefs({ supabaseAnonKey: v.trim() });
        }}
      />
    </>
  );

  return (
    <div className="stack">
      <div className="small">
        Everything is saved on this device first and works with no signal. Cloud sync backs it up and keeps your phone and any browser you sign in on up to date
        within a second or two, catching up automatically whenever you're back online. Passwords in the vault are encrypted before they leave the device.
      </div>
      {hasBuiltInCloud ? (
        <details className="small">
          <summary>Advanced: use a different Supabase project on this device</summary>
          <div className="stack mt">{projectFields}</div>
        </details>
      ) : (
        projectFields
      )}

      {configured ? (
        user === undefined ? (
          <Spinner />
        ) : user ? (
          <div className="row wrap">
            <Badge tone="good">Signed in{user.email ? ` as ${user.email}` : ''}</Badge>
            <Button
              size="sm"
              variant="ghost"
              busy={busy === 'out'}
              onClick={() =>
                run('out', async () => {
                  if (
                    !isSharedDevice() &&
                    !confirm('Sign out of this device and remove its copy of your data? Everything stays safe in the cloud, and your other devices stay signed in.')
                  )
                    return;
                  await signOutAndErase();
                })
              }
            >
              Sign out of this device
            </Button>
          </div>
        ) : (
          <div className="stack-sm">
            <div className="grid2">
              <Field label="Email">
                <Input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} />
              </Field>
              <Field label="Password">
                <Input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
              </Field>
            </div>
            <div className="row">
              <Button
                variant="primary"
                busy={busy === 'in'}
                disabled={!email || !password}
                onClick={() =>
                  run('in', async () => {
                    await cloudSignIn(email, password);
                    setUser(await cloudUser());
                    setPassword('');
                  })
                }
              >
                Sign in
              </Button>
              <Button
                busy={busy === 'create'}
                disabled={!email || password.length < 8}
                onClick={() =>
                  run('create', async () => {
                    const signedIn = await cloudSignIn(email, password, true);
                    setUser(await cloudUser());
                    setPassword('');
                    if (signedIn) toast('Account created — you are signed in', 'success');
                    else
                      toast(
                        'Account created, but Supabase wants the email confirmed first. Turn off “Confirm email” in Supabase (Authentication → Sign In / Providers → Email), then tap Sign in.',
                        'info',
                      );
                  })
                }
              >
                Create account
              </Button>
            </div>
          </div>
        )
      ) : null}

      {user ? (
        <>
          <Check
            checked={prefs.syncEnabled}
            onChange={(v) =>
              run('enable', async () => {
                setPrefs({ syncEnabled: v });
                if (v) {
                  await queueFullUpload();
                  await syncNow();
                }
              })
            }
            label="Sync this device"
          />
          <div className="row wrap small">
            <Badge tone={status.state === 'error' ? 'critical' : status.state === 'syncing' ? 'warning' : status.state === 'idle' ? 'good' : undefined}>
              {status.state === 'idle' ? 'Up to date' : status.state}
            </Badge>
            {lastAt ? (
              <span className="muted">
                Last sync {formatDate(lastAt, false)} {formatTime(lastAt)}
              </span>
            ) : null}
            <span className="muted">
              {pending ?? 0} change{pending === 1 ? '' : 's'} waiting · {tasks ?? 0} background task{tasks === 1 ? '' : 's'}
            </span>
          </div>
          {status.state === 'error' ? <div className="callout danger small">{status.message}</div> : null}
          <div className="row wrap">
            <Button busy={busy === 'now'} disabled={!prefs.syncEnabled} onClick={() => run('now', syncNow)}>
              Sync now
            </Button>
            <Button
              variant="ghost"
              busy={busy === 'all'}
              disabled={!prefs.syncEnabled}
              onClick={() =>
                run('all', async () => {
                  await queueFullUpload();
                  await syncNow();
                  toast('Everything re-uploaded', 'success');
                })
              }
            >
              Re-upload everything
            </Button>
          </div>
        </>
      ) : null}
    </div>
  );
}
