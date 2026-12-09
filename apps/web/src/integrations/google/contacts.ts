/**
 * Google Contacts (People API) two-way sync.
 *  - Import: pick contacts (or a whole label such as "Clients") to become clients.
 *  - Push: client edits update the Google contact — including a custom "Refer to as" field and
 *    the spouse as a relation, so the phone's own Contacts app shows them too.
 *  - Pull: changes made in Google Contacts flow back for linked clients.
 * App-only data (vault, map pin, notes, history) never leaves the app.
 */
import { nowISO, type Address, type Client, type Email, type Phone } from '@stt/core';
import { db } from '../../data/db';
import { clientsRepo } from '../../data/repos';
import { getSettings } from '../../data/settings';
import { registerTask } from '../../sync/tasks';
import { googleFetch, GoogleAuthError, hasValidToken, isGoogleConfigured } from './auth';
import { blankClient, saveClient, type ClientDraft } from '../../services/clients';

const API = 'https://people.googleapis.com/v1';
const PERSON_FIELDS = 'names,nicknames,phoneNumbers,emailAddresses,addresses,birthdays,events,userDefined,relations,biographies,memberships,metadata';
const UPDATE_FIELDS = 'names,nicknames,phoneNumbers,emailAddresses,addresses,birthdays,events,userDefined,relations';
const REFER_KEY = 'Refer to as';

interface GDate {
  year?: number;
  month?: number;
  day?: number;
}
export interface GPerson {
  resourceName: string;
  etag?: string;
  metadata?: { sources?: { type: string; updateTime?: string }[] };
  names?: { givenName?: string; familyName?: string; middleName?: string; honorificPrefix?: string; displayName?: string }[];
  nicknames?: { value: string }[];
  phoneNumbers?: { value: string; type?: string }[];
  emailAddresses?: { value: string; type?: string }[];
  addresses?: { streetAddress?: string; extendedAddress?: string; city?: string; region?: string; postalCode?: string; country?: string; type?: string; formattedValue?: string }[];
  birthdays?: { date?: GDate }[];
  events?: { type?: string; date?: GDate }[];
  userDefined?: { key: string; value: string }[];
  relations?: { person: string; type?: string }[];
  memberships?: { contactGroupMembership?: { contactGroupResourceName?: string } }[];
}

export interface GGroup {
  resourceName: string;
  name: string;
  formattedName?: string;
  memberCount?: number;
  groupType?: string;
}

