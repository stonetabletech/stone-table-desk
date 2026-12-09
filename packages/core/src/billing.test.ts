import { describe, expect, it } from 'vitest';
import {
  activeMinutes,
  chargeSession,
  chargeSessions,
  isAfterHours,
  pausedMinutes,
  previewIncrement,
  roundBillableMinutes,
  tierFor,
} from './billing';
import { defaultRateCard } from './settings';
import { buildInvoiceLines, computeTotals, workSummaryFromNotes } from './invoicing';
import type { TimeSegment } from './types';

const at = (y: number, mo: number, d: number, h: number, mi = 0) => new Date(y, mo - 1, d, h, mi).toISOString();
const seg = (start: string, end: string | null): TimeSegment => ({ start, end });
// Tue 3 Dec 2024 is a normal business day
const TUE = (h: number, m = 0) => at(2024, 12, 3, h, m);

describe('rounding: per hour or part thereof', () => {
  const tier = { incrementMinutes: 60, graceMinutes: 0, minimumMinutes: 60 };
  it('1h20m bills as 2 hours', () => expect(roundBillableMinutes(80, tier)).toBe(120));
  it('exactly 60 minutes bills as 1 hour', () => expect(roundBillableMinutes(60, tier)).toBe(60));
  it('61 minutes bills as 2 hours', () => expect(roundBillableMinutes(61, tier)).toBe(120));
  it('10 minutes hits the 1 hour minimum', () => expect(roundBillableMinutes(10, tier)).toBe(60));
  it('grace minutes forgive a small overrun', () => {
    expect(roundBillableMinutes(64, { ...tier, graceMinutes: 5 })).toBe(60);
    expect(roundBillableMinutes(66, { ...tier, graceMinutes: 5 })).toBe(120);
  });
  it('15-minute increments', () => expect(roundBillableMinutes(50, { incrementMinutes: 15, graceMinutes: 0, minimumMinutes: 0 })).toBe(60));
  it('zero time bills nothing', () => expect(roundBillableMinutes(0, tier)).toBe(0));
});

describe('timer maths', () => {
  it('excludes paused time', () => {
    const segs = [seg(TUE(14, 0), TUE(14, 30)), seg(TUE(14, 45), TUE(15, 35))];
    expect(activeMinutes(segs)).toBe(80);
    expect(pausedMinutes(segs)).toBe(15);
  });
  it('running segment counts to now', () => {
    expect(activeMinutes([seg(TUE(14, 0), null)], new Date(TUE(14, 25)))).toBe(25);
  });
  it('preview shows time until the next hour is charged', () => {
    const p = previewIncrement(80, defaultRateCard().onsite);
    expect(p.billedMinutes).toBe(120);
    expect(p.minutesUntilNext).toBe(40);
  });
});

describe('after-hours & emergency tiers', () => {
  const card = defaultRateCard();
  it('weekday 14:00 is standard', () => expect(tierFor(new Date(TUE(14)), 'onsite', false, card)).toBe('standard'));
  it('weekday 18:30 is after-hours', () => expect(isAfterHours(new Date(TUE(18, 30)), card)).toBe(true));
  it('Sunday is after-hours', () => expect(isAfterHours(new Date(2024, 11, 1, 10), card)).toBe(true));
  it('Christmas Day is after-hours', () => expect(isAfterHours(new Date(2024, 11, 25, 10), card)).toBe(true));
  it('Saturday afternoon is after-hours, morning is not', () => {
    expect(isAfterHours(new Date(2024, 11, 7, 10), card)).toBe(false);
    expect(isAfterHours(new Date(2024, 11, 7, 14), card)).toBe(true);
  });
  it('emergency overrides everything', () => expect(tierFor(new Date(TUE(10)), 'onsite', true, card)).toBe('emergency'));
  it('off-site work at night is standard by default', () => expect(tierFor(new Date(TUE(21)), 'offsite', false, card)).toBe('standard'));
});

