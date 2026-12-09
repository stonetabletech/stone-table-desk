/**
 * App settings (synced between devices). Device-only secrets (API keys, cloud login) live
 * elsewhere — see the web app's `localPrefs`.
 *
 * Settings are always read through `mergeSettings(defaultSettings(), stored)` so new settings
 * added in future versions get sensible defaults automatically.
 */
import type { EncryptedBlob } from './types';
import type { RateCard } from './billing';
import { DEFAULT_TEMPLATES, type TemplateKey } from './templates';

export interface BusinessProfile {
  name: string;
  ownerName: string;
  tagline: string;
  phone: string;
  email: string;
  website: string;
  address: string;
  vatNumber: string;
  regNumber: string;
  bank: {
    bankName: string;
    accountName: string;
    accountNumber: string;
    branchCode: string;
    accountType: string;
  };
  logoDataUrl?: string;
}

export interface AppSettings {
  schemaVersion: number;
  business: BusinessProfile;
  rateCard: RateCard;
  invoice: {
    numberFormat: string;
    nextSeq: number;
    termsDays: number;
    footer: string;
    showSessionTimes: boolean;
  };
  jobs: { nextSeq: number };
  schedule: {
    /** Hours shown on the calendar */
    dayStart: string;
    dayEnd: string;
    defaultDurationMin: number;
    slotStepMin: number;
    /** Travel buffer kept free around every booking */
    bufferMin: number;
    /** Use business hours (rate card) for free-slot search; otherwise dayStart/dayEnd */
    slotsWithinBusinessHours: boolean;
  };
  quickTasks: string[];
  templates: Record<TemplateKey, string>;
  google: {
    clientId: string;
    businessCalendarId: string;
    busyCalendarIds: string[];
    contactsGroup: string; // contact label resource name, e.g. "contactGroups/abc123"
    contactsGroupName: string;
    autoPushContacts: boolean;
  };
  vault: {
    salt?: string;
    check?: EncryptedBlob;
    iterations?: number;
    autoLockMinutes: number;
  };
}

export function defaultRateCard(): RateCard {
  return {
    currencySymbol: 'R',
    onsite: { hourlyRate: 55000, incrementMinutes: 60, graceMinutes: 0, minimumMinutes: 60 },
    offsite: { hourlyRate: 45000, incrementMinutes: 60, graceMinutes: 0, minimumMinutes: 0 },
    calloutFee: 35000,
    afterHours: { enabled: true, calloutFee: 65000, hourlyRate: 75000, mode: 'by_start', appliesToOffsite: false },
    emergency: { enabled: true, calloutFee: 95000, hourlyRate: 95000 },
    businessHours: [
      null, // Sunday
      { open: '08:00', close: '17:00' },
      { open: '08:00', close: '17:00' },
      { open: '08:00', close: '17:00' },
      { open: '08:00', close: '17:00' },
      { open: '08:00', close: '17:00' },
      { open: '08:00', close: '13:00' }, // Saturday
    ],
    holidaysAreAfterHours: true,
    extraHolidays: [],
    offsiteRounding: 'per_invoice',
    vat: { registered: false, rate: 0.15 },
  };
}

export const DEFAULT_QUICK_TASKS = [
  'Installed Windows updates',
  'Removed malware / scam software',
  'Set up email on phone',
  'Connected printer',
  'Set up Wi-Fi',
  'Reset forgotten password',
  'Tuned TV channels',
  'Connected decoder / HDMI',
  'Backed up photos',
  'Cleaned up & sped up computer',
  'Upgraded RAM',
  'Replaced hard drive with SSD',
  'Taught client how to use device',
  'Set up WhatsApp',
  'Installed antivirus',
];

export function defaultSettings(): AppSettings {
  return {
    schemaVersion: 1,
    business: {
      name: 'Stone Table Tech Solutions',
      ownerName: '',
      tagline: 'Friendly tech help at home',
      phone: '',
      email: '',
      website: '',
      address: '',
      vatNumber: '',
      regNumber: '',
      bank: { bankName: '', accountName: '', accountNumber: '', branchCode: '', accountType: 'Cheque' },
    },
    rateCard: defaultRateCard(),
    invoice: {
      numberFormat: 'STT-{CLIENT}-{CSEQ:3}',
      nextSeq: 1,
      termsDays: 7,
      footer: 'Thank you for your support!',
      showSessionTimes: true,
    },
    jobs: { nextSeq: 1 },
    schedule: {
      dayStart: '06:00',
      dayEnd: '20:00',
      defaultDurationMin: 60,
      slotStepMin: 30,
      bufferMin: 30,
      slotsWithinBusinessHours: true,
    },
    quickTasks: DEFAULT_QUICK_TASKS,
    templates: { ...DEFAULT_TEMPLATES },
    google: {
      clientId: '',
      businessCalendarId: 'primary',
      busyCalendarIds: [],
      contactsGroup: '',
      contactsGroupName: '',
      autoPushContacts: true,
    },
    vault: { autoLockMinutes: 10 },
  };
}

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** Deep-merge stored settings over defaults (arrays and primitives from `stored` win). */
export function mergeSettings<T>(defaults: T, stored: unknown): T {
  if (!isPlainObject(stored) || !isPlainObject(defaults)) return (stored ?? defaults) as T;
  const out: Record<string, unknown> = { ...defaults };
  for (const [k, v] of Object.entries(stored)) {
    const d = (defaults as Record<string, unknown>)[k];
    out[k] = isPlainObject(d) && isPlainObject(v) ? mergeSettings(d, v) : v === undefined ? d : v;
  }
  return out as T;
}
