/**
 * Core entity model.
 *
 * Design rules (keep these as the app grows):
 *  - Every synced record extends `Entity`: string id, ISO timestamps, soft delete (`deletedAt`).
 *    Soft deletes let offline devices learn about deletions during sync.
 *  - Money is always stored as integer cents (`Cents`) — never floats.
 *  - Timestamps are ISO-8601 strings in UTC (`toISOString()`); calendar dates are `YYYY-MM-DD`.
 *  - New fields must be optional so older records stay valid (no destructive migrations).
 *  - This file has no browser/framework imports so a future server, worker or native app can reuse it.
 */

export type ID = string;
/** Calendar date, `YYYY-MM-DD` (or `--MM-DD` for birthdays without a year). */
export type ISODate = string;
/** Full ISO-8601 timestamp. */
export type ISODateTime = string;
/** Integer cents. R 12.50 === 1250. */
export type Cents = number;

export interface Entity {
  id: ID;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
  deletedAt?: ISODateTime | null;
}

/* ───────────────────────────── People & clients ───────────────────────────── */

export interface Phone {
  label: string; // mobile | home | work | other
  number: string;
  whatsapp?: boolean;
}

export interface Email {
  label: string;
  address: string;
}

export interface Address {
  unit?: string; // unit / house number inside a complex
  complex?: string; // complex, estate or retirement village name
  street?: string;
  suburb?: string;
  city?: string;
  province?: string;
  postalCode?: string;
  country?: string;
}

export interface GeoPin {
  lat: number;
  lng: number;
  accuracy?: number;
  note?: string;
  setAt?: ISODateTime;
}

export type Gender = 'female' | 'male' | 'other' | '';

/** Shared by a client and their spouse. */
export interface PersonDetails {
  title?: string; // Mr, Mrs, Ms, Dr, Prof...
  firstName: string;
  middleNames?: string;
  lastName?: string;
  nickname?: string;
  /** How this person likes to be addressed: "Mrs Botha", "Ma'am", "John", "Sir"... */
  referAs?: string;
  gender?: Gender;
  phones: Phone[];
  emails: Email[];
  birthday?: ISODate;
  idNumber?: string;
  occupation?: string;
  notes?: string;
}

export type ClientStatus = 'active' | 'inactive' | 'lead';

export interface RateOverrides {
  hourlyRate?: Cents | null;
  offsiteHourlyRate?: Cents | null;
  calloutFee?: Cents | null;
}

export interface Client extends Entity, PersonDetails {
  /** Short code used in invoice numbers, e.g. "BOTHM". */
  code: string;
  kind: 'person' | 'business';
  companyName?: string;
  vatNumber?: string;
  status: ClientStatus;
  anniversary?: ISODate;
  spouse?: PersonDetails | null;
  physicalAddress?: Address;
  postalAddress?: Address;
  postalSameAsPhysical?: boolean;
  /** Manually placed map pin (for estates Google/Waze doesn't know). */
  pin?: GeoPin | null;
  /** How to find the house: "3rd cottage past the dam, green door". */
  directions?: string;
  /** Gate codes, dogs, parking, who has the key... */
  accessNotes?: string;
  tags: string[];
  rates?: RateOverrides;
  paymentTermsDays?: number | null;
  billingEmail?: string;
  preferredContact?: 'call' | 'whatsapp' | 'email' | 'sms';
  referredBy?: string;
  google?: { resourceName?: string; etag?: string; syncedAt?: ISODateTime } | null;
  avatarMediaId?: ID | null;
}

/* ───────────────────────────── Password vault ───────────────────────────── */

/** AES-GCM ciphertext. The server never sees vault plaintext. */
export interface EncryptedBlob {
  v: 1;
  iv: string; // base64
  ct: string; // base64
}

export interface SecurityQA {
  q: string;
  a: string;
}

/** The decrypted contents of a vault entry. Never stored unencrypted. */
export interface VaultSecret {
  service: string; // "Gmail", "Netflix", "FNB app", "Home Wi-Fi"...
  category?: string;
  url?: string;
  username?: string;
  email?: string;
  password?: string;
  pin?: string;
  phone?: string;
  recovery?: string; // recovery email/phone/codes
  securityQA?: SecurityQA[];
  notes?: string;
  /** Where this came from: "pink note on the fridge", "told me on the phone". */
  source?: string;
  lastVerified?: ISODate;
  /** Whose account it is. */
  owner?: 'client' | 'spouse' | 'shared';
}

export interface VaultEntry extends Entity {
  clientId: ID;
  enc: EncryptedBlob;
}

/* ───────────────────────────── Work ───────────────────────────── */

export type JobStatus =
  | 'open'
  | 'scheduled'
  | 'in_progress'
  | 'on_hold'
  | 'completed'
  | 'invoiced'
  | 'cancelled';

/** A job / project: groups any number of call-outs and off-site sessions into one invoice. */
export interface Job extends Entity {
  number: string;
  clientId: ID;
  title: string;
  description?: string;
  status: JobStatus;
  tags: string[];
  invoiceIds?: ID[];
  completedAt?: ISODateTime | null;
  /** Skip the call-out fee for this job's visits (e.g. a follow-up under warranty). */
  waiveCallout?: boolean;
  /** Optional fixed-price quote instead of time billing. */
  fixedPrice?: Cents | null;
}

export type AppointmentKind = 'callout' | 'remote' | 'dropoff' | 'meeting';
export type AppointmentStatus =
  | 'scheduled'
  | 'confirmed'
  | 'in_progress'
  | 'done'
  | 'cancelled'
  | 'no_show';

