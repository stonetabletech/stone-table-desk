/**
 * Optional AI-assisted search with Claude. Only the QUESTION (and today's date) is sent —
 * never client records. Claude turns a rambling question into structured filters; the actual
 * search still runs locally on the phone. Falls back to the offline parser on any problem.
 *
 * Uses the owner's own Anthropic API key stored on this device only. A later version can move
 * this call to a server function so the key never sits in the browser.
 */
import Anthropic from '@anthropic-ai/sdk';
import { parseQuery, type DocType, type ParsedQuery } from '@stt/core';
import { getPrefs } from '../data/settings';

const DOC_TYPES: DocType[] = ['visit', 'job', 'invoice', 'note', 'client', 'photo', 'password', 'device', 'payment'];

const nullable = (schema: Record<string, unknown>) => ({ anyOf: [schema, { type: 'null' }] });

const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['keywords', 'dateFrom', 'dateTo', 'timeOfDay', 'gender', 'places', 'people', 'types', 'status'],
  properties: {
    keywords: { type: 'array', items: { type: 'string' }, description: 'Topic words to match in notes/titles, e.g. ["ram","upgrade","laptop"]. No filler words.' },
    dateFrom: nullable({ type: 'string', description: 'YYYY-MM-DD start of the date range implied by the question' }),
    dateTo: nullable({ type: 'string', description: 'YYYY-MM-DD end of the date range' }),
    timeOfDay: nullable({ type: 'string', enum: ['morning', 'afternoon', 'evening', 'night'] }),
    gender: nullable({ type: 'string', enum: ['female', 'male'] }),
    places: { type: 'array', items: { type: 'string' }, description: 'Suburbs, estates, towns mentioned' },
    people: { type: 'array', items: { type: 'string' }, description: 'Client names mentioned, as written' },
    types: { type: 'array', items: { type: 'string', enum: DOC_TYPES }, description: 'What the user wants to see' },
    status: nullable({ type: 'string', enum: ['unpaid', 'paid', 'overdue'] }),
  },
};

interface AiFilters {
  keywords: string[];
  dateFrom: string | null;
  dateTo: string | null;
  timeOfDay: ParsedQuery['timeOfDay'] | null;
  gender: ParsedQuery['gender'] | null;
  places: string[];
  people: string[];
  types: DocType[];
  status: ParsedQuery['status'] | null;
}

export function aiAvailable(): boolean {
  const p = getPrefs();
  return p.aiSearch && !!p.anthropicKey && navigator.onLine;
}

const fuzzyPick = (wanted: string[], known: string[]) =>
  wanted.flatMap((w) => {
    const lw = w.toLowerCase();
    const hit = known.find((k) => k.toLowerCase() === lw) ?? known.find((k) => k.toLowerCase().includes(lw) || lw.includes(k.toLowerCase()));
    return hit ? [hit] : [w];
  });

export async function aiInterpretQuery(question: string, ctx: { now: Date; places: string[]; people: string[] }): Promise<ParsedQuery> {
  const prefs = getPrefs();
  const client = new Anthropic({ apiKey: prefs.anthropicKey, dangerouslyAllowBrowser: true });
  const today = ctx.now.toISOString().slice(0, 10);
  const response = await client.beta.messages.create({
    model: 'claude-opus-5-5',
    max_tokens: 4000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
    system:
      'You convert a field technician\'s spoken question about past client work into search filters for their records ' +
      '(appointments/call-outs, jobs, invoices, notes, photos, client passwords, devices, payments). ' +
      'The business is in South Africa (southern-hemisphere seasons). Today is ' + today + '. ' +
      'Afternoon = 12:00-17:00, morning = 05:00-12:00. Return only what the question implies; use null/empty when unsure.',
    messages: [{ role: 'user', content: question }],
  } as Parameters<typeof client.beta.messages.create>[0]);

  const msg = response as unknown as { stop_reason?: string; content: { type: string; text?: string }[] };
  if (msg.stop_reason === 'refusal') throw new Error('AI declined; using offline search');
  const text = msg.content.find((b) => b.type === 'text')?.text;
  if (!text) throw new Error('Empty AI response');
  const f = JSON.parse(text) as AiFilters;

  // keyword synonyms come from the offline parser so both paths rank the same way
  const base = parseQuery(f.keywords.join(' '), { now: ctx.now });
  const q: ParsedQuery = {
    raw: question,
    terms: base.terms,
    places: fuzzyPick(f.places, ctx.places),
    people: fuzzyPick(f.people, ctx.people),
    types: f.types.filter((t) => DOC_TYPES.includes(t)),
  };
  if (f.dateFrom && f.dateTo) {
    const [y1, m1, d1] = f.dateFrom.split('-').map(Number);
    const [y2, m2, d2] = f.dateTo.split('-').map(Number);
    q.dateRange = { from: new Date(y1!, m1! - 1, d1!), to: new Date(y2!, m2! - 1, d2!, 23, 59, 59, 999), label: `${f.dateFrom} → ${f.dateTo}` };
  }
  if (f.timeOfDay) q.timeOfDay = f.timeOfDay;
  if (f.gender) q.gender = f.gender;
  if (f.status) q.status = f.status;
  return q;
}
