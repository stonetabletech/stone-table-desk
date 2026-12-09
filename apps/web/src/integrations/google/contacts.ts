/**
 * Google Contacts (People API) two-way sync.
 *  - Pick: a new client can be filled in from a Google contact, and stays linked to it.
 *  - Import: pick contacts (or a whole label such as "Clients") to become clients.
 *  - Push: client edits update the Google contact — including a custom "Refer to as" field and
 *    the spouse as a relation, so the phone's own Contacts app shows them too. Parts of the
 *    contact the app doesn't keep (a second address, other custom fields…) are left alone.
 *  - Pull: changes made in Google Contacts flow back for linked clients.
 *  - Both changed: phone numbers and emails from both sides are kept; for the rest the app wins
 *    and Google fills anything the app has no value for.
 * App-only data (vault, map pin, notes, history) never leaves the app.
 */
import { nowISO, toInternational, type Address, type Client, type Email, type Phone } from '@stt/core';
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
/** Which part of Google a value comes from: CONTACT (editable) or e.g. PROFILE (theirs, read-only). */
interface GFieldMeta {
  metadata?: { source?: { type?: string } };
}
interface GAddress extends GFieldMeta {
  streetAddress?: string;
  extendedAddress?: string;
  city?: string;
  region?: string;
  postalCode?: string;
  country?: string;
  type?: string;
  formattedValue?: string;
}
export interface GPerson {
  resourceName: string;
  etag?: string;
  metadata?: { sources?: { type: string; updateTime?: string }[] };
  names?: { givenName?: string; familyName?: string; middleName?: string; honorificPrefix?: string; honorificSuffix?: string; displayName?: string }[];
  nicknames?: { value: string }[];
  phoneNumbers?: { value: string; type?: string }[];
  emailAddresses?: { value: string; type?: string }[];
  addresses?: GAddress[];
  birthdays?: ({ date?: GDate } & GFieldMeta)[];
  events?: ({ type?: string; date?: GDate } & GFieldMeta)[];
  userDefined?: ({ key: string; value: string } & GFieldMeta)[];
  relations?: ({ person: string; type?: string } & GFieldMeta)[];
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

const samePhone = (a: string, b: string) => {
  const x = toInternational(a);
  return !!x && x === toInternational(b);
};
const sameEmail = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const isContactSource = (x: GFieldMeta) => !x.metadata?.source?.type || x.metadata.source.type === 'CONTACT';
const hasAddress = (a?: Address | null) => !!(a && (a.street || a.suburb || a.city || a.complex || a.postalCode));
/** When the contact was last changed in Google (ISO), or ''. */
const googleUpdatedAt = (p: GPerson) => p.metadata?.sources?.find((s) => s.type === 'CONTACT')?.updateTime ?? '';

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

let cachedPeople: { at: number; people: GPerson[] } | null = null;
/** Your Google contacts, re-downloaded at most every 2 minutes (for the contact picker). */
export async function contactsForPicker(fresh = false): Promise<GPerson[]> {
  if (!fresh && cachedPeople && Date.now() - cachedPeople.at < 120_000) return cachedPeople.people;
  const people = await listConnections();
  cachedPeople = { at: Date.now(), people };
  return people;
}

export function personDisplayName(p: GPerson): string {
  const n = p.names?.[0];
  return n?.displayName || [n?.givenName, n?.familyName].filter(Boolean).join(' ') || p.emailAddresses?.[0]?.value || p.phoneNumbers?.[0]?.value || '(no name)';
}

export function personInGroup(p: GPerson, group: string): boolean {
  return !!p.memberships?.some((m) => m.contactGroupMembership?.contactGroupResourceName === group);
}

/** Google keeps one street line; ours is split into unit, complex and street. */
function addressFromGoogle(addr: GAddress, base?: Address): Address {
  const unitLine = [base?.unit, base?.complex].filter(Boolean).join(' ');
  let street = addr.streetAddress ?? '';
  let { unit, complex } = base ?? {};
  if (unitLine) {
    // We send "unit complex, street"; take that back apart instead of repeating it each round trip.
    if (street === unitLine) street = '';
    else if (street.startsWith(`${unitLine}, `)) street = street.slice(unitLine.length + 2);
    else if (street) [unit, complex] = [undefined, undefined]; // the whole address was changed in Google
  }
  const structured = addr.streetAddress || addr.extendedAddress || addr.city || addr.region || addr.postalCode;
  if (!structured && addr.formattedValue) street = addr.formattedValue.replace(/\s*\n\s*/g, ', ');
  return {
    ...base,
    unit,
    complex,
    street: street || undefined,
    suburb: addr.extendedAddress,
    city: addr.city,
    province: addr.region,
    postalCode: addr.postalCode,
    country: addr.country,
  };
}

function phonesFromGoogle(p: GPerson, base: Phone[]): Phone[] {
  return (p.phoneNumbers ?? [])
    .filter((x) => x.value?.trim())
    .map((x) => {
      const before = base.find((b) => samePhone(b.number, x.value));
      const label = (x.type ?? before?.label ?? 'mobile').toLowerCase();
      return { label, number: x.value, whatsapp: before ? !!before.whatsapp : label === 'mobile' };
    });
}

function emailsFromGoogle(p: GPerson, base: Email[]): Email[] {
  return (p.emailAddresses ?? [])
    .filter((x) => x.value?.trim())
    .map((x) => ({ label: (x.type ?? base.find((b) => sameEmail(b.address, x.value))?.label ?? 'home').toLowerCase(), address: x.value }));
}

const linkTo = (p: GPerson): Client['google'] => ({ resourceName: p.resourceName, etag: p.etag, syncedAt: nowISO() });

/** Google's version of the contact wins (used when it was changed in Google, and for imports). */
function personToDraft(p: GPerson, base: ClientDraft): ClientDraft {
  const n = p.names?.[0];
  const addr = p.addresses?.[0];
  const phones = phonesFromGoogle(p, base.phones ?? []);
  const emails = emailsFromGoogle(p, base.emails ?? []);
  const refer = p.userDefined?.find((u) => u.key === REFER_KEY)?.value;
  const anniversary = p.events?.find((e) => e.type === 'anniversary')?.date;
  return {
    ...base,
    title: n?.honorificPrefix ?? base.title,
    firstName: n?.givenName ?? base.firstName ?? '',
    middleNames: n?.middleName ?? base.middleNames,
    lastName: n?.familyName ?? base.lastName,
    nickname: p.nicknames?.[0]?.value ?? base.nickname,
    referAs: refer ?? base.referAs,
    phones: phones.length ? phones : base.phones,
    emails: emails.length ? emails : base.emails,
    physicalAddress: addr ? addressFromGoogle(addr, base.physicalAddress) : base.physicalAddress,
    birthday: dateToIso(p.birthdays?.[0]?.date) ?? base.birthday,
    anniversary: dateToIso(anniversary) ?? base.anniversary,
    google: linkTo(p),
  };
}

/**
 * Fills a client from a Google contact without overwriting anything already typed in:
 * empty fields take Google's value, and Google's phone numbers and emails are added to the list.
 * The client is then linked to the contact.
 */
export function fillFromContact(p: GPerson, draft: ClientDraft): ClientDraft {
  const g = personToDraft(p, { ...draft, phones: [], emails: [], physicalAddress: {} });
  const mine = <T,>(a: T | undefined | null, b: T | undefined | null) => (a === undefined || a === null || a === '' ? b ?? undefined : a);
  const phones = (draft.phones ?? []).filter((x) => x.number.trim());
  const emails = (draft.emails ?? []).filter((x) => x.address.trim());
  return {
    ...draft,
    title: mine(draft.title, g.title),
    firstName: mine(draft.firstName, g.firstName) ?? '',
    middleNames: mine(draft.middleNames, g.middleNames),
    lastName: mine(draft.lastName, g.lastName),
    nickname: mine(draft.nickname, g.nickname),
    referAs: mine(draft.referAs, g.referAs),
    phones: [...phones, ...(g.phones ?? []).filter((x) => !phones.some((y) => samePhone(y.number, x.number)))],
    emails: [...emails, ...(g.emails ?? []).filter((x) => !emails.some((y) => sameEmail(y.address, x.address)))],
    physicalAddress: hasAddress(draft.physicalAddress) ? draft.physicalAddress : g.physicalAddress,
    birthday: mine(draft.birthday, g.birthday),
    anniversary: mine(draft.anniversary, g.anniversary),
    google: linkTo(p),
  };
}

/** The client as a Google contact, keeping whatever else is on the contact (`current`). */
function clientToPerson(c: Client, current?: GPerson, group?: string): Omit<GPerson, 'resourceName'> {
  const a = c.physicalAddress;
  const unitLine = [a?.unit, a?.complex].filter(Boolean).join(' ');
  const keep = <T extends GFieldMeta>(list: T[] | undefined, isOurs: (x: T) => boolean) => (list ?? []).filter((x) => isContactSource(x) && !isOurs(x));
  const ourAddress: GAddress[] = hasAddress(a)
    ? [
        {
          type: current?.addresses?.[0]?.type ?? 'home',
          streetAddress: [unitLine, a?.street].filter(Boolean).join(', '),
          extendedAddress: a?.suburb,
          city: a?.city,
          region: a?.province,
          postalCode: a?.postalCode,
          country: a?.country || 'South Africa',
        },
      ]
    : [];
  const anniversary = isoToDate(c.anniversary);
  const birthday = isoToDate(c.birthday);
  return {
    etag: c.google?.etag,
    names: [
      {
        givenName: c.firstName,
        familyName: c.lastName,
        middleName: c.middleNames,
        honorificPrefix: c.title,
        honorificSuffix: current?.names?.[0]?.honorificSuffix,
      },
    ],
    nicknames: c.nickname ? [{ value: c.nickname }] : [],
    phoneNumbers: c.phones.map((p) => ({ value: p.number, type: p.label })),
    emailAddresses: c.emails.map((e) => ({ value: e.address, type: e.label })),
    // The app keeps the first address; any others on the contact stay as they are.
    addresses: [...ourAddress, ...keep(current?.addresses?.slice(1), () => false)],
    birthdays: birthday ? [{ date: birthday }] : [],
    events: [...keep(current?.events, (e) => e.type === 'anniversary'), ...(anniversary ? [{ type: 'anniversary', date: anniversary }] : [])],
    userDefined: [...keep(current?.userDefined, (u) => u.key === REFER_KEY), ...(c.referAs ? [{ key: REFER_KEY, value: c.referAs }] : [])],
    relations: [
      ...keep(current?.relations, (r) => r.type === 'spouse'),
      ...(c.spouse?.firstName ? [{ person: [c.spouse.firstName, c.spouse.lastName].filter(Boolean).join(' '), type: 'spouse' }] : []),
    ],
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
const editedInAppSinceSync = (c: Client) => Date.parse(c.updatedAt) - Date.parse(c.google?.syncedAt || c.createdAt) > LOCAL_EDIT_TOLERANCE_MS;

/** Applies Google-side edits to linked clients that haven't been edited in the app since last sync. */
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
      if (!p) continue; // deleted in Google
      const c = chunk.find((x) => x.google?.resourceName === p.resourceName);
      if (!c) continue;
      // Edited on both sides: the next push merges the two (see gcontacts.push).
      if (googleUpdatedAt(p) > (c.google?.syncedAt ?? '') && !editedInAppSinceSync(c) && p.etag !== c.google?.etag) {
        await clientsRepo.save(personToDraft(p, c) as Client);
        n++;
      }
    }
  }
  return n;
}

