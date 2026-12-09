import { describe, expect, it } from 'vitest';
import { findSlots, freeGaps } from './scheduling';
import { formatDocNumber, makeClientCode } from './numbering';
import { agingBuckets, clientBalance, invoiceState } from './accounts';
import { decodeSaId, formatAddress, referTo, toInternational, upcomingDates } from './people';
import { decryptJSON, deriveVaultKey, encryptJSON, generatePassword, makeKeyCheck, randomSalt, verifyKey } from './vault';
import { zaPublicHolidays } from './holidays';
import { formatMoney, parseMoney } from './money';
import { mergeSettings, defaultSettings } from './settings';
import { renderTemplate } from './templates';
import type { Client } from './types';

describe('scheduling', () => {
  const day = new Date(2026, 11, 10); // Thursday
  const busy = [
    { start: new Date(2026, 11, 10, 9, 0), end: new Date(2026, 11, 10, 10, 0) }, // client
    { start: new Date(2026, 11, 10, 13, 0), end: new Date(2026, 11, 10, 14, 0) }, // personal: doctor
  ];
  it('free gaps respect busy blocks and travel buffer', () => {
    const gaps = freeGaps(day, { start: '08:00', end: '17:00' }, busy, { bufferMin: 30 });
    expect(gaps.map((g) => [g.start.getHours(), g.start.getMinutes(), g.end.getHours(), g.end.getMinutes()])).toEqual([
      [8, 0, 8, 30], // free before leaving for the 09:00 visit
      [10, 30, 12, 30],
      [14, 30, 17, 0],
    ]);
  });
  it('finds next available 1h slots', () => {
    const slots = findSlots({
      from: day,
      days: 2,
      durationMin: 60,
      stepMin: 30,
      bufferMin: 30,
      windowFor: () => ({ start: '08:00', end: '17:00' }),
      busy,
      limit: 3,
      perDayLimit: 3,
    });
    expect(slots[0]!.start.getHours()).toBe(10);
    expect(slots[0]!.start.getMinutes()).toBe(30);
  });
});

describe('numbering', () => {
  it('formats per-client invoice numbers', () => {
    expect(formatDocNumber('STT-{CLIENT}-{CSEQ:3}', { seq: 57, clientSeq: 4, clientCode: 'BOTHM', date: new Date(2026, 0, 5) })).toBe('STT-BOTHM-004');
    expect(formatDocNumber('INV{YYYY}{MM}-{SEQ:5}', { seq: 57, clientSeq: 4, clientCode: 'X', date: new Date(2026, 0, 5) })).toBe('INV202601-00057');
  });
  it('makes unique client codes', () => {
    expect(makeClientCode({ firstName: 'Maria', lastName: 'van der Merwe' }, [])).toBe('VANDM');
    expect(makeClientCode({ firstName: 'Maria', lastName: 'van der Merwe' }, ['VANDM'])).toBe('VANDM2');
  });
});

describe('accounts', () => {
  const today = new Date(2026, 11, 9);
  const inv = { id: 'i1', status: 'issued' as const, total: 100000, dueDate: '2026-11-01', deletedAt: null };
  it('derives overdue / paid state', () => {
    expect(invoiceState(inv, 0, today)).toBe('overdue');
    expect(invoiceState(inv, 100000, today)).toBe('paid');
    expect(invoiceState({ ...inv, dueDate: '2026-12-20' }, 20000, today)).toBe('partial');
  });
  it('aging and balances', () => {
    const a = agingBuckets([inv], [{ invoiceId: 'i1', amount: 40000 }], today);
    expect(a.d31_60).toBe(60000);
    expect(clientBalance([inv], [{ amount: 40000 }])).toBe(60000);
  });
});

