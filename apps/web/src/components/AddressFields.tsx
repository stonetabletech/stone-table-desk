import type { Address } from '@stt/core';
import { Field, Input } from './ui';

export function AddressFields({ value, onChange }: { value: Address | undefined; onChange: (a: Address) => void }) {
  const a = value ?? {};
  const set = (k: keyof Address) => (e: { target: { value: string } }) => onChange({ ...a, [k]: e.target.value });
  return (
    <div className="stack-sm">
      <div className="grid2">
        <Field label="Estate / complex / village">
          <Input value={a.complex ?? ''} onChange={set('complex')} placeholder="Amber Valley" />
        </Field>
        <Field label="Unit / house no.">
          <Input value={a.unit ?? ''} onChange={set('unit')} placeholder="Cottage 14" />
        </Field>
      </div>
      <Field label="Street">
        <Input value={a.street ?? ''} onChange={set('street')} placeholder="12 Main Road" />
      </Field>
      <div className="grid3">
        <Field label="Suburb">
          <Input value={a.suburb ?? ''} onChange={set('suburb')} />
        </Field>
        <Field label="City / town">
          <Input value={a.city ?? ''} onChange={set('city')} />
        </Field>
        <Field label="Postal code">
          <Input inputMode="numeric" value={a.postalCode ?? ''} onChange={set('postalCode')} />
        </Field>
      </div>
      <Field label="Province">
        <Input value={a.province ?? ''} onChange={set('province')} />
      </Field>
    </div>
  );
}