describe('charging a call-out', () => {
  const card = defaultRateCard(); // R550/h, R350 call-out
  it('scheduled for 1h but took 1h20m → call-out + 2 hours', () => {
    const { lines, charge } = chargeSession({ id: 's1', kind: 'onsite', segments: [seg(TUE(14, 2), TUE(15, 22))] }, card);
    expect(charge.billedMinutes).toBe(120);
    expect(lines.map((l) => [l.kind, l.quantity, l.amount])).toEqual([
      ['callout', 1, 35000],
      ['labour', 2, 110000],
    ]);
    expect(lines[1]!.detail).toContain('14:02–15:22');
    expect(lines[1]!.detail).toContain('per hour or part thereof');
  });
  it('after-hours visit uses after-hours fees', () => {
    const { lines } = chargeSession({ id: 's2', kind: 'onsite', segments: [seg(TUE(18, 0), TUE(18, 40))] }, card);
    expect(lines[0]!.amount).toBe(65000);
    expect(lines[1]!.unitPrice).toBe(75000);
  });
  it('client rate overrides apply to standard work', () => {
    const { lines } = chargeSession({ id: 's3', kind: 'onsite', segments: [seg(TUE(9), TUE(10))] }, card, { hourlyRate: 40000, calloutFee: 0 });
    expect(lines).toHaveLength(1);
    expect(lines[0]!.amount).toBe(40000);
  });
  it('split mode divides time at closing time', () => {
    const split = { ...card, afterHours: { ...card.afterHours, mode: 'split' as const } };
    const { lines } = chargeSession({ id: 's4', kind: 'onsite', segments: [seg(TUE(16, 0), TUE(17, 50))] }, split);
    const labour = lines.filter((l) => l.kind === 'labour');
    expect(labour.map((l) => l.tier)).toEqual(['standard', 'after_hours']);
    expect(labour.reduce((s, l) => s + l.quantity, 0)).toBe(2);
  });
});

describe('bundling several visits and off-site sessions into one invoice', () => {
  const card = defaultRateCard();
  it('charges one call-out per appointment and pools off-site time', () => {
    const { lines } = chargeSessions(
      [
        { id: 'a', kind: 'onsite', appointmentId: 'appt1', segments: [seg(TUE(9), TUE(9, 50))] },
        { id: 'b', kind: 'onsite', appointmentId: 'appt1', segments: [seg(TUE(10), TUE(10, 20))] },
        { id: 'c', kind: 'offsite', segments: [seg(at(2024, 12, 4, 19), at(2024, 12, 4, 19, 40))] },
        { id: 'd', kind: 'offsite', segments: [seg(at(2024, 12, 5, 20), at(2024, 12, 5, 20, 35))] },
      ],
      card,
    );
    expect(lines.filter((l) => l.kind === 'callout')).toHaveLength(1);
    const offsite = lines.find((l) => l.description.includes('off-site'))!;
    expect(offsite.quantity).toBe(2); // 75 min pooled → 2 hours
    expect(offsite.sessionIds).toEqual(['c', 'd']);
  });
});

describe('invoice builder', () => {
  it('adds materials and totals with VAT when registered', () => {
    const card = { ...defaultRateCard(), vat: { registered: true, rate: 0.15 } };
    const built = buildInvoiceLines({
      card,
      sessions: [{ id: 's', kind: 'onsite', segments: [seg(TUE(10), TUE(10, 45))] }],
      materials: [{ id: 'm', description: '8GB DDR4 RAM', qty: 1, unitPrice: 45000 }],
    });
    const t = computeTotals(built.lines, card.vat);
    expect(t.subtotal).toBe(35000 + 55000 + 45000);
    expect(t.vat).toBe(Math.round(135000 * 0.15));
    expect(t.total).toBe(t.subtotal + t.vat);
  });
  it('work summary groups billable notes by day', () => {
    const s = workSummaryFromNotes([
      { at: TUE(10), text: 'Upgraded RAM to 16GB', kind: 'task', billable: true },
      { at: TUE(11), text: 'Client said grandson broke it', kind: 'note', billable: false },
      { at: at(2024, 12, 5, 9), text: 'Installed updates', kind: 'task', billable: true },
    ]);
    expect(s).toHaveLength(2);
    expect(s[0]).toContain('Upgraded RAM');
  });
});