export interface Appointment extends Entity {
  clientId: ID;
  jobId: ID;
  title: string;
  start: ISODateTime; // scheduled
  end: ISODateTime; // scheduled
  kind: AppointmentKind;
  status: AppointmentStatus;
  emergency: boolean;
  notes?: string;
  /** Snapshot of where to go; defaults to the client's address/pin. */
  location?: { address?: string; pin?: GeoPin | null };
  /** For a future team: who is going. */
  assignee?: string | null;
  google?: { calendarId: string; eventId: string; etag?: string; syncedAt?: ISODateTime } | null;
  confirmationSentAt?: ISODateTime | null;
}

export type SessionKind = 'onsite' | 'offsite';
export type SessionState = 'running' | 'paused' | 'stopped';

export interface TimeSegment {
  start: ISODateTime;
  end: ISODateTime | null; // null while running
}

/**
 * Actual time worked, recorded by the timer. Pausing closes a segment; resuming opens a new one.
 * Invoices are built from these real timestamps, never from the scheduled appointment length.
 */
export interface WorkSession extends Entity {
  clientId: ID;
  jobId: ID;
  appointmentId?: ID | null;
  kind: SessionKind;
  state: SessionState;
  segments: TimeSegment[];
  emergency?: boolean;
  billable: boolean;
  invoiceId?: ID | null;
  summary?: string;
}

export type NoteKind = 'task' | 'note' | 'issue' | 'followup';

/** A line in the client's history: things done / found / promised during work. */
export interface Note extends Entity {
  clientId: ID;
  jobId?: ID | null;
  sessionId?: ID | null;
  appointmentId?: ID | null;
  at: ISODateTime;
  kind: NoteKind;
  text: string;
  /** Include in the invoice's "work done" summary. */
  billable: boolean;
  source: 'typed' | 'voice' | 'system';
}

export interface Material extends Entity {
  clientId: ID;
  jobId: ID;
  description: string;
  qty: number;
  unitCost?: Cents | null;
  unitPrice: Cents;
  supplier?: string;
  invoiceId?: ID | null;
}

export interface MediaItem extends Entity {
  clientId: ID;
  jobId?: ID | null;
  deviceId?: ID | null;
  caption?: string;
  tags: string[];
  mime: string;
  width: number;
  height: number;
  bytes: number;
  takenAt: ISODateTime;
  /** Path in cloud storage once uploaded. */
  remotePath?: string | null;
}

export type DeviceType =
  | 'laptop'
  | 'desktop'
  | 'tablet'
  | 'phone'
  | 'tv'
  | 'decoder'
  | 'router'
  | 'printer'
  | 'speaker'
  | 'camera'
  | 'other';

/** Equipment register: what the client owns, so you can help over the phone. */
export interface Device extends Entity {
  clientId: ID;
  type: DeviceType;
  name?: string; // "Lounge TV", "Gran's laptop"
  make?: string;
  model?: string;
  serial?: string;
  os?: string;
  specs?: string;
  room?: string;
  ports?: string;
  purchaseDate?: ISODate;
  warrantyUntil?: ISODate;
  notes?: string;
}

/* ───────────────────────────── Money ───────────────────────────── */

export type InvoiceLineKind =
  | 'callout'
  | 'labour'
  | 'material'
  | 'travel'
  | 'fee'
  | 'discount'
  | 'other';

export interface InvoiceLine {
  id: ID;
  kind: InvoiceLineKind;
  description: string;
  detail?: string;
  quantity: number;
  unit: string; // hr | ea | km | ''
  unitPrice: Cents;
  amount: Cents;
  ref?: { type: 'session' | 'material' | 'appointment'; ids: ID[] };
}

export interface PartySnapshot {
  name: string;
  attention?: string;
  address?: string;
  email?: string;
  phone?: string;
  vatNumber?: string;
}

/** `paid`, `partial` and `overdue` are derived from payments + due date, never stored. */
export type InvoiceStatus = 'draft' | 'issued' | 'void';

export interface Invoice extends Entity {
  number: string | null; // assigned when issued
  seq?: number | null; // global running number
  clientSeq?: number | null; // n-th invoice for this client
  clientId: ID;
  jobIds: ID[];
  sessionIds: ID[];
  materialIds: ID[];
  status: InvoiceStatus;
  issueDate: ISODate;
  dueDate: ISODate;
  billTo: PartySnapshot;
  serviceAddress?: string;
  lines: InvoiceLine[];
  subtotal: Cents;
  vatRate: number; // 0.15, or 0 when not VAT registered
  vat: Cents;
  total: Cents;
  workSummary: string[];
  notes?: string;
  sentAt?: ISODateTime | null;
  sentVia?: string | null;
  voidReason?: string;
}

export type PaymentMethod = 'eft' | 'cash' | 'card' | 'snapscan' | 'other';

export interface Payment extends Entity {
  clientId: ID;
  invoiceId?: ID | null;
  amount: Cents;
  date: ISODate;
  method: PaymentMethod;
  reference?: string;
  notes?: string;
}

export interface Reminder extends Entity {
  clientId?: ID | null;
  jobId?: ID | null;
  title: string;
  dueAt: ISODateTime;
  done: boolean;
  notes?: string;
}

/** Events read from Google Calendar (personal + business) so free slots account for everything. */
export interface ExternalEvent {
  id: string; // `${calendarId}|${eventId}`
  source: 'google';
  calendarId: string;
  calendarName?: string;
  color?: string;
  title: string;
  location?: string;
  start: ISODateTime;
  end: ISODateTime;
  allDay: boolean;
  busy: boolean;
  /** Set when the event is one this app created for an appointment. */
  appointmentId?: ID | null;
  htmlLink?: string;
}
