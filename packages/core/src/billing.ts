/**
 * Billing engine — turns real timer data into charges.
 *
 * Key rule from the business: charge "per hour or part thereof" on the ACTUAL time spent
 * (timer start → stop, excluding pauses), never on the scheduled appointment length.
 * 1h20m on site → 2 hours billed.
 */
import type { Cents, RateOverrides, SessionKind, TimeSegment } from './types';
import { formatDate, formatDuration, formatTime, hhmmToMinutes, MS_MIN, toDate } from './dates';
import { publicHolidayName, type Holiday } from './holidays';

export type Tier = 'standard' | 'after_hours' | 'emergency';

export interface RateTier {
  hourlyRate: Cents;
  /** Billing increment. 60 = "per hour or part thereof". */
  incrementMinutes: number;
  /** Minutes over an increment that are forgiven (e.g. 5 → 1h04m bills as 1h). */
  graceMinutes: number;
  /** Minimum billable time per session/visit. */
  minimumMinutes: number;
}

export interface DayHours {
  open: string; // "08:00"
  close: string; // "17:00"
}

export interface RateCard {
  currencySymbol: string;
  onsite: RateTier;
  offsite: RateTier;
  calloutFee: Cents;
  afterHours: {
    enabled: boolean;
    calloutFee: Cents;
    hourlyRate: Cents;
    /** by_start: whole visit billed at the tier it started in. split: minutes split at closing time. */
    mode: 'by_start' | 'split';
    appliesToOffsite: boolean;
  };
  emergency: {
    enabled: boolean;
    calloutFee: Cents;
    hourlyRate: Cents;
  };
  /** Index 0 = Sunday … 6 = Saturday. null = closed all day (so any work is after-hours). */
  businessHours: (DayHours | null)[];
  holidaysAreAfterHours: boolean;
  extraHolidays: Holiday[];
  /** per_invoice: add up all off-site time on the invoice first, then round once. */
  offsiteRounding: 'per_session' | 'per_invoice';
  vat: { registered: boolean; rate: number };
}

export const TIER_LABEL: Record<Tier, string> = {
  standard: 'Standard',
  after_hours: 'After-hours',
  emergency: 'Emergency',
};

/* ───────────── time maths ───────────── */

/** Active (un-paused) minutes. A running segment counts up to `now`. */
export function activeMinutes(segments: TimeSegment[], now: Date = new Date()): number {
  let ms = 0;
  for (const s of segments) {
    const start = toDate(s.start).getTime();
    const end = s.end ? toDate(s.end).getTime() : now.getTime();
    ms += Math.max(0, end - start);
  }
  return ms / MS_MIN;
}

/**
 * Paused minutes between segments. When `includeCurrentPause` is set and the session is paused
 * right now, the time since the last segment closed is counted too.
 */
export function pausedMinutes(segments: TimeSegment[], now: Date = new Date(), includeCurrentPause = false): number {
  const sorted = [...segments].sort((a, b) => a.start.localeCompare(b.start));
  let ms = 0;
  for (let i = 1; i < sorted.length; i++) {
    const prevEnd = sorted[i - 1].end;
    if (!prevEnd) continue;
    ms += Math.max(0, toDate(sorted[i].start).getTime() - toDate(prevEnd).getTime());
  }
  const last = sorted[sorted.length - 1];
  if (includeCurrentPause && last?.end) ms += Math.max(0, now.getTime() - toDate(last.end).getTime());
  return ms / MS_MIN;
}

export function sessionBounds(segments: TimeSegment[], now: Date = new Date()): { start: Date; end: Date } {
  const sorted = [...segments].sort((a, b) => a.start.localeCompare(b.start));
  const start = sorted.length ? toDate(sorted[0].start) : now;
  const last = sorted[sorted.length - 1];
  const end = last?.end ? toDate(last.end) : now;
  return { start, end };
}

