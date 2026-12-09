import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { emptyPerson, formatAddress } from '@stt/core';
import { Page } from '../../app/Page';
import { useClient } from '../../data/hooks';
import { clientsRepo } from '../../data/repos';
import { addressForNavigation, blankClient, saveClient, type ClientDraft } from '../../services/clients';
import { PersonFields } from '../../components/PersonFields';
import { AddressFields } from '../../components/AddressFields';
import { MapPin } from '../../components/MapPin';
import { Button, Check, Field, Input, MoneyInput, Section, Select, TextArea } from '../../components/ui';
import { toast } from '../../lib/events';
import { useSettings } from '../../data/settings';
import { isGoogleConfigured } from '../../integrations/google/auth';
import { fillFromContact } from '../../integrations/google/contacts';
import { GoogleContactPicker } from './GoogleContactPicker';

export function ClientEditPage() {
  const { id } = useParams();
  const existing = useClient(id);
  const nav = useNavigate();
  const [draft, setDraft] = useState<ClientDraft | null>(id ? null : blankClient());
  const [busy, setBusy] = useState(false);
  const [picker, setPicker] = useState(false);
  const settings = useSettings();

  useEffect(() => {
    if (id && existing && !draft) setDraft(structuredClone(existing));
  }, [id, existing, draft]);

  if (id && existing === null) return <Page title="Client not found" back>{null}</Page>;
  if (!draft) return <Page title="Loading…" back>{null}</Page>;

  const set = <K extends keyof ClientDraft>(k: K, v: ClientDraft[K]) => setDraft({ ...draft, [k]: v });

  const save = async () => {
    if (!draft.firstName.trim() && !draft.companyName?.trim()) return toast('Enter at least a first name', 'error');
    setBusy(true);
    try {
      const saved = await saveClient(draft);
      toast('Client saved', 'success');
      nav(`/clients/${saved.id}`, { replace: true });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Page
      title={id ? 'Edit client' : 'New client'}
      back
      actions={
        <Button variant="primary" size="sm" onClick={save} busy={busy}>
          Save
        </Button>
      }
    >
      <div className="stack">
        {isGoogleConfigured() ? (
          draft.google?.resourceName ? (
            <div className="callout small row wrap">
              <span className="grow">
                🔗 Linked to a Google contact.{' '}
                {settings.google.autoPushContacts
                  ? 'Changes you save here update the contact, and changes made in Google come back here.'
                  : 'Changes made in Google come back here. Sending changes to Google is switched off in Settings.'}
              </span>
              {!id ? (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setDraft(blankClient());
                    setPicker(true);
                  }}
                >
                  Choose a different contact
                </Button>
              ) : null}
            </div>
          ) : (
            <Button block onClick={() => setPicker(true)}>
              📇 {id ? 'Link to a Google contact' : 'Choose from Google Contacts'}
            </Button>
          )
        ) : null}
        <GoogleContactPicker
          open={picker}
          onClose={() => setPicker(false)}
          onPick={(p) => {
            setDraft(fillFromContact(p, draft));
            setPicker(false);
            toast(id ? 'Linked. Details only Google had were added.' : 'Filled in from Google Contacts', 'success');
          }}
        />
        <div className="card stack">
          <div className="row wrap">
            <Select aria-label="Client type" value={draft.kind} onChange={(e) => set('kind', e.target.value as ClientDraft['kind'])} style={{ width: 'auto' }}>
              <option value="person">Private person</option>
              <option value="business">Business</option>
            </Select>
            <Select aria-label="Status" value={draft.status} onChange={(e) => set('status', e.target.value as ClientDraft['status'])} style={{ width: 'auto' }}>
              <option value="active">Active client</option>
              <option value="lead">Lead / enquiry</option>
              <option value="inactive">Inactive</option>
            </Select>
          </div>
          {draft.kind === 'business' ? (
            <div className="grid2">
              <Field label="Company name">
                <Input value={draft.companyName ?? ''} onChange={(e) => set('companyName', e.target.value)} />
              </Field>
              <Field label="VAT number">
                <Input value={draft.vatNumber ?? ''} onChange={(e) => set('vatNumber', e.target.value)} />
              </Field>
            </div>
          ) : null}
          <PersonFields value={draft} onChange={(p) => setDraft({ ...draft, ...p })} />
          <Field label="Wedding anniversary">
            <Input type="date" value={draft.anniversary ?? ''} onChange={(e) => set('anniversary', e.target.value)} />
          </Field>
        </div>

        <Section
          title="Spouse / partner"
          right={
            draft.spouse ? (
              <Button size="sm" variant="ghost" onClick={() => set('spouse', null)}>
                Remove
              </Button>
            ) : null
          }
        >
          {draft.spouse ? (
            <div className="card">
              <PersonFields compact value={draft.spouse} onChange={(p) => set('spouse', p)} />
            </div>
          ) : (
            <Button block onClick={() => set('spouse', { ...emptyPerson(), lastName: draft.lastName })}>
              + Add spouse / partner
            </Button>
          )}
        </Section>

        <Section title="Where they live">
          <div className="card stack">
            <AddressFields value={draft.physicalAddress} onChange={(a) => set('physicalAddress', a)} />
            <div className="label">Exact spot on the map</div>
            <MapPin editable tall pin={draft.pin} address={addressForNavigation(draft)} onChange={(p) => set('pin', p)} />
            <Field label="How to find the house" hint="Shown when you navigate there.">
              <TextArea rows={2} value={draft.directions ?? ''} onChange={(e) => set('directions', e.target.value)} placeholder="Third cottage past the dam, green door" />
            </Field>
            <Field label="Access notes" hint="Gate codes, dogs, parking, who has the key…">
              <TextArea rows={2} value={draft.accessNotes ?? ''} onChange={(e) => set('accessNotes', e.target.value)} />
            </Field>
          </div>
        </Section>

        <Section title="Postal address">
          <div className="card stack">
            <Check checked={draft.postalSameAsPhysical ?? true} onChange={(v) => set('postalSameAsPhysical', v)} label="Same as physical address" />
            {draft.postalSameAsPhysical === false ? <AddressFields value={draft.postalAddress} onChange={(a) => set('postalAddress', a)} /> : null}
          </div>
        </Section>

        <Section title="Billing">
          <div className="card stack">
            <div className="tiny muted">Leave blank to use your standard rates from Settings.</div>
            <div className="grid3">
              <Field label="Hourly rate">
                <MoneyInput value={draft.rates?.hourlyRate} onChange={(v) => set('rates', { ...draft.rates, hourlyRate: v })} placeholder="standard" />
              </Field>
              <Field label="Off-site rate">
                <MoneyInput value={draft.rates?.offsiteHourlyRate} onChange={(v) => set('rates', { ...draft.rates, offsiteHourlyRate: v })} placeholder="standard" />
              </Field>
              <Field label="Call-out fee">
                <MoneyInput value={draft.rates?.calloutFee} onChange={(v) => set('rates', { ...draft.rates, calloutFee: v })} placeholder="standard" />
              </Field>
            </div>
            <div className="grid2">
              <Field label="Payment terms (days)">
                <Input
                  inputMode="numeric"
                  value={draft.paymentTermsDays ?? ''}
                  placeholder="standard"
                  onChange={(e) => set('paymentTermsDays', e.target.value ? Number(e.target.value) : null)}
                />
              </Field>
              <Field label="Invoices go to (email)">
                <Input type="email" value={draft.billingEmail ?? ''} onChange={(e) => set('billingEmail', e.target.value)} placeholder="e.g. their son's email" />
              </Field>
            </div>
            <Field label="Prefers to be contacted by">
              <Select value={draft.preferredContact ?? ''} onChange={(e) => set('preferredContact', (e.target.value || undefined) as ClientDraft['preferredContact'])}>
                <option value="">—</option>
                <option value="call">Phone call</option>
                <option value="whatsapp">WhatsApp</option>
                <option value="sms">SMS</option>
                <option value="email">Email</option>
              </Select>
            </Field>
          </div>
        </Section>

        <Section title="Other">
          <div className="card stack">
            <Field label="Tags" hint="Comma separated, e.g. retirement village, VIP, slow payer">
              <Input
                value={(draft.tags ?? []).join(', ')}
                onChange={(e) =>
                  set(
                    'tags',
                    e.target.value.split(',').map((t) => t.trimStart()),
                  )
                }
                onBlur={() => set('tags', (draft.tags ?? []).map((t) => t.trim()).filter(Boolean))}
              />
            </Field>
            <Field label="Referred by">
              <Input value={draft.referredBy ?? ''} onChange={(e) => set('referredBy', e.target.value)} />
            </Field>
            <Field label="Notes">
              <TextArea rows={3} value={draft.notes ?? ''} onChange={(e) => set('notes', e.target.value)} />
            </Field>
          </div>
        </Section>

        <Button variant="primary" size="lg" block onClick={save} busy={busy}>
          Save client
        </Button>
        {id ? (
          <Button
            variant="danger"
            block
            onClick={async () => {
              if (!confirm(`Delete ${draft.firstName} ${draft.lastName ?? ''}? Their history stays in your backups.`)) return;
              await clientsRepo.remove(id);
              toast('Client deleted');
              nav('/clients', { replace: true });
            }}
          >
            Delete client
          </Button>
        ) : null}
        {draft.physicalAddress ? <div className="tiny muted center">{formatAddress(draft.physicalAddress)}</div> : null}
      </div>
    </Page>
  );
}
