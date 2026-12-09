import {
  createContext,
  useContext,
  useEffect,
  useId,
  useState,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';
import { centsToInput, formatMoney, parseMoney, type Cents } from '@stt/core';
import { on, toast, type AppEvents } from '../lib/events';
import { settingsSnapshot } from '../data/settings';

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

export function money(c: Cents | null | undefined): string {
  return formatMoney(c ?? 0, settingsSnapshot().rateCard.currencySymbol);
}

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'danger' | 'ghost' | 'warn';
  size?: 'sm' | 'lg';
  block?: boolean;
  busy?: boolean;
};

export function Button({ variant, size, block, busy, className, children, disabled, type = 'button', ...rest }: BtnProps) {
  return (
    <button type={type} className={cx('btn', variant, size, block && 'block', className)} disabled={disabled || busy} {...rest}>
      {busy ? <span className="spinner" /> : children}
    </button>
  );
}

/** Inputs inside a Field are named by its label (for screen readers and autofill). */
const FieldLabelId = createContext<string | undefined>(undefined);

/** aria-labelledby pointing at the surrounding Field's label, unless the control names itself. */
function useFieldLabel(own: { 'aria-label'?: string; 'aria-labelledby'?: string; id?: string }): string | undefined {
  const id = useContext(FieldLabelId);
  return own['aria-label'] || own['aria-labelledby'] ? undefined : id;
}

export function Field({ label, hint, children, className }: { label: string; hint?: ReactNode; children: ReactNode; className?: string }) {
  const id = useId();
  return (
    <div className={cx('field', className)}>
      <label id={id}>{label}</label>
      <FieldLabelId.Provider value={id}>{children}</FieldLabelId.Provider>
      {hint ? <span className="hint">{hint}</span> : null}
    </div>
  );
}

export function Input({ className, ...p }: InputHTMLAttributes<HTMLInputElement>) {
  const labelledBy = useFieldLabel(p);
  return <input className={cx('input', className)} aria-labelledby={labelledBy} {...p} />;
}
export function TextArea({ className, ...p }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const labelledBy = useFieldLabel(p);
  return <textarea className={cx('textarea', className)} aria-labelledby={labelledBy} {...p} />;
}
export function Select({ className, ...p }: SelectHTMLAttributes<HTMLSelectElement>) {
  const labelledBy = useFieldLabel(p);
  return <select className={cx('select', className)} aria-labelledby={labelledBy} {...p} />;
}

export function Check({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label: ReactNode; hint?: ReactNode }) {
  return (
    <label className="check">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>
        {label}
        {hint ? <div className="tiny muted">{hint}</div> : null}
      </span>
    </label>
  );
}

/** Money field: shows rands, stores cents. */
export function MoneyInput({
  value,
  onChange,
  placeholder,
  className,
  'aria-label': ariaLabel,
}: {
  value: Cents | null | undefined;
  onChange: (c: Cents | null) => void;
  placeholder?: string;
  className?: string;
  'aria-label'?: string;
}) {
  const labelledBy = useFieldLabel({ 'aria-label': ariaLabel });
  const [text, setText] = useState(centsToInput(value));
  useEffect(() => setText(centsToInput(value)), [value]);
  return (
    <div className="input-group">
      <span className="btn ghost sm" aria-hidden>
        {settingsSnapshot().rateCard.currencySymbol}
      </span>
      <input
        className={cx('input', 'num', className)}
        aria-label={ariaLabel}
        aria-labelledby={labelledBy}
        inputMode="decimal"
        value={text}
        placeholder={placeholder ?? '0.00'}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => {
          const c = text.trim() ? parseMoney(text) : null;
          onChange(c);
          setText(centsToInput(c));
        }}
      />
    </div>
  );
}

export function Chip({ active, onClick, children }: { active?: boolean; onClick?: () => void; children: ReactNode }) {
  return (
    <button type="button" className={cx('chip', active && 'active')} onClick={onClick}>
      {children}
    </button>
  );
}

export type Tone = 'good' | 'warning' | 'serious' | 'critical' | 'accent' | undefined;

export function Badge({ tone, children }: { tone?: Tone; children: ReactNode }) {
  return (
    <span className={cx('badge', tone)}>
      {tone && tone !== 'accent' ? <span className="dot" /> : null}
      {children}
    </span>
  );
}

export function Empty({ icon = '🗂️', title, children }: { icon?: string; title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <div className="big">{icon}</div>
      <div className="bold">{title}</div>
      {children ? <div className="small mt">{children}</div> : null}
    </div>
  );
}

export function Section({ title, right, children }: { title: string; right?: ReactNode; children: ReactNode }) {
  return (
    <section>
      <div className="row between">
        <div className="section-title">{title}</div>
        {right}
      </div>
      {children}
    </section>
  );
}

export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: { id: T; label: string; count?: number }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="tabs" role="tablist">
      {tabs.map((t) => (
        <button key={t.id} role="tab" aria-selected={t.id === value} className={cx(t.id === value && 'active')} onClick={() => onChange(t.id)}>
          {t.label}
          {t.count ? <span className="count">{t.count}</span> : null}
        </button>
      ))}
    </div>
  );
}

export function Sheet({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title?: ReactNode; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    if (!open) return;
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="sheet-wrap" onClick={onClose}>
      <div className="sheet" style={wide ? { maxWidth: 820 } : undefined} onClick={(e) => e.stopPropagation()} role="dialog" aria-modal>
        <div className="grabber" />
        {title ? (
          <div className="sheet-head">
            <h2>{title}</h2>
            <button className="btn ghost sm" onClick={onClose} aria-label="Close">
              ✕
            </button>
          </div>
        ) : null}
        {children}
      </div>
    </div>
  );
}

export function KPI({ label, value, sub, onClick }: { label: string; value: ReactNode; sub?: ReactNode; onClick?: () => void }) {
  return (
    <div className="kpi" onClick={onClick} role={onClick ? 'button' : undefined}>
      <div className="k-label">{label}</div>
      <div className="k-value">{value}</div>
      {sub ? <div className="k-sub">{sub}</div> : null}
    </div>
  );
}

export function Spinner() {
  return <span className="spinner" aria-label="Loading" />;
}

export function Toasts() {
  const [items, setItems] = useState<(AppEvents['toast'] & { id: number })[]>([]);
  useEffect(
    () =>
      on('toast', (t) => {
        const id = Date.now() + Math.random();
        setItems((x) => [...x.slice(-2), { ...t, id }]);
        setTimeout(() => setItems((x) => x.filter((i) => i.id !== id)), t.action ? 8000 : 3500);
      }),
    [],
  );
  return (
    <div className="toasts">
      {items.map((t) => (
        <div key={t.id} className={cx('toast', t.tone)}>
          <span className="grow">{t.message}</span>
          {t.action ? (
            <button
              onClick={() => {
                t.action!.run();
                setItems((x) => x.filter((i) => i.id !== t.id));
              }}
            >
              {t.action.label}
            </button>
          ) : null}
        </div>
      ))}
    </div>
  );
}

/** Copy to clipboard with a toast. */
export async function copyText(text: string, label = 'Copied'): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    toast(label, 'success');
  } catch {
    window.prompt('Copy this:', text);
  }
}
