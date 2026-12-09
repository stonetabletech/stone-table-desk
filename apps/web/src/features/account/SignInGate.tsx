/**
 * The website's front door. A browser that has never been used with your account (a laptop,
 * a PC, someone else's computer) gets a sign-in page; after signing in it downloads your data
 * and keeps it live. Devices already in use (your phone) open straight into the app.
 */
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { db, getMeta } from '../../data/db';
import { useOnline } from '../../data/hooks';
import { getPrefs, setPrefs } from '../../data/settings';
import { Button, Check, Field, Input, Spinner } from '../../components/ui';
import { cloudConfig, cloudSignIn, cloudUser, lastSyncError, syncNow } from '../../sync/cloud';
import { rememberDevice, SHARED_IDLE_MINUTES } from '../../sync/device';

async function needsSignIn(): Promise<boolean> {
  if (!cloudConfig() || getPrefs().localOnly) return false;
  if (await cloudUser().catch(() => null)) return false;
  // A device that already holds work (used before cloud sync) opens normally; it can sign in from Settings.
  const used = !!(await getMeta<string | null>('sync.lastAt', null)) || (await db.clients.count()) > 0 || (await db.settings.count()) > 0;
  return !used;
}

/** An installed app or a phone is almost certainly the owner's own device. */
const looksLikeOwnDevice = () => matchMedia('(display-mode: standalone)').matches || /Android|iPhone|iPad/i.test(navigator.userAgent);

export function SignInGate({ children }: { children: ReactNode }) {
  const [state, setState] = useState<'checking' | 'signin' | 'ready'>('checking');
  useEffect(() => {
    let alive = true;
    void needsSignIn()
      .catch(() => false)
      .then((need) => alive && setState(need ? 'signin' : 'ready'));
    return () => {
      alive = false;
    };
  }, []);
  if (state === 'ready') return <>{children}</>;
  if (state === 'checking')
    return (
      <div className="gate">
        <Spinner />
      </div>
    );
  return <SignInPage onDone={() => setState('ready')} />;
}

function SignInPage({ onDone }: { onDone: () => void }) {
  const online = useOnline();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [keep, setKeep] = useState(looksLikeOwnDevice);
  const [step, setStep] = useState<null | 'signing-in' | 'downloading'>(null);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setStep('signing-in');
    try {
      await cloudSignIn(email.trim(), password);
      rememberDevice(!keep);
      setPrefs({ syncEnabled: true, localOnly: false });
      setStep('downloading');
      await syncNow();
      const err = lastSyncError();
      if (err) throw new Error(`Signed in, but downloading your data failed: ${err}`);
      setPassword('');
      onDone();
    } catch (err) {
      setError(/invalid login credentials/i.test(String((err as Error)?.message)) ? 'Wrong email or password.' : (err as Error)?.message ?? String(err));
      setStep(null);
    }
  };

  return (
    <div className="gate">
      <form className="card gate-card stack" onSubmit={(e) => void submit(e)}>
        <div className="row">
          <img src={`${import.meta.env.BASE_URL}icons/icon-192.png`} alt="" width={44} height={44} style={{ borderRadius: 10 }} />
          <div>
            <h1 style={{ fontSize: '1.2rem' }}>Stone Table Desk</h1>
            <div className="small muted">Sign in to open your business</div>
          </div>
        </div>
        {!online ? <div className="callout small">You’re offline. Connect to the internet to sign in.</div> : null}
        <Field label="Email">
          <Input type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <Field label="Password">
          <Input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        <Check
          checked={keep}
          onChange={setKeep}
          label="This is my own computer: keep me signed in"
          hint={keep ? 'Stays signed in, like your phone.' : `Signs out and erases everything from this browser when it closes, or after ${SHARED_IDLE_MINUTES} minutes without use.`}
        />
        {error ? <div className="callout danger small">{error}</div> : null}
        <Button type="submit" variant="primary" block busy={!!step} disabled={!online || !email || !password}>
          Sign in
        </Button>
        {step === 'downloading' ? <div className="small muted">Downloading your clients, jobs and invoices…</div> : null}
        <div className="tiny muted">
          On someone else’s computer, a private / incognito window is safest: the browser erases everything when you close it.
        </div>
        <button
          type="button"
          className="linklike tiny muted"
          onClick={() => {
            setPrefs({ localOnly: true });
            onDone();
          }}
        >
          Use this device without signing in
        </button>
      </form>
    </div>
  );
}
