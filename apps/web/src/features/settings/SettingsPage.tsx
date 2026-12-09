import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import {
  DAY_NAMES,
  DEFAULT_TEMPLATES,
  formatDocNumber,
  formatDuration,
  roundBillableMinutes,
  TEMPLATE_LABELS,
  toISODate,
  type AppSettings,
  type RateTier,
  type TemplateKey,
} from '@stt/core';
import { Page } from '../../app/Page';
import { setPrefs, updateSettings, useSettings } from '../../data/settings';
import { usePrefs } from '../../data/hooks';
import { eraseEverything, exportBackup, importBackup, storageEstimate } from '../../data/backup';
import { changePassphrase } from '../../services/vault';
import { Badge, Button, Check, Chip, Field, Input, MoneyInput, Select } from '../../components/ui';
import { toast } from '../../lib/events';
import { SArea, SNum, SText } from './fields';
import { CloudSettings, GoogleSettings } from './IntegrationSettings';
import { VaultGate } from '../vault/VaultParts';

const up = (fn: (s: AppSettings) => void) => void updateSettings(fn);

function Group({ id, title, icon, children, open }: { id: string; title: string; icon: string; children: ReactNode; open?: boolean }) {
  return (
    <details id={id} className="card settings-group" open={open}>
      <summary>
        <span>{icon}</span> {title}
      </summary>
      <div className="stack mt">{children}</div>
    </details>
  );
}

export function SettingsPage() {
  const s = useSettings();
  const loc = useLocation();
  const anchor = loc.hash.replace('#', '');
  useEffect(() => {
    if (anchor) setTimeout(() => document.getElementById(anchor)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 100);
  }, [anchor]);

  return (
    <Page title="Settings" back>
      <div className="stack">
        <Group id="business" icon="🏢" title="Business details" open={anchor === 'business'}>
          <BusinessSettings s={s} />
        </Group>
        <Group id="bank" icon="🏦" title="Banking details (shown on invoices)" open={anchor === 'bank'}>
          <SText label="Bank" value={s.business.bank.bankName} onSave={(v) => up((x) => void (x.business.bank.bankName = v))} />
          <SText label="Account holder" value={s.business.bank.accountName} onSave={(v) => up((x) => void (x.business.bank.accountName = v))} />
          <div className="grid2">
            <SText label="Account number" inputMode="numeric" value={s.business.bank.accountNumber} onSave={(v) => up((x) => void (x.business.bank.accountNumber = v))} />
            <SText label="Branch code" inputMode="numeric" value={s.business.bank.branchCode} onSave={(v) => up((x) => void (x.business.bank.branchCode = v))} />
          </div>
          <SText label="Account type" value={s.business.bank.accountType} placeholder="Cheque / Current" onSave={(v) => up((x) => void (x.business.bank.accountType = v))} />
        </Group>
        <Group id="rates" icon="💰" title="Rates & charging rules" open={anchor === 'rates'}>
          <RateSettings s={s} />
        </Group>
        <Group id="hours" icon="🕘" title="Business hours" open={anchor === 'hours'}>
          <HoursSettings s={s} />
        </Group>
        <Group id="invoicing" icon="🧾" title="Invoices" open={anchor === 'invoicing'}>
          <InvoiceSettings s={s} />
        </Group>
        <Group id="schedule" icon="📅" title="Calendar & booking" open={anchor === 'schedule'}>
          <ScheduleSettings s={s} />
        </Group>
        <Group id="tasks" icon="✅" title="Quick tasks (one-tap log entries)" open={anchor === 'tasks'}>
          <SArea label="One per line" rows={8} value={s.quickTasks.join('\n')} onSave={(v) => up((x) => void (x.quickTasks = v.split('\n').map((t) => t.trim()).filter(Boolean)))} />
        </Group>
        <Group id="templates" icon="💬" title="Message templates (WhatsApp / email)" open={anchor === 'templates'}>
          <TemplateSettings s={s} />
        </Group>
        <Group id="google" icon="📆" title="Google Calendar & Contacts" open={anchor === 'google'}>
          <GoogleSettings />
        </Group>
        <Group id="sync" icon="☁️" title="Cloud sync & backup" open={anchor === 'sync'}>
          <CloudSettings />
        </Group>
        <Group id="ai" icon="✨" title="AI search (optional)" open={anchor === 'ai'}>
          <AiSettings />
        </Group>
        <Group id="vault" icon="🔐" title="Password vault" open={anchor === 'vault'}>
          <VaultSettings s={s} />
        </Group>
        <Group id="data" icon="💾" title="Backup, restore & storage" open={anchor === 'data'}>
          <DataSettings />
        </Group>
        <Group id="look" icon="🎨" title="Appearance" open={anchor === 'look'}>
          <AppearanceSettings />
        </Group>
      </div>
    </Page>
  );
}