const dateToIso = (d?: GDate): string | undefined => {
  if (!d?.month || !d.day) return undefined;
  const mm = String(d.month).padStart(2, '0');
  const dd = String(d.day).padStart(2, '0');
  return d.year ? `${d.year}-${mm}-${dd}` : `--${mm}-${dd}`;
};
const isoToDate = (iso?: string): GDate | undefined => {
  if (!iso) return undefined;
  const m = /^(\d{4}|-)-?(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return undefined;
  return { ...(m[1] !== '-' ? { year: Number(m[1]) } : {}), month: Number(m[2]), day: Number(m[3]) };
};

export async function listContactGroups(): Promise<GGroup[]> {
  const res = await googleFetch<{ contactGroups?: GGroup[] }>(`${API}/contactGroups?pageSize=200&groupFields=name,memberCount,groupType`);
  return (res.contactGroups ?? []).filter((g) => g.groupType === 'USER_CONTACT_GROUP' || g.resourceName === 'contactGroups/myContacts');
}

export async function listConnections(): Promise<GPerson[]> {
  const out: GPerson[] = [];
  let pageToken: string | undefined;
  do {
    const params = new URLSearchParams({ personFields: PERSON_FIELDS, pageSize: '1000', sortOrder: 'FIRST_NAME_ASCENDING' });
    if (pageToken) params.set('pageToken', pageToken);
    const res = await googleFetch<{ connections?: GPerson[]; nextPageToken?: string }>(`${API}/people/me/connections?${params}`);
    out.push(...(res.connections ?? []));
    pageToken = res.nextPageToken;
  } while (pageToken);
  return out;
}

export function personDisplayName(p: GPerson): string {
  const n = p.names?.[0];
  return n?.displayName || [n?.givenName, n?.familyName].filter(Boolean).join(' ') || p.emailAddresses?.[0]?.value || p.phoneNumbers?.[0]?.value || '(no name)';
}

export function personInGroup(p: GPerson, group: string): boolean {
  return !!p.memberships?.some((m) => m.contactGroupMembership?.contactGroupResourceName === group);
}

function personToDraft(p: GPerson, base: ClientDraft): ClientDraft {
  const n = p.names?.[0];
  const addr = p.addresses?.[0];
  const phones: Phone[] = (p.phoneNumbers ?? []).map((x) => ({
    label: (x.type ?? 'mobile').toLowerCase(),
    number: x.value,
    whatsapp: (x.type ?? 'mobile').toLowerCase() === 'mobile',
  }));
  const emails: Email[] = (p.emailAddresses ?? []).map((x) => ({ label: (x.type ?? 'home').toLowerCase(), address: x.value }));
  const physical: Address | undefined = addr
    ? { ...base.physicalAddress, street: addr.streetAddress, suburb: addr.extendedAddress, city: addr.city, province: addr.region, postalCode: addr.postalCode, country: addr.country }
    : base.physicalAddress;
  const refer = p.userDefined?.find((u) => u.key === REFER_KEY)?.value;
  const anniversary = p.events?.find((e) => e.type === 'anniversary')?.date;
  return {
    ...base,
    title: base.title || n?.honorificPrefix,
    firstName: n?.givenName ?? base.firstName ?? '',
    middleNames: n?.middleName ?? base.middleNames,
    lastName: n?.familyName ?? base.lastName,
    nickname: p.nicknames?.[0]?.value ?? base.nickname,
    referAs: base.referAs || refer,
    phones: phones.length ? phones : base.phones,
    emails: emails.length ? emails : base.emails,
    physicalAddress: physical,
    birthday: dateToIso(p.birthdays?.[0]?.date) ?? base.birthday,
    anniversary: dateToIso(anniversary) ?? base.anniversary,
    google: { resourceName: p.resourceName, etag: p.etag, syncedAt: nowISO() },
  };
}

function clientToPerson(c: Client, group?: string): Omit<GPerson, 'resourceName'> {
  const a = c.physicalAddress;
  const unitLine = [a?.unit, a?.complex].filter(Boolean).join(' ');
  const userDefined = c.referAs ? [{ key: REFER_KEY, value: c.referAs }] : [];
  const events = c.anniversary ? [{ type: 'anniversary', date: isoToDate(c.anniversary) }] : [];
  return {
    etag: c.google?.etag,
    names: [{ givenName: c.firstName, familyName: c.lastName, middleName: c.middleNames, honorificPrefix: c.title }],
    nicknames: c.nickname ? [{ value: c.nickname }] : [],
    phoneNumbers: c.phones.map((p) => ({ value: p.number, type: p.label })),
    emailAddresses: c.emails.map((e) => ({ value: e.address, type: e.label })),
    addresses: a && (a.street || a.suburb || a.city)
      ? [{ type: 'home', streetAddress: [unitLine, a.street].filter(Boolean).join(', '), extendedAddress: a.suburb, city: a.city, region: a.province, postalCode: a.postalCode, country: a.country || 'South Africa' }]
      : [],
    birthdays: c.birthday ? [{ date: isoToDate(c.birthday) }] : [],
    events,
    userDefined,
    relations: c.spouse?.firstName ? [{ person: [c.spouse.firstName, c.spouse.lastName].filter(Boolean).join(' '), type: 'spouse' }] : [],
    ...(group ? { memberships: [{ contactGroupMembership: { contactGroupResourceName: group } }] } : {}),
  };
}

/** Imports (or refreshes) the chosen Google contacts as clients. */
export async function importContacts(people: GPerson[]): Promise<number> {
  const all = await db.clients.toArray();
  let n = 0;
  for (const p of people) {
    const existing = all.find((c) => c.google?.resourceName === p.resourceName && !c.deletedAt);
    const base: ClientDraft = existing ? { ...existing } : blankClient();
    await saveClient(personToDraft(p, base));
    n++;
  }
  return n;
}

const LOCAL_EDIT_TOLERANCE_MS = 10_000;

/** Applies Google-side edits to linked clients that haven't been edited locally since last sync. */
export async function pullLinkedContacts(): Promise<number> {
  const linked = (await db.clients.toArray()).filter((c) => !c.deletedAt && c.google?.resourceName);
  let n = 0;
  for (let i = 0; i < linked.length; i += 200) {
    const chunk = linked.slice(i, i + 200);
    const params = new URLSearchParams({ personFields: PERSON_FIELDS });
    chunk.forEach((c) => params.append('resourceNames', c.google!.resourceName!));
    const res = await googleFetch<{ responses?: { person?: GPerson }[] }>(`${API}/people:batchGet?${params}`);
    for (const r of res.responses ?? []) {
      const p = r.person;
      if (!p) continue;
      const c = chunk.find((x) => x.google?.resourceName === p.resourceName);
      if (!c) continue;
      const remoteUpdated = p.metadata?.sources?.find((s) => s.type === 'CONTACT')?.updateTime ?? '';
      const syncedAt = c.google?.syncedAt ?? '';
      const locallyEdited = Date.parse(c.updatedAt) - Date.parse(syncedAt || c.createdAt) > LOCAL_EDIT_TOLERANCE_MS;
      if (remoteUpdated > syncedAt && !locallyEdited && p.etag !== c.google?.etag) {
        await clientsRepo.save(personToDraft(p, c) as Client);
        n++;
      }
    }
  }
  return n;
}

registerTask('gcontacts.push', async (payload) => {
  if (!isGoogleConfigured()) return 'drop'; // a connected device catches up instead
  if (!hasValidToken()) return 'retry';
  const c = await clientsRepo.get(String(payload.clientId));
  if (!c) return 'drop';
  const s = await getSettings();
  try {
    let person: GPerson;
    if (c.google?.resourceName) {
      // refresh etag first to avoid conflicts
      const current = await googleFetch<GPerson>(`${API}/${c.google.resourceName}?personFields=metadata`);
      const body = { ...clientToPerson(c), etag: current.etag };
      person = await googleFetch<GPerson>(
        `${API}/${c.google.resourceName}:updateContact?updatePersonFields=${UPDATE_FIELDS}&personFields=metadata`,
        { method: 'PATCH', body: JSON.stringify(body) },
      );
    } else {
      person = await googleFetch<GPerson>(`${API}/people:createContact?personFields=metadata`, {
        method: 'POST',
        body: JSON.stringify(clientToPerson(c, s.google.contactsGroup || undefined)),
      });
    }
    await clientsRepo.patch(c.id, { google: { resourceName: person.resourceName, etag: person.etag, syncedAt: nowISO() } });
    return 'done';
  } catch (e) {
    if (e instanceof GoogleAuthError) return 'retry';
    throw e;
  }
});