let lastAutoPull = 0;
/** Background pull of Google-side edits, at most every 2 minutes, only while Google is signed in. */
export async function autoPullContacts(): Promise<void> {
  if (!isGoogleConfigured() || !hasValidToken() || !navigator.onLine || Date.now() - lastAutoPull < 120_000) return;
  lastAutoPull = Date.now();
  try {
    await pullLinkedContacts();
  } catch {
    /* tried again on the next round */
  }
}

registerTask('gcontacts.push', async (payload) => {
  if (!isGoogleConfigured()) return 'drop'; // a connected device catches up instead
  if (!hasValidToken()) return 'retry';
  let c = await clientsRepo.get(String(payload.clientId));
  if (!c) return 'drop';
  const s = await getSettings();
  try {
    let person: GPerson;
    if (c.google?.resourceName) {
      let current: GPerson;
      try {
        current = await googleFetch<GPerson>(`${API}/${c.google.resourceName}?personFields=${PERSON_FIELDS}`);
      } catch (e) {
        if (e instanceof Error && /^Google API (404|410)/.test(e.message)) {
          await clientsRepo.patch(c.id, { google: null }); // contact deleted in Google: stop syncing it
          return 'drop';
        }
        throw e;
      }
      if (googleUpdatedAt(current) > (c.google.syncedAt ?? '') && current.etag !== c.google.etag) {
        // Changed in Google too: keep both sides' numbers and emails, and fill gaps from Google.
        const merged = { ...c, ...fillFromContact(current, c) } as Client;
        c = await clientsRepo.save(merged);
      }
      person = await googleFetch<GPerson>(
        `${API}/${c.google!.resourceName}:updateContact?updatePersonFields=${UPDATE_FIELDS}&personFields=metadata`,
        { method: 'PATCH', body: JSON.stringify({ ...clientToPerson(c, current), etag: current.etag }) },
      );
    } else {
      person = await googleFetch<GPerson>(`${API}/people:createContact?personFields=metadata`, {
        method: 'POST',
        body: JSON.stringify(clientToPerson(c, undefined, s.google.contactsGroup || undefined)),
      });
    }
    await clientsRepo.patch(c.id, { google: { resourceName: person.resourceName, etag: person.etag, syncedAt: nowISO() } });
    cachedPeople = null;
    return 'done';
  } catch (e) {
    if (e instanceof GoogleAuthError) return 'retry';
    throw e;
  }
});