function BusinessSettings({ s }: { s: AppSettings }) {
  const b = s.business;
  const fileRef = useRef<HTMLInputElement>(null);
  return (
    <>
      <div className="grid2">
        <SText label="Business name" value={b.name} onSave={(v) => up((x) => void (x.business.name = v))} />
        <SText label="Your name" value={b.ownerName} onSave={(v) => up((x) => void (x.business.ownerName = v))} />
      </div>
      <SText label="Tagline" value={b.tagline} placeholder="Friendly tech help at home" onSave={(v) => up((x) => void (x.business.tagline = v))} />
      <div className="grid2">
        <SText label="Phone" type="tel" value={b.phone} onSave={(v) => up((x) => void (x.business.phone = v))} />
        <SText label="Email" type="email" value={b.email} onSave={(v) => up((x) => void (x.business.email = v))} />
      </div>
      <SText label="Website" value={b.website} onSave={(v) => up((x) => void (x.business.website = v))} />
      <SArea label="Address" rows={2} value={b.address} onSave={(v) => up((x) => void (x.business.address = v))} />
      <div className="grid2">
        <SText label="VAT number" value={b.vatNumber} onSave={(v) => up((x) => void (x.business.vatNumber = v))} />
        <SText label="Company reg. number" value={b.regNumber} onSave={(v) => up((x) => void (x.business.regNumber = v))} />
      </div>
      <div className="label">Logo</div>
      <div className="row">
        {b.logoDataUrl ? <img src={b.logoDataUrl} alt="Logo" style={{ width: 64, height: 64, objectFit: 'contain', background: '#fff', borderRadius: 8 }} /> : null}
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          hidden
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            const url = await logoFromFile(f);
            up((x) => void (x.business.logoDataUrl = url));
          }}
        />
        <Button size="sm" onClick={() => fileRef.current?.click()}>
          {b.logoDataUrl ? 'Change logo' : 'Upload logo'}
        </Button>
        {b.logoDataUrl ? (
          <Button size="sm" variant="ghost" onClick={() => up((x) => void (x.business.logoDataUrl = ''))}>
            Remove
          </Button>
        ) : null}
      </div>
    </>
  );
}

async function logoFromFile(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const scale = Math.min(1, 300 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * scale);
    c.height = Math.round(img.naturalHeight * scale);
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/png'); // PNG keeps transparency
  } finally {
    URL.revokeObjectURL(url);
  }
}

function TierFields({ tier, onChange, name }: { tier: RateTier; onChange: (t: RateTier) => void; name: string }) {
  const example = roundBillableMinutes(80, tier);
  return (
    <div className="stack-sm">
      <div className="grid2">
        <Field label={`${name} hourly rate`}>
          <MoneyInput value={tier.hourlyRate} onChange={(v) => onChange({ ...tier, hourlyRate: v ?? 0 })} />
        </Field>
        <Field label="Charge per">
          <Select value={tier.incrementMinutes} onChange={(e) => onChange({ ...tier, incrementMinutes: Number(e.target.value) })}>
            <option value={60}>hour or part thereof</option>
            <option value={30}>half hour or part thereof</option>
            <option value={15}>15 minutes or part thereof</option>
            <option value={6}>6 minutes</option>
            <option value={1}>exact minute</option>
          </Select>
        </Field>
      </div>
      <div className="grid2">
        <SNum label="Grace minutes" hint="Minutes over that are forgiven" value={tier.graceMinutes} min={0} max={30} onSave={(v) => onChange({ ...tier, graceMinutes: v })} />
        <Field label="Minimum charge">
          <Select value={tier.minimumMinutes} onChange={(e) => onChange({ ...tier, minimumMinutes: Number(e.target.value) })}>
            <option value={0}>none</option>
            <option value={15}>15 min</option>
            <option value={30}>30 min</option>
            <option value={60}>1 hour</option>
            <option value={120}>2 hours</option>
          </Select>
        </Field>
      </div>
      <div className="tiny muted">Example: 1h 20m worked bills as {formatDuration(example)}.</div>
    </div>
  );
}