/** Rounds actual minutes up to the billing increment, honouring grace and minimum. */
export function roundBillableMinutes(actual: number, tier: Pick<RateTier, 'incrementMinutes' | 'graceMinutes' | 'minimumMinutes'>): number {
  const inc = Math.max(1, tier.incrementMinutes);
  if (actual <= 0) return 0;
  // Ignore sub-second noise so that exactly 60:00 doesn't become 2 hours.
  const a = Math.floor(actual * 60) / 60;
  let units = Math.ceil(a / inc - 1e-9);
  if (units > 1 && a - (units - 1) * inc <= tier.graceMinutes) units -= 1;
  return Math.max(units * inc, tier.minimumMinutes);
}

/** For the live timer: what's billable right now and how long until the next increment kicks in. */
export function previewIncrement(actual: number, tier: RateTier): { billedMinutes: number; minutesUntilNext: number } {
  const billed = roundBillableMinutes(Math.max(actual, 0.0001), tier);
  const graceEdge = billed + tier.graceMinutes;
  return { billedMinutes: billed, minutesUntilNext: Math.max(0, graceEdge - actual) };
}

export function isAfterHours(d: Date, card: RateCard): boolean {
  if (card.holidaysAreAfterHours && publicHolidayName(d, card.extraHolidays)) return true;
  const hours = card.businessHours[d.getDay()];
  if (!hours) return true;
  const m = d.getHours() * 60 + d.getMinutes();
  return m < hhmmToMinutes(hours.open) || m >= hhmmToMinutes(hours.close);
}

export function tierFor(start: Date, kind: SessionKind, emergency: boolean, card: RateCard): Tier {
  if (emergency && card.emergency.enabled) return 'emergency';
  if (card.afterHours.enabled && (kind === 'onsite' || card.afterHours.appliesToOffsite) && isAfterHours(start, card)) {
    return 'after_hours';
  }
  return 'standard';
}

export function hourlyRateFor(kind: SessionKind, tier: Tier, card: RateCard, ov?: RateOverrides | null): Cents {
  if (tier === 'emergency') return card.emergency.hourlyRate;
  if (tier === 'after_hours') return card.afterHours.hourlyRate;
  if (kind === 'offsite') return ov?.offsiteHourlyRate ?? card.offsite.hourlyRate;
  return ov?.hourlyRate ?? card.onsite.hourlyRate;
}

export function calloutFeeFor(tier: Tier, card: RateCard, ov?: RateOverrides | null): Cents {
  if (tier === 'emergency') return card.emergency.calloutFee;
  if (tier === 'after_hours') return card.afterHours.calloutFee;
  return ov?.calloutFee ?? card.calloutFee;
}

/** Splits active minutes into in-hours vs after-hours (minute resolution). */
export function splitByBusinessHours(segments: TimeSegment[], card: RateCard, now: Date = new Date()): { normal: number; after: number; lastTier: Tier } {
  let normal = 0;
  let after = 0;
  let lastTier: Tier = 'standard';
  for (const s of segments) {
    const start = toDate(s.start).getTime();
    const end = s.end ? toDate(s.end).getTime() : now.getTime();
    for (let t = start; t < end; t += MS_MIN) {
      const slice = Math.min(MS_MIN, end - t) / MS_MIN;
      if (isAfterHours(new Date(t), card)) {
        after += slice;
        lastTier = 'after_hours';
      } else {
        normal += slice;
        lastTier = 'standard';
      }
    }
  }
  return { normal, after, lastTier };
}

/* ───────────── charging ───────────── */

export interface SessionInput {
  id: string;
  kind: SessionKind;
  segments: TimeSegment[];
  emergency?: boolean;
  appointmentId?: string | null;
  /** false → no call-out fee for this visit (warranty follow-up, waived...). Default true for on-site. */
  chargeCallout?: boolean;
}