describe('people', () => {
  it('validates and decodes SA ID numbers', () => {
    const info = decodeSaId('8001015009087');
    expect(info.valid).toBe(true);
    expect(info.birthday).toBe('1980-01-01');
    expect(info.gender).toBe('male');
    expect(decodeSaId('8001015009088').valid).toBe(false);
  });
  it('refers to people the way they like', () => {
    expect(referTo({ firstName: 'Maria', lastName: 'Botha', title: 'Mrs', referAs: "Ma'am" })).toBe("Ma'am");
    expect(referTo({ firstName: 'Maria', lastName: 'Botha', title: 'Mrs' })).toBe('Mrs Botha');
  });
  it('formats addresses without repeating a suburb that is also the town', () => {
    expect(formatAddress({ unit: 'Cottage 7', complex: 'Amber Valley', suburb: 'Howick', city: 'Howick', province: 'KZN' })).toBe('Cottage 7 Amber Valley, Howick, KZN');
    expect(formatAddress({ street: '12 Main Rd', suburb: 'Hilton', city: 'Pietermaritzburg' }, true)).toBe('12 Main Rd\nHilton\nPietermaritzburg');
  });
  it('formats SA numbers for WhatsApp', () => {
    expect(toInternational('082 123 4567')).toBe('27821234567');
    expect(toInternational('+27 82 123 4567')).toBe('27821234567');
  });
  it('lists upcoming birthdays including spouses', () => {
    const c = {
      id: 'c1',
      firstName: 'Maria',
      lastName: 'Botha',
      birthday: '1934-12-12',
      status: 'active',
      phones: [],
      emails: [],
      spouse: { firstName: 'Piet', birthday: '1930-12-20', phones: [], emails: [] },
    } as unknown as Client;
    const list = upcomingDates([c], new Date(2026, 11, 9), 14);
    expect(list.map((x) => [x.who, x.inDays, x.turning])).toEqual([
      ['Maria Botha', 3, 92],
      ['Piet', 11, 96],
    ]);
  });
});

describe('vault crypto', () => {
  it('round-trips and rejects the wrong passphrase', async () => {
    const salt = randomSalt();
    const key = await deriveVaultKey('correct horse', salt, 1000);
    const blob = await encryptJSON(key, { service: 'Gmail', password: 'Garden-Teapot-4821' });
    expect(blob.ct).not.toContain('Garden');
    expect(await decryptJSON(key, blob)).toEqual({ service: 'Gmail', password: 'Garden-Teapot-4821' });
    const check = await makeKeyCheck(key);
    const wrong = await deriveVaultKey('wrong', salt, 1000);
    expect(await verifyKey(key, check)).toBe(true);
    expect(await verifyKey(wrong, check)).toBe(false);
  });
  it('memorable passwords look like Word-Word-1234', () => {
    expect(generatePassword('memorable')).toMatch(/^[A-Z][a-z]+-[A-Z][a-z]+-\d{4}$/);
    expect(generatePassword('strong', 20)).toHaveLength(20);
  });
});

describe('misc', () => {
  it('SA public holidays include Easter and Sunday→Monday', () => {
    const h = zaPublicHolidays(2026).map((x) => x.date);
    expect(h).toContain('2026-04-03'); // Good Friday
    expect(h).toContain('2026-04-06'); // Family Day
    expect(h).toContain('2026-04-27'); // Freedom Day
    expect(zaPublicHolidays(2027).map((x) => x.date)).toContain('2027-03-22'); // Human Rights Day observed
  });
  it('money', () => {
    expect(formatMoney(123450)).toBe('R 1 234.50');
    expect(parseMoney('R1,234.50')).toBe(123450);
    expect(parseMoney('1 234,5')).toBe(123450);
  });
  it('settings merge keeps new defaults', () => {
    const merged = mergeSettings(defaultSettings(), { invoice: { termsDays: 30 } });
    expect(merged.invoice.termsDays).toBe(30);
    expect(merged.invoice.numberFormat).toBe('STT-{CLIENT}-{CSEQ:3}');
  });
  it('templates', () => {
    expect(renderTemplate('Hi {referAs}, {missing}ok', { referAs: "Ma'am" })).toBe("Hi Ma'am, ok");
  });
});