function RateSettings({ s }: { s: AppSettings }) {
  const c = s.rateCard;
  return (
    <>
      <div className="label">On-site (at the client)</div>
      <TierFields name="On-site" tier={c.onsite} onChange={(t) => up((x) => void (x.rateCard.onsite = t))} />
      <Field label="Call-out fee (once per visit)">
        <MoneyInput value={c.calloutFee} onChange={(v) => up((x) => void (x.rateCard.calloutFee = v ?? 0))} />
      </Field>

      <div className="label">Off-site (remote / from home)</div>
      <TierFields name="Off-site" tier={c.offsite} onChange={(t) => up((x) => void (x.rateCard.offsite = t))} />
      <Field label="Rounding off-site time" hint="“Per invoice” adds all off-site sessions together first, then rounds once — fairer for many short sessions.">
        <Select value={c.offsiteRounding} onChange={({ target: { value } }) => up((x) => void (x.rateCard.offsiteRounding = value as AppSettings['rateCard']['offsiteRounding']))}>
          <option value="per_invoice">Per invoice (total, rounded once)</option>
          <option value="per_session">Per session</option>
        </Select>
      </Field>

      <div className="label">After hours</div>
      <Check checked={c.afterHours.enabled} onChange={(v) => up((x) => void (x.rateCard.afterHours.enabled = v))} label="Charge after-hours rates outside business hours" />
      {c.afterHours.enabled ? (
        <>
          <div className="grid2">
            <Field label="After-hours call-out">
              <MoneyInput value={c.afterHours.calloutFee} onChange={(v) => up((x) => void (x.rateCard.afterHours.calloutFee = v ?? 0))} />
            </Field>
            <Field label="After-hours hourly rate">
              <MoneyInput value={c.afterHours.hourlyRate} onChange={(v) => up((x) => void (x.rateCard.afterHours.hourlyRate = v ?? 0))} />
            </Field>
          </div>
          <Field label="A visit that runs past closing time…">
            <Select value={c.afterHours.mode} onChange={({ target: { value } }) => up((x) => void (x.rateCard.afterHours.mode = value as 'by_start' | 'split'))}>
              <option value="by_start">is charged at the rate it started in</option>
              <option value="split">is split: normal rate until closing, after-hours rate after</option>
            </Select>
          </Field>
          <Check checked={c.afterHours.appliesToOffsite} onChange={(v) => up((x) => void (x.rateCard.afterHours.appliesToOffsite = v))} label="Also apply to off-site work" />
          <Check checked={c.holidaysAreAfterHours} onChange={(v) => up((x) => void (x.rateCard.holidaysAreAfterHours = v))} label="Public holidays count as after hours" hint="SA public holidays are built in (incl. Easter and Sunday→Monday)." />
        </>
      ) : null}

      <div className="label">Emergency</div>
      <Check checked={c.emergency.enabled} onChange={(v) => up((x) => void (x.rateCard.emergency.enabled = v))} label="Offer emergency call-outs" />
      {c.emergency.enabled ? (
        <div className="grid2">
          <Field label="Emergency call-out">
            <MoneyInput value={c.emergency.calloutFee} onChange={(v) => up((x) => void (x.rateCard.emergency.calloutFee = v ?? 0))} />
          </Field>
          <Field label="Emergency hourly rate">
            <MoneyInput value={c.emergency.hourlyRate} onChange={(v) => up((x) => void (x.rateCard.emergency.hourlyRate = v ?? 0))} />
          </Field>
        </div>
      ) : null}

      <div className="label">VAT</div>
      <Check checked={c.vat.registered} onChange={(v) => up((x) => void (x.rateCard.vat.registered = v))} label="I'm VAT registered" hint="Adds VAT to invoices and titles them “Tax invoice”." />
      {c.vat.registered ? <SNum label="VAT rate (%)" value={Math.round(c.vat.rate * 1000) / 10} min={0} max={30} onSave={(v) => up((x) => void (x.rateCard.vat.rate = v / 100))} /> : null}
      <SText label="Currency symbol" value={c.currencySymbol} maxLength={4} onSave={(v) => up((x) => void (x.rateCard.currencySymbol = v || 'R'))} />
    </>
  );
}

