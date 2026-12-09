import {
  clientName,
  decodeSaId,
  effectiveGender,
  formatAddress,
  makeClientCode,
  type Address,
  type Client,
} from '@stt/core';
import { db } from '../data/db';
import { clientsRepo } from '../data/repos';
import { enqueue } from '../sync/tasks';
import { settingsSnapshot } from '../data/settings';
import { isGoogleConfigured } from '../integrations/google/auth';

export type ClientDraft = Omit<Client, 'id' | 'createdAt' | 'updatedAt' | 'code'> & { id?: string; code?: string };

export function blankClient(): ClientDraft {
  return {
    kind: 'person',
    status: 'active',
    title: '',
    firstName: '',
    lastName: '',
    referAs: '',
    gender: '',
    phones: [{ label: 'mobile', number: '', whatsapp: true }],
    emails: [],
    tags: [],
    physicalAddress: {},
    postalSameAsPhysical: true,
    spouse: null,
    pin: null,
  };
}

/** Fills obvious gaps: birthday & gender from an SA ID number, gender from title. */
function enrich(c: ClientDraft): ClientDraft {
  const out = { ...c };
  if (out.idNumber && (!out.birthday || !out.gender)) {
    const info = decodeSaId(out.idNumber);
    if (info.valid) {
      out.birthday ||= info.birthday;
      out.gender ||= info.gender;
    }
  }
  out.gender ||= effectiveGender(out);
  if (out.spouse) {
    const s = { ...out.spouse };
    if (s.idNumber && (!s.birthday || !s.gender)) {
      const info = decodeSaId(s.idNumber);
      if (info.valid) {
        s.birthday ||= info.birthday;
        s.gender ||= info.gender;
      }
    }
    s.gender ||= effectiveGender(s);
    out.spouse = s;
  }
  out.phones = (out.phones ?? []).filter((p) => p.number.trim());
  out.emails = (out.emails ?? []).filter((e) => e.address.trim());
  return out;
}

export async function saveClient(draft: ClientDraft): Promise<Client> {
  const c = enrich(draft);
  let code = c.code;
  if (!code) {
    const codes = (await db.clients.toArray()).map((x) => x.code);
    code = makeClientCode(c, codes);
  }
  const saved = await clientsRepo.save({ ...c, code } as Client);
  const s = settingsSnapshot();
  if (isGoogleConfigured() && s.google.autoPushContacts) {
    await enqueue('gcontacts.push', { clientId: saved.id }, saved.id);
  }
  return saved;
}

export async function quickCreateClient(input: { firstName: string; lastName?: string; title?: string; phone?: string; suburb?: string; street?: string; complex?: string }): Promise<Client> {
  const d = blankClient();
  d.firstName = input.firstName.trim();
  d.lastName = input.lastName?.trim();
  d.title = input.title;
  d.phones = input.phone ? [{ label: 'mobile', number: input.phone, whatsapp: true }] : [];
  d.physicalAddress = { street: input.street, suburb: input.suburb, complex: input.complex };
  return saveClient(d);
}

export function clientSearchText(c: Client): string {
  return [
    clientName(c),
    c.companyName,
    c.referAs,
    c.nickname,
    c.code,
    c.spouse?.firstName,
    c.spouse?.lastName,
    ...(c.phones ?? []).map((p) => p.number.replace(/\s/g, '')),
    ...(c.emails ?? []).map((e) => e.address),
    formatAddress(c.physicalAddress),
    ...(c.tags ?? []),
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
}

export function addressForNavigation(c: Pick<Client, 'physicalAddress'>): string {
  const a: Address | undefined = c.physicalAddress;
  if (!a) return '';
  // Waze/Google cope best with "street, suburb, city" (complex names often confuse them)
  return [a.street, a.suburb, a.city, a.country || 'South Africa'].filter(Boolean).join(', ');
}
