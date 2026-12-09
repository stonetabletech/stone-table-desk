import type { Address, Client, Gender, PersonDetails } from './types';
import { nextAnniversary, startOfDay, daysBetween, yearsSince } from './dates';

export const TITLES = ['Mr', 'Mrs', 'Ms', 'Miss', 'Dr', 'Prof', 'Rev', 'Adv', 'Sir', 'Lady', 'Dame', 'Mx'];

export function fullName(p: Pick<PersonDetails, 'title' | 'firstName' | 'lastName'> | null | undefined, withTitle = false): string {
  if (!p) return '';
  return [withTitle ? p.title : '', p.firstName, p.lastName].filter(Boolean).join(' ').trim();
}

/** Name to show in lists: company for businesses, otherwise "First Last". */
export function clientName(c: Pick<Client, 'kind' | 'companyName' | 'title' | 'firstName' | 'lastName'> | null | undefined): string {
  if (!c) return 'Unknown client';
  if (c.kind === 'business' && c.companyName) return c.companyName;
  return fullName(c) || c.companyName || 'Unnamed client';
}

/** How to address the person: their stated preference, else "Mrs Botha", else first name. */
export function referTo(p: Pick<PersonDetails, 'referAs' | 'title' | 'firstName' | 'lastName'> | null | undefined): string {
  if (!p) return '';
  if (p.referAs?.trim()) return p.referAs.trim();
  if (p.title && p.lastName) return `${p.title} ${p.lastName}`;
  return p.firstName || p.lastName || '';
}

/** Suggestions for the "refer to as" field. */
export function referAsSuggestions(p: Pick<PersonDetails, 'title' | 'firstName' | 'lastName' | 'gender'>): string[] {
  const s = new Set<string>();
  if (p.title && p.lastName) s.add(`${p.title} ${p.lastName}`);
  if (p.firstName) s.add(p.firstName);
  if (p.title && p.firstName) s.add(`${p.title} ${p.firstName}`);
  if (p.gender === 'female' || ['Mrs', 'Ms', 'Miss', 'Lady'].includes(p.title ?? '')) {
    s.add("Ma'am");
    if (p.firstName) s.add(`Aunty ${p.firstName}`);
  }
  if (p.gender === 'male' || p.title === 'Mr') {
    s.add('Sir');
    if (p.firstName) s.add(`Uncle ${p.firstName}`);
  }
  if (p.title === 'Dr' && p.lastName) s.add(`Doctor ${p.lastName}`);
  return [...s];
}

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('');
}

export function genderFromTitle(title?: string): Gender {
  const t = (title ?? '').toLowerCase().replace('.', '');
  if (['mrs', 'ms', 'miss', 'lady', 'dame', 'mevrou', 'mev'].includes(t)) return 'female';
  if (['mr', 'sir', 'meneer'].includes(t)) return 'male';
  return '';
}

export function effectiveGender(p: Pick<PersonDetails, 'gender' | 'title'>): Gender {
  return p.gender || genderFromTitle(p.title);
}

/* ───────────── phone numbers (South Africa first) ───────────── */

/** "082 123 4567" → "27821234567" (digits only, international, no +). */
export function toInternational(num: string, countryCode = '27'): string {
  let d = num.replace(/[^\d+]/g, '');
  if (d.startsWith('+')) return d.slice(1);
  if (d.startsWith('00')) return d.slice(2);
  if (d.startsWith('0')) return countryCode + d.slice(1);
  return d;
}

export function telHref(num: string): string {
  return `tel:${num.replace(/[^\d+]/g, '')}`;
}

/** "0821234567" → "082 123 4567" */
export function prettyPhone(num: string): string {
  const d = num.replace(/\D/g, '');
  if (d.length === 10 && d.startsWith('0')) return `${d.slice(0, 3)} ${d.slice(3, 6)} ${d.slice(6)}`;
  if (d.length === 11 && d.startsWith('27')) return `+27 ${d.slice(2, 4)} ${d.slice(4, 7)} ${d.slice(7)}`;
  return num;
}

export function primaryPhone(p: Pick<PersonDetails, 'phones'> | null | undefined): string | undefined {
  return p?.phones?.find((x) => x.number)?.number;
}

