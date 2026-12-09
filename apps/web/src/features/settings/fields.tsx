/** Settings inputs that save when you leave the field (not on every keystroke). */
import { useEffect, useState, type InputHTMLAttributes, type ReactNode } from 'react';
import { Field, Input, TextArea } from '../../components/ui';

type InputProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>;

export function SText({ label, value, onSave, hint, ...rest }: { label: string; value: string; onSave: (v: string) => void; hint?: ReactNode } & InputProps) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  return (
    <Field label={label} hint={hint}>
      <Input {...rest} value={v} onChange={(e) => setV(e.target.value)} onBlur={() => v !== value && onSave(v)} />
    </Field>
  );
}

export function SNum({ label, value, onSave, hint, min, max }: { label: string; value: number; onSave: (v: number) => void; hint?: ReactNode; min?: number; max?: number }) {
  const [v, setV] = useState(String(value));
  useEffect(() => setV(String(value)), [value]);
  return (
    <Field label={label} hint={hint}>
      <Input
        inputMode="decimal"
        value={v}
        onChange={(e) => setV(e.target.value)}
        onBlur={() => {
          let n = Number(v.replace(',', '.'));
          if (!Number.isFinite(n)) n = value;
          if (min !== undefined) n = Math.max(min, n);
          if (max !== undefined) n = Math.min(max, n);
          setV(String(n));
          if (n !== value) onSave(n);
        }}
      />
    </Field>
  );
}

export function SArea({ label, value, onSave, hint, rows = 3 }: { label: string; value: string; onSave: (v: string) => void; hint?: ReactNode; rows?: number }) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  return (
    <Field label={label} hint={hint}>
      <TextArea rows={rows} value={v} onChange={(e) => setV(e.target.value)} onBlur={() => v !== value && onSave(v)} />
    </Field>
  );
}
