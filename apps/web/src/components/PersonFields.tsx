import { decodeSaId, referAsSuggestions, TITLES, type Email, type PersonDetails, type Phone } from '@stt/core';
import { Button, Chip, Field, Input, Select } from './ui';

/** Name, form of address, contact numbers, dates and ID — used for a client and their spouse. */
export function PersonFields({ value, onChange, compact }: { value: PersonDetails; onChange: (p: PersonDetails) => void; compact?: boolean }) {
  const set = <K extends keyof PersonDetails>(k: K, v: PersonDetails[K]) => onChange({ ...value, [k]: v });
  const suggestions = referAsSuggestions(value);
  const idInfo = value.idNumber ? decodeSaId(value.idNumber) : null;

  const setPhone = (i: number, p: Partial<Phone>) => set('phones', value.phones.map((x, j) => (j === i ? { ...x, ...p } : x)));
  const setEmail = (i: number, e: Partial<Email>) => set('emails', value.emails.map((x, j) => (j === i ? { ...x, ...e } : x)));

  return (
    <div className="stack">
      <div className="grid3">
        <Field label="Title">
          <Select value={value.title ?? ''} onChange={(e) => set('title', e.target.value)}>
            <option value="">—</option>
            {TITLES.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </Select>
        </Field>
        <Field label="First name">
          <Input value={value.firstName} onChange={(e) => set('firstName', e.target.value)} />
        </Field>
        <Field label="Surname">
          <Input value={value.lastName ?? ''} onChange={(e) => set('lastName', e.target.value)} />
        </Field>
      </div>

      <Field label="🗣️ How they like to be addressed" hint="Shown in big letters on their profile and used in every message you send them.">
        <Input value={value.referAs ?? ''} placeholder="e.g. Mrs Botha, Ma'am, John, Sir" onChange={(e) => set('referAs', e.target.value)} />
      </Field>
      {suggestions.length ? (
        <div className="chips">
          {suggestions.map((s) => (
            <Chip key={s} active={value.referAs === s} onClick={() => set('referAs', s)}>
              {s}
            </Chip>
          ))}
        </div>
      ) : null}

      <div className="grid2">
        <Field label="Nickname">
          <Input value={value.nickname ?? ''} onChange={(e) => set('nickname', e.target.value)} />
        </Field>
        <Field label="Gender">
          <Select value={value.gender ?? ''} onChange={(e) => set('gender', e.target.value as PersonDetails['gender'])}>
            <option value="">—</option>
            <option value="female">Female</option>
            <option value="male">Male</option>
            <option value="other">Other</option>
          </Select>
        </Field>
      </div>

      <div className="label">Phone numbers</div>
      {value.phones.map((p, i) => (
        <div key={i} className="row tight">
          <Select className="compact" aria-label="Number type" value={p.label} onChange={(e) => setPhone(i, { label: e.target.value })}>
            <option value="mobile">Mobile</option>
            <option value="home">Home</option>
            <option value="work">Work</option>
            <option value="other">Other</option>
          </Select>
          <Input className="grow" type="tel" inputMode="tel" autoComplete="off" aria-label="Phone number" value={p.number} onChange={(e) => setPhone(i, { number: e.target.value })} />
          <label className="check tiny" title="On WhatsApp">
            <input type="checkbox" checked={!!p.whatsapp} onChange={(e) => setPhone(i, { whatsapp: e.target.checked })} /> WA
          </label>
          <Button size="sm" variant="ghost" onClick={() => set('phones', value.phones.filter((_, j) => j !== i))} aria-label="Remove">
            ✕
          </Button>
        </div>
      ))}
      <Button size="sm" onClick={() => set('phones', [...value.phones, { label: 'mobile', number: '', whatsapp: false }])}>
        + Add number
      </Button>

      <div className="label">Email addresses</div>
      {value.emails.map((e, i) => (
        <div key={i} className="row tight">
          <Select className="compact" aria-label="Email type" value={e.label} onChange={(ev) => setEmail(i, { label: ev.target.value })}>
            <option value="home">Home</option>
            <option value="work">Work</option>
            <option value="other">Other</option>
          </Select>
          <Input className="grow" type="email" inputMode="email" autoComplete="off" aria-label="Email address" value={e.address} onChange={(ev) => setEmail(i, { address: ev.target.value })} />
          <Button size="sm" variant="ghost" onClick={() => set('emails', value.emails.filter((_, j) => j !== i))} aria-label="Remove">
            ✕
          </Button>
        </div>
      ))}
      <Button size="sm" onClick={() => set('emails', [...value.emails, { label: 'home', address: '' }])}>
        + Add email
      </Button>

      <div className="grid2">
        <Field label="Birthday">
          <Input type="date" value={value.birthday?.startsWith('--') ? '' : value.birthday ?? ''} onChange={(e) => set('birthday', e.target.value)} />
        </Field>
        <Field
          label="ID number"
          hint={idInfo ? (idInfo.valid ? `✓ Valid SA ID · born ${idInfo.birthday} · ${idInfo.gender}` : '⚠️ Not a valid SA ID number') : undefined}
        >
          <Input inputMode="numeric" value={value.idNumber ?? ''} onChange={(e) => set('idNumber', e.target.value)} />
        </Field>
      </div>
      {!compact ? (
        <Field label="Occupation / background">
          <Input value={value.occupation ?? ''} onChange={(e) => set('occupation', e.target.value)} placeholder="Retired teacher, ex-engineer…" />
        </Field>
      ) : (
        <Field label="Notes">
          <Input value={value.notes ?? ''} onChange={(e) => set('notes', e.target.value)} />
        </Field>
      )}
    </div>
  );
}