export interface ChargeLine {
  kind: 'callout' | 'labour';
  description: string;
  detail?: string;
  quantity: number;
  unit: string;
  unitPrice: Cents;
  amount: Cents;
  sessionIds: string[];
  tier: Tier;
}

export interface SessionCharge {
  sessionId: string;
  kind: SessionKind;
  tier: Tier;
  start: Date;
  end: Date;
  actualMinutes: number;
  pausedMinutes: number;
  billedMinutes: number;
  hourlyRate: Cents;
}

const hoursQty = (minutes: number) => Math.round((minutes / 60) * 100) / 100;
const fmtHours = (minutes: number) => {
  const h = hoursQty(minutes);
  return `${h} ${h === 1 ? 'hour' : 'hours'}`;
};
const labourAmount = (rate: Cents, minutes: number) => Math.round((rate * minutes) / 60);
const tierSuffix = (t: Tier) => (t === 'standard' ? '' : ` (${TIER_LABEL[t].toLowerCase()})`);

function roundingNote(tier: RateTier): string {
  if (tier.incrementMinutes === 60) return 'per hour or part thereof';
  return `per ${tier.incrementMinutes} min or part thereof`;
}

/** Charges for a single session, before call-out de-duplication. */
export function chargeSession(s: SessionInput, card: RateCard, ov?: RateOverrides | null, now: Date = new Date()): { charge: SessionCharge; lines: ChargeLine[] } {
  const { start, end } = sessionBounds(s.segments, now);
  const actual = activeMinutes(s.segments, now);
  const paused = pausedMinutes(s.segments, now);
  const rateTier = s.kind === 'onsite' ? card.onsite : card.offsite;
  const tier = tierFor(start, s.kind, !!s.emergency, card);
  const billed = roundBillableMinutes(actual, rateTier);
  const rate = hourlyRateFor(s.kind, tier, card, ov);
  const charge: SessionCharge = {
    sessionId: s.id,
    kind: s.kind,
    tier,
    start,
    end,
    actualMinutes: actual,
    pausedMinutes: paused,
    billedMinutes: billed,
    hourlyRate: rate,
  };

  const lines: ChargeLine[] = [];
  const when = `${formatDate(start)}, ${formatTime(start)}–${formatTime(end)}`;
  const pauseNote = paused >= 1 ? ` · ${formatDuration(paused)} paused, not charged` : '';
  const kindLabel = s.kind === 'onsite' ? 'on-site' : 'off-site / remote';

  if (s.kind === 'onsite' && s.chargeCallout !== false) {
    const fee = calloutFeeFor(tier, card, ov);
    if (fee > 0) {
      lines.push({
        kind: 'callout',
        description: `Call-out fee${tierSuffix(tier)}`,
        detail: formatDate(start),
        quantity: 1,
        unit: 'ea',
        unitPrice: fee,
        amount: fee,
        sessionIds: [s.id],
        tier,
      });
    }
  }

  const splitMode =
    s.kind === 'onsite' && tier !== 'emergency' && card.afterHours.enabled && card.afterHours.mode === 'split';
  if (splitMode) {
    const { normal, after, lastTier } = splitByBusinessHours(s.segments, card, now);
    if (normal > 0 && after > 0) {
      const inc = Math.max(1, rateTier.incrementMinutes);
      const units = billed / inc;
      let afterUnits = Math.round((units * after) / (normal + after));
      if (afterUnits === 0 && lastTier === 'after_hours') afterUnits = 1;
      afterUnits = Math.min(units, afterUnits);
      const normalUnits = units - afterUnits;
      const parts: [Tier, number, number][] = [
        ['standard', normalUnits * inc, normal],
        ['after_hours', afterUnits * inc, after],
      ];
      for (const [t, mins, act] of parts) {
        if (mins <= 0) continue;
        const r = hourlyRateFor(s.kind, t, card, ov);
        lines.push({
          kind: 'labour',
          description: `Labour — ${kindLabel}${tierSuffix(t)}`,
          detail: `${when} · ${formatDuration(act)} ${t === 'standard' ? 'within' : 'after'} business hours → ${fmtHours(mins)}`,
          quantity: hoursQty(mins),
          unit: 'hr',
          unitPrice: r,
          amount: labourAmount(r, mins),
          sessionIds: [s.id],
          tier: t,
        });
      }
      return { charge, lines };
    }
  }

  if (billed > 0) {
    lines.push({
      kind: 'labour',
      description: `Labour — ${kindLabel}${tierSuffix(tier)}`,
      detail: `${when} · ${formatDuration(actual)} actual → ${fmtHours(billed)} (${roundingNote(rateTier)})${pauseNote}`,
      quantity: hoursQty(billed),
      unit: 'hr',
      unitPrice: rate,
      amount: labourAmount(rate, billed),
      sessionIds: [s.id],
      tier,
    });
  }
  return { charge, lines };
}

