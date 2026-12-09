import { describe, expect, it } from 'vitest';
import { parseQuery, runSearch, type SearchDoc } from './search';

const NOW = new Date(2026, 11, 9, 10, 0); // 9 Dec 2026

describe('parseQuery', () => {
  it('understands the Amber Valley RAM question', () => {
    const q = parseQuery(
      "When was that one appointment in Amber Valley where I worked on upgrading ram in someone's computer? I think it was an afternoon appointment sometime last year, and it was for a female client. Show me the invoice and details from that appointment",
      { now: NOW, places: ['Amber Valley', 'Howick', 'Hilton'] },
    );
    expect(q.places).toEqual(['Amber Valley']);
    expect(q.dateRange?.from).toEqual(new Date(2025, 0, 1));
    expect(q.dateRange?.to.getFullYear()).toBe(2025);
    expect(q.timeOfDay).toBe('afternoon');
    expect(q.gender).toBe('female');
    expect(q.types).toContain('invoice');
    expect(q.terms.map((t) => t.term)).toEqual(['upgrading', 'ram', 'computer']);
    expect(q.terms[1]!.alts).toContain('memory');
  });

  it('month names with and without a year', () => {
    expect(parseQuery('printer in march', { now: NOW }).dateRange?.from).toEqual(new Date(2026, 2, 1));
    expect(parseQuery('router jan 2024', { now: NOW }).dateRange?.from).toEqual(new Date(2024, 0, 1));
    expect(parseQuery('wifi in March last year', { now: NOW }).dateRange?.from).toEqual(new Date(2025, 2, 1));
  });

  it('"may" as a verb is not a month', () => {
    expect(parseQuery('I may have fixed her printer', { now: NOW }).dateRange).toBeUndefined();
  });

  it('relative ranges', () => {
    expect(parseQuery('tv last month', { now: NOW }).dateRange?.from).toEqual(new Date(2026, 10, 1));
    const ago = parseQuery('laptop 3 weeks ago', { now: NOW }).dateRange!;
    expect(ago.from < new Date(2026, 10, 18)).toBe(true);
    expect(ago.to > new Date(2026, 10, 18)).toBe(true);
    expect(parseQuery('backup last summer', { now: NOW }).dateRange?.from).toEqual(new Date(2025, 11, 1));
  });

  it('payment status and names', () => {
    const q = parseQuery('who still owes me money from Mrs Botha', { now: NOW, people: ['Mrs Botha', 'Botha'] });
    expect(q.status).toBe('unpaid');
    expect(q.people).toEqual(['Mrs Botha']);
  });
});

describe('runSearch', () => {
  const docs: SearchDoc[] = [
    {
      id: 'v1',
      type: 'visit',
      title: 'Call-out: Slow laptop',
      text: 'Upgraded RAM from 4GB to 8GB in Dell Inspiron. Installed updates.',
      date: new Date(2025, 5, 12, 14, 30),
      clientName: 'Maria Botha',
      gender: 'female',
      places: ['Amber Valley', 'Howick'],
      route: '/jobs/1',
      related: { invoiceId: 'inv1' },
    },
    {
      id: 'v2',
      type: 'visit',
      title: 'Call-out: RAM upgrade',
      text: 'Upgraded memory in desktop PC',
      date: new Date(2025, 7, 2, 9, 0),
      clientName: 'John Smith',
      gender: 'male',
      places: ['Hilton'],
      route: '/jobs/2',
    },
    {
      id: 'v3',
      type: 'visit',
      title: 'Call-out: TV channels',
      text: 'Retuned TV',
      date: new Date(2025, 3, 2, 15, 0),
      clientName: 'Anna Nel',
      gender: 'female',
      places: ['Amber Valley'],
      route: '/jobs/3',
    },
  ];

  it('finds the right visit first', () => {
    const q = parseQuery('afternoon appointment in Amber Valley upgrading ram for a female client last year, show me the invoice', {
      now: NOW,
      places: ['Amber Valley', 'Hilton', 'Howick'],
    });
    const r = runSearch(docs, q);
    expect(r.hits[0]!.doc.id).toBe('v1');
    expect(r.relaxed).toEqual([]);
  });

  it('relaxes vague filters when nothing matches', () => {
    const q = parseQuery('ram upgrade in the morning for a lady', { now: NOW });
    const r = runSearch(docs, q);
    expect(r.hits.length).toBeGreaterThan(0);
    expect(r.relaxed.length).toBeGreaterThan(0);
  });
});