function HoursSettings({ s }: { s: AppSettings }) {
  const order = [1, 2, 3, 4, 5, 6, 0];
  return (
    <>
      <div className="tiny muted">Work outside these hours (and on closed days) is charged at after-hours rates, and free-slot suggestions stay inside them.</div>
      {order.map((d) => {
        const h = s.rateCard.businessHours[d] ?? null;
        return (
          <div key={d} className="row">
            <label className="check" style={{ width: 120 }}>
              <input
                type="checkbox"
                checked={!!h}
                onChange={({ target: { checked } }) => up((x) => void (x.rateCard.businessHours[d] = checked ? { open: '08:00', close: '17:00' } : null))}
              />
              <span>{DAY_NAMES[d]}</span>
            </label>
            {h ? (
              <>
                <Input type="time" value={h.open} onChange={({ target: { value } }) => up((x) => void (x.rateCard.businessHours[d] = { ...h, open: value }))} style={{ width: 120 }} />
                <span>–</span>
                <Input type="time" value={h.close} onChange={({ target: { value } }) => up((x) => void (x.rateCard.businessHours[d] = { ...h, close: value }))} style={{ width: 120 }} />
              </>
            ) : (
              <span className="muted small">closed</span>
            )}
          </div>
        );
      })}
    </>
  );
}

