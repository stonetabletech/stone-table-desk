import type { Cents } from './types';

export const toCents = (rands: number): Cents => Math.round(rands * 100);
export const fromCents = (c: Cents): number => c / 100;

/** "R 1 234.50" — South African style with space thousands separators. */
export function formatMoney(c: Cents | null | undefined, symbol = 'R'): string {
  const value = Math.round(c ?? 0);
  const neg = value < 0;
  const abs = Math.abs(value);
  const whole = Math.floor(abs / 100)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  const frac = (abs % 100).toString().padStart(2, '0');
  return `${neg ? '-' : ''}${symbol} ${whole}.${frac}`;
}

/** Accepts "1234.5", "1 234,50", "R1,234.50" → cents. Returns null if not a number. */
export function parseMoney(input: string): Cents | null {
  let s = input.replace(/[^\d.,-]/g, '');
  if (!s) return null;
  if (s.includes(',') && s.includes('.')) s = s.replace(/,/g, '');
  else s = s.replace(',', '.');
  const n = Number(s);
  return Number.isFinite(n) ? Math.round(n * 100) : null;
}

/** Rands as a plain editable string, e.g. 125050 → "1250.50". */
export function centsToInput(c: Cents | null | undefined): string {
  if (c == null) return '';
  return (c / 100).toFixed(2);
}
