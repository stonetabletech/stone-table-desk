import { useRef } from 'react';
import { useDictation } from '../lib/speech';
import { IconMic } from './icons';
import { cx } from './ui';

/** Mic button that dictates into a text value (appends; never replaces what you typed). */
export function MicButton({ onText, continuous = true, title = 'Dictate' }: { onText: (text: string) => void; continuous?: boolean; title?: string }) {
  const d = useDictation({ onFinal: onText, continuous });
  if (!d.supported) return null;
  return (
    <button type="button" className={cx('mic', d.listening && 'on')} onClick={d.toggle} title={d.error ?? title} aria-pressed={d.listening}>
      <IconMic />
    </button>
  );
}

/** Textarea with dictation, showing the words being heard live. */
export function DictationArea({
  value,
  onChange,
  placeholder,
  rows = 3,
  autoFocus,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  rows?: number;
  autoFocus?: boolean;
}) {
  const valueRef = useRef(value);
  valueRef.current = value;
  const d = useDictation({
    onFinal: (t) => {
      const cur = valueRef.current;
      const joined = cur && !/\s$/.test(cur) ? `${cur} ${t}` : `${cur}${t}`;
      onChange(capitalise(joined));
    },
  });
  return (
    <div className="stack-sm">
      <div className="row top">
        <textarea className="textarea grow" rows={rows} value={value} placeholder={placeholder} autoFocus={autoFocus} onChange={(e) => onChange(e.target.value)} />
        {d.supported ? (
          <button type="button" className={cx('mic', d.listening && 'on')} onClick={d.toggle} aria-pressed={d.listening} title="Dictate">
            <IconMic />
          </button>
        ) : null}
      </div>
      {d.listening ? <div className="small muted">🎙️ {d.interim || 'Listening…'}</div> : null}
      {d.error ? <div className="small" style={{ color: 'var(--critical)' }}>{d.error}</div> : null}
    </div>
  );
}

function capitalise(s: string) {
  return s.length ? s[0]!.toUpperCase() + s.slice(1) : s;
}
