/**
 * Document numbering.
 *
 * Pattern tokens:
 *   {SEQ} / {SEQ:4}     running number across all invoices (zero-padded to 4)
 *   {CSEQ} / {CSEQ:3}   this client's invoice count (1st, 2nd, 3rd invoice for this client)
 *   {CLIENT}            client code, e.g. BOTHM
 *   {YYYY} {YY} {MM} {DD}
 * Default: "STT-{CLIENT}-{CSEQ:3}" → STT-BOTHM-004 (Mrs Botha's 4th invoice).
 */
export interface NumberContext {
  seq: number;
  clientSeq: number;
  clientCode: string;
  date: Date;
}

export function formatDocNumber(pattern: string, ctx: NumberContext): string {
  const pad = (n: number, w?: string) => (w ? String(n).padStart(Number(w), '0') : String(n));
  return pattern.replace(/\{(SEQ|CSEQ|CLIENT|YYYY|YY|MM|DD)(?::(\d+))?\}/g, (_m, token: string, width?: string) => {
    switch (token) {
      case 'SEQ':
        return pad(ctx.seq, width);
      case 'CSEQ':
        return pad(ctx.clientSeq, width);
      case 'CLIENT':
        return ctx.clientCode;
      case 'YYYY':
        return String(ctx.date.getFullYear());
      case 'YY':
        return String(ctx.date.getFullYear()).slice(-2);
      case 'MM':
        return String(ctx.date.getMonth() + 1).padStart(2, '0');
      case 'DD':
        return String(ctx.date.getDate()).padStart(2, '0');
      default:
        return '';
    }
  });
}

/** "van der Merwe", "Maria" → "VANDM"; unique against `existing` by appending 2, 3, ... */
export function makeClientCode(
  p: { firstName?: string; lastName?: string; companyName?: string },
  existing: Iterable<string>,
): string {
  const taken = new Set([...existing].map((c) => c.toUpperCase()));
  const letters = (s?: string) => (s ?? '').normalize('NFD').replace(/[^A-Za-z]/g, '').toUpperCase();
  const main = letters(p.lastName) || letters(p.companyName) || letters(p.firstName) || 'CLIENT';
  const initial = p.lastName ? letters(p.firstName).slice(0, 1) : '';
  const base = (main.slice(0, 4) + initial).padEnd(3, 'X');
  if (!taken.has(base)) return base;
  for (let i = 2; i < 1000; i++) {
    const c = `${base}${i}`;
    if (!taken.has(c)) return c;
  }
  return `${base}${Date.now() % 10000}`;
}

/** "JOB-0042" */
export function formatJobNumber(seq: number): string {
  return `JOB-${String(seq).padStart(4, '0')}`;
}