export function whatsappPhone(p: Pick<PersonDetails, 'phones'> | null | undefined): string | undefined {
  return (p?.phones?.find((x) => x.whatsapp && x.number) ?? p?.phones?.find((x) => x.label === 'mobile' && x.number))?.number;
}

export function primaryEmail(p: Pick<PersonDetails, 'emails'> | null | undefined): string | undefined {
  return p?.emails?.find((x) => x.address)?.address;
}

/* ───────────── SA ID numbers ───────────── */

export interface SaIdInfo {
  valid: boolean;
  birthday?: string; // YYYY-MM-DD
  gender?: Gender;
  citizen?: boolean;
}

/** Decodes and validates (Luhn) a 13-digit South African ID number. */
export function decodeSaId(id: string, today: Date = new Date()): SaIdInfo {
  const d = id.replace(/\D/g, '');
  if (d.length !== 13) return { valid: false };
  let sum = 0;
  for (let i = 0; i < 13; i++) {
    let n = Number(d[12 - i]);
    if (i % 2 === 1) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
  }
  const yy = Number(d.slice(0, 2));
  const mm = Number(d.slice(2, 4));
  const dd = Number(d.slice(4, 6));
  const century = 2000 + yy > today.getFullYear() ? 1900 : 2000;
  const valid = sum % 10 === 0 && mm >= 1 && mm <= 12 && dd >= 1 && dd <= 31;
  return {
    valid,
    birthday: `${century + yy}-${d.slice(2, 4)}-${d.slice(4, 6)}`,
    gender: Number(d.slice(6, 10)) < 5000 ? 'female' : 'male',
    citizen: d[10] === '0',
  };
}

/* ───────────── addresses ───────────── */

export function formatAddress(a?: Address | null, multiline = false): string {
  if (!a) return '';
  const unitLine = [a.unit, a.complex].filter(Boolean).join(' ');
  const parts = [unitLine, a.street, a.suburb, a.city, a.province, a.postalCode]
    .map((x) => x?.trim() ?? '')
    .filter((x, i, all) => x && all.findIndex((y) => y.toLowerCase() === x.toLowerCase()) === i); // "Howick, Howick" → "Howick"
  return parts.join(multiline ? '\n' : ', ');
}

/** Places a client can be found by in search ("Amber Valley", "Howick"...). */
export function clientPlaces(c: Pick<Client, 'physicalAddress' | 'postalAddress'>): string[] {
  const a = c.physicalAddress;
  return [a?.complex, a?.suburb, a?.city, a?.street].filter((x): x is string => !!x && !!x.trim());
}

/* ───────────── birthdays & anniversaries ───────────── */

export interface UpcomingDate {
  clientId: string;
  who: string; // display name
  referAs: string;
  isSpouse: boolean;
  kind: 'birthday' | 'anniversary';
  date: Date;
  inDays: number;
  turning?: number | null;
}

export function upcomingDates(clients: Client[], from: Date = new Date(), withinDays = 14): UpcomingDate[] {
  const out: UpcomingDate[] = [];
  const today = startOfDay(from);
  const push = (c: Client, p: PersonDetails, isSpouse: boolean, kind: 'birthday' | 'anniversary', iso?: string) => {
    if (!iso) return;
    const next = nextAnniversary(iso, today);
    if (!next) return;
    const inDays = daysBetween(today, next);
    if (inDays > withinDays) return;
    const years = yearsSince(iso, next);
    out.push({
      clientId: c.id,
      who: fullName(p),
      referAs: referTo(p),
      isSpouse,
      kind,
      date: next,
      inDays,
      turning: years,
    });
  };
  for (const c of clients) {
    if (c.deletedAt || c.status === 'inactive') continue;
    push(c, c, false, 'birthday', c.birthday);
    if (c.spouse) push(c, c.spouse, true, 'birthday', c.spouse.birthday);
    push(c, c, false, 'anniversary', c.anniversary);
  }
  return out.sort((a, b) => a.inDays - b.inDays);
}

export function emptyPerson(): PersonDetails {
  return { firstName: '', phones: [{ label: 'mobile', number: '', whatsapp: true }], emails: [] };
}