/**
 * Charges for a set of sessions going onto one invoice.
 *  - Call-out fee once per appointment (two timer sessions for the same visit = one call-out).
 *  - Off-site time can be pooled and rounded once (offsiteRounding = per_invoice).
 */
export function chargeSessions(
  sessions: SessionInput[],
  card: RateCard,
  ov?: RateOverrides | null,
  now: Date = new Date(),
): { charges: SessionCharge[]; lines: ChargeLine[] } {
  const ordered = [...sessions].sort((a, b) => sessionBounds(a.segments, now).start.getTime() - sessionBounds(b.segments, now).start.getTime());
  const charges: SessionCharge[] = [];
  const lines: ChargeLine[] = [];
  const calloutSeen = new Set<string>();
  const pooled: SessionInput[] = [];

  for (const s of ordered) {
    if (s.kind === 'offsite' && card.offsiteRounding === 'per_invoice') {
      pooled.push(s);
      continue;
    }
    const key = s.appointmentId ?? s.id;
    const chargeCallout = s.chargeCallout !== false && !calloutSeen.has(key);
    if (s.kind === 'onsite' && chargeCallout) calloutSeen.add(key);
    const res = chargeSession({ ...s, chargeCallout }, card, ov, now);
    charges.push(res.charge);
    lines.push(...res.lines);
  }

  if (pooled.length) {
    // group pooled off-site sessions by tier and round each group once
    const groups = new Map<Tier, { sessions: SessionInput[]; actual: number; charges: SessionCharge[] }>();
    for (const s of pooled) {
      const { charge } = chargeSession(s, card, ov, now);
      charges.push(charge);
      const g = groups.get(charge.tier) ?? { sessions: [], actual: 0, charges: [] };
      g.sessions.push(s);
      g.actual += charge.actualMinutes;
      g.charges.push(charge);
      groups.set(charge.tier, g);
    }
    for (const [tier, g] of groups) {
      const billed = roundBillableMinutes(g.actual, card.offsite);
      const rate = hourlyRateFor('offsite', tier, card, ov);
      // record pooled billing back on the charges proportionally (for reports)
      for (const c of g.charges) c.billedMinutes = g.actual > 0 ? (billed * c.actualMinutes) / g.actual : 0;
      const parts = g.charges.map((c) => `${formatDate(c.start, false)} ${formatDuration(c.actualMinutes)}`);
      lines.push({
        kind: 'labour',
        description: `Labour — off-site / remote work${tierSuffix(tier)}`,
        detail: `${g.sessions.length} session${g.sessions.length > 1 ? 's' : ''}: ${parts.join(', ')} = ${formatDuration(g.actual)} → ${fmtHours(billed)} (${roundingNote(card.offsite)})`,
        quantity: hoursQty(billed),
        unit: 'hr',
        unitPrice: rate,
        amount: labourAmount(rate, billed),
        sessionIds: g.sessions.map((s) => s.id),
        tier,
      });
    }
  }

  return { charges, lines };
}