function InvoiceSettings({ s }: { s: AppSettings }) {
  const example = formatDocNumber(s.invoice.numberFormat, { seq: s.invoice.nextSeq, clientSeq: 3, clientCode: 'BOTHM', date: new Date() });
  return (
    <>
      <SText
        label="Invoice number format"
        value={s.invoice.numberFormat}
        onSave={(v) => up((x) => void (x.invoice.numberFormat = v || 'STT-{CLIENT}-{CSEQ:3}'))}
        hint={
          <>
            Example: <b>{example}</b> (Mrs Botha's 3rd invoice). Tokens: {'{CLIENT}'} client code, {'{CSEQ:3}'} that client's invoice count, {'{SEQ:4}'} overall running
            number, {'{YYYY}'} {'{YY}'} {'{MM}'} date.
          </>
        }
      />
      <div className="grid2">
        <SNum label="Next overall number" value={s.invoice.nextSeq} min={1} onSave={(v) => up((x) => void (x.invoice.nextSeq = Math.round(v)))} />
        <SNum label="Payment terms (days)" value={s.invoice.termsDays} min={0} max={120} onSave={(v) => up((x) => void (x.invoice.termsDays = Math.round(v)))} />
      </div>
      <Check
        checked={s.invoice.showSessionTimes}
        onChange={(v) => up((x) => void (x.invoice.showSessionTimes = v))}
        label="Show visit dates & times on invoices"
        hint="e.g. “Tue 3 Dec, 14:02–15:22 · 1h 20m → 2 hours (per hour or part thereof)”"
      />
      <SArea label="Footer" rows={2} value={s.invoice.footer} onSave={(v) => up((x) => void (x.invoice.footer = v))} />
    </>
  );
}

function ScheduleSettings({ s }: { s: AppSettings }) {
  const sc = s.schedule;
  return (
    <>
      <div className="grid2">
        <Field label="Calendar shows from">
          <Input type="time" value={sc.dayStart} onChange={({ target: { value } }) => up((x) => void (x.schedule.dayStart = value))} />
        </Field>
        <Field label="…until">
          <Input type="time" value={sc.dayEnd} onChange={({ target: { value } }) => up((x) => void (x.schedule.dayEnd = value))} />
        </Field>
      </div>
      <div className="grid3">
        <Field label="Usual visit length">
          <Select value={sc.defaultDurationMin} onChange={({ target: { value } }) => up((x) => void (x.schedule.defaultDurationMin = Number(value)))}>
            {[30, 45, 60, 90, 120, 180].map((m) => (
              <option key={m} value={m}>
                {formatDuration(m)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Travel buffer">
          <Select value={sc.bufferMin} onChange={({ target: { value } }) => up((x) => void (x.schedule.bufferMin = Number(value)))}>
            {[0, 15, 20, 30, 45, 60].map((m) => (
              <option key={m} value={m}>
                {m ? `${m} min` : 'none'}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Start times on">
          <Select value={sc.slotStepMin} onChange={({ target: { value } }) => up((x) => void (x.schedule.slotStepMin = Number(value)))}>
            <option value={15}>:15s</option>
            <option value={30}>:30s</option>
            <option value={60}>the hour</option>
          </Select>
        </Field>
      </div>
      <Check
        checked={sc.slotsWithinBusinessHours}
        onChange={(v) => up((x) => void (x.schedule.slotsWithinBusinessHours = v))}
        label="Only suggest free slots within business hours"
        hint="Otherwise uses the calendar hours above."
      />
    </>
  );
}

function TemplateSettings({ s }: { s: AppSettings }) {
  const [key, setKey] = useState<TemplateKey>('confirmAppointment');
  return (
    <>
      <div className="chips">
        {(Object.keys(TEMPLATE_LABELS) as TemplateKey[]).map((k) => (
          <Chip key={k} active={key === k} onClick={() => setKey(k)}>
            {TEMPLATE_LABELS[k]}
          </Chip>
        ))}
      </div>
      <SArea key={key} label={TEMPLATE_LABELS[key]} rows={6} value={s.templates[key]} onSave={(v) => up((x) => void (x.templates[key] = v))} />
      <div className="tiny muted">
        Placeholders: {'{referAs}'} (how they like to be addressed), {'{myName}'}, {'{business}'}, {'{date}'}, {'{time}'}, {'{eta}'}, {'{invoiceNumber}'}, {'{amount}'}, {'{dueDate}'},{' '}
        {'{lines}'}, {'{balance}'}
      </div>
      <Button size="sm" variant="ghost" onClick={() => up((x) => void (x.templates[key] = DEFAULT_TEMPLATES[key]))}>
        Reset to default
      </Button>
    </>
  );
}

function AiSettings() {
  const prefs = usePrefs();
  return (
    <>
      <div className="small">
        The built-in search already understands questions like “afternoon RAM upgrade in Amber Valley last year for a female client” without internet. Optionally,
        Claude (Anthropic's AI) can interpret harder questions. <b>Only the question you type or say is sent</b> — never client names, notes or passwords from your
        database; matching still happens on this phone.
      </div>
      <SText
        label="Anthropic API key"
        type="password"
        autoComplete="off"
        value={prefs.anthropicKey}
        placeholder="sk-ant-…"
        onSave={(v) => setPrefs({ anthropicKey: v.trim() })}
        hint="Stored on this device only (never synced). Get one at console.anthropic.com and set a monthly spend limit."
      />
      <Check checked={prefs.aiSearch} onChange={(v) => setPrefs({ aiSearch: v })} label="Use Claude for search questions" />
      <div className="tiny muted">
        Uses Claude Opus 5.5 with Anthropic's server-side fallbacks enabled: if the model declines a request, Anthropic automatically retries it on a fallback model. If
        AI is unavailable or offline, the built-in search is used.
      </div>
    </>
  );
}

function VaultSettings({ s }: { s: AppSettings }) {
  const [oldP, setOldP] = useState('');
  const [newP, setNewP] = useState('');
  const [newP2, setNewP2] = useState('');
  const [busy, setBusy] = useState(false);
  if (!s.vault.check) return <VaultGate>{null}</VaultGate>;
  return (
    <>
      <Field label="Lock the vault after">
        <Select value={s.vault.autoLockMinutes} onChange={({ target: { value } }) => up((x) => void (x.vault.autoLockMinutes = Number(value)))}>
          {[2, 5, 10, 15, 30, 60].map((m) => (
            <option key={m} value={m}>
              {m} minutes of inactivity
            </option>
          ))}
        </Select>
      </Field>
      <div className="label">Change passphrase</div>
      <Input type="password" autoComplete="current-password" placeholder="Current passphrase" value={oldP} onChange={(e) => setOldP(e.target.value)} />
      <Input type="password" autoComplete="new-password" placeholder="New passphrase (min. 6)" value={newP} onChange={(e) => setNewP(e.target.value)} />
      <Input type="password" autoComplete="new-password" placeholder="New passphrase again" value={newP2} onChange={(e) => setNewP2(e.target.value)} />
      <Button
        busy={busy}
        disabled={!oldP || newP.length < 6 || newP !== newP2}
        onClick={async () => {
          setBusy(true);
          try {
            await changePassphrase(oldP, newP);
            toast('Passphrase changed — all entries re-encrypted', 'success');
            setOldP('');
            setNewP('');
            setNewP2('');
          } catch (e) {
            toast(e instanceof Error ? e.message : 'Failed', 'error');
          } finally {
            setBusy(false);
          }
        }}
      >
        Change passphrase
      </Button>
      <div className="callout small">If you forget the passphrase, saved passwords can't be recovered — not even from the cloud.</div>
    </>
  );
}

function DataSettings() {
  const [photos, setPhotos] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [est, setEst] = useState<{ usage: number; quota: number; persisted: boolean } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    void storageEstimate().then(setEst);
  }, []);
  const mb = (b: number) => `${(b / 1024 / 1024).toFixed(1)} MB`;
  return (
    <>
      <div className="small">A backup file contains everything on this device (vault entries stay encrypted). Keep one in Google Drive now and then.</div>
      <Check checked={photos} onChange={setPhotos} label="Include photos (bigger file)" />
      <div className="row wrap">
        <Button
          busy={busy === 'export'}
          onClick={async () => {
            setBusy('export');
            try {
              const blob = await exportBackup(photos);
              const a = document.createElement('a');
              a.href = URL.createObjectURL(blob);
              a.download = `stone-table-desk-backup-${toISODate(new Date())}.json`;
              a.click();
              setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
            } finally {
              setBusy(null);
            }
          }}
        >
          ⬇ Download backup
        </Button>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          hidden
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (!f || !confirm('Merge this backup into the app? Newer records win; nothing is deleted.')) return;
            setBusy('import');
            try {
              const r = await importBackup(f);
              toast(`Restored ${r.records} records and ${r.photos} photos`, 'success');
            } catch (err) {
              toast(err instanceof Error ? err.message : 'Not a valid backup file', 'error');
            } finally {
              setBusy(null);
            }
          }}
        />
        <Button busy={busy === 'import'} onClick={() => fileRef.current?.click()}>
          ⬆ Restore from backup
        </Button>
      </div>
      {est ? (
        <div className="row wrap small">
          <span>
            Using {mb(est.usage)} of {mb(est.quota)}
          </span>
          <Badge tone={est.persisted ? 'good' : 'warning'}>{est.persisted ? 'Protected storage' : 'Storage may be cleared by the browser'}</Badge>
          {!est.persisted ? (
            <Button
              size="sm"
              variant="ghost"
              onClick={async () => {
                const ok = await navigator.storage?.persist?.();
                toast(ok ? 'Storage protected' : 'Install the app to the home screen to protect storage', ok ? 'success' : 'info');
                setEst(await storageEstimate());
              }}
            >
              Protect
            </Button>
          ) : null}
        </div>
      ) : null}
      <div className="label">Danger zone</div>
      <Button
        variant="danger"
        onClick={async () => {
          if (!confirm('Erase ALL data on this device? Anything not synced or backed up will be lost.')) return;
          if (prompt('Type ERASE to confirm') !== 'ERASE') return;
          await eraseEverything();
          location.reload();
        }}
      >
        Erase everything on this device
      </Button>
    </>
  );
}

function AppearanceSettings() {
  const prefs = usePrefs();
  return (
    <div className="chips">
      {(
        [
          ['auto', 'Match phone'],
          ['dark', 'Dark'],
          ['light', 'Light'],
        ] as const
      ).map(([id, label]) => (
        <Chip key={id} active={prefs.theme === id} onClick={() => setPrefs({ theme: id })}>
          {label}
        </Chip>
      ))}
    </div>
  );
}

