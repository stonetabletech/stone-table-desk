/**
 * Natural-language search that works fully offline.
 *
 *   "When was that one appointment in Amber Valley where I worked on upgrading RAM in someone's
 *    computer? I think it was an afternoon appointment sometime last year, and it was for a
 *    female client. Show me the invoice."
 *
 * → place: Amber Valley · date: last year · time: afternoon · gender: female · types: invoice
 *   · keywords: ram (memory, dimm…), upgrade (upgraded, installed…), computer (pc, laptop…)
 *
 * `parseQuery` turns text into structured filters; `runSearch` filters + ranks documents and
 * gradually relaxes the vaguest filters if nothing matches. An optional AI interpreter (web app)
 * can produce the same `ParsedQuery` shape for very loose questions.
 */
import {
  addDays,
  addMonths,
  endOfDay,
  endOfMonth,
  endOfYear,
  startOfDay,
  startOfMonth,
  startOfWeek,
  startOfYear,
} from './dates';

export type DocType = 'visit' | 'job' | 'invoice' | 'note' | 'client' | 'photo' | 'password' | 'device' | 'payment';
export type TimeOfDay = 'morning' | 'afternoon' | 'evening' | 'night';

export interface DateRange {
  from: Date;
  to: Date;
  label: string;
}

export interface TermGroup {
  term: string;
  alts: string[];
}

export interface ParsedQuery {
  raw: string;
  terms: TermGroup[];
  dateRange?: DateRange;
  timeOfDay?: TimeOfDay;
  weekdays?: number[];
  gender?: 'female' | 'male';
  places: string[];
  people: string[];
  types: DocType[];
  status?: 'unpaid' | 'paid' | 'overdue';
  afterHours?: boolean;
}

export interface ParseContext {
  now?: Date;
  /** Known suburbs/estates/cities from client addresses. */
  places?: string[];
  /** Known client names (full names, surnames, "Mrs Botha"...). */
  people?: string[];
}

const MONTHS: Record<string, number> = {
  january: 0, jan: 0, february: 1, feb: 1, march: 2, mar: 2, april: 3, apr: 3, may: 4, june: 5, jun: 5,
  july: 6, jul: 6, august: 7, aug: 7, september: 8, sep: 8, sept: 8, october: 9, oct: 9, november: 10,
  nov: 10, december: 11, dec: 11,
};
const WEEKDAYS: Record<string, number> = {
  sunday: 0, monday: 1, tuesday: 2, wednesday: 3, thursday: 4, friday: 5, saturday: 6,
};
const NUMBER_WORDS: Record<string, number> = {
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, couple: 2, few: 3, several: 4,
};

const FEMALE = new Set(['female', 'woman', 'women', 'lady', 'ladies', 'granny', 'gran', 'grandma', 'grandmother', 'mrs', 'ms', 'miss', 'madam', "ma'am", 'maam', 'mevrou', 'she', 'her', 'widow', 'aunty', 'auntie', 'ouma', 'mother', 'mom', 'mum', 'girl']);
const MALE = new Set(['male', 'man', 'men', 'gentleman', 'gent', 'guy', 'mr', 'sir', 'oupa', 'grandpa', 'grandfather', 'he', 'him', 'his', 'uncle', 'oom', 'father', 'dad', 'boy', 'widower']);

const TYPE_WORDS: Record<string, DocType> = {
  invoice: 'invoice', invoices: 'invoice', bill: 'invoice', billed: 'invoice', statement: 'invoice', quote: 'invoice',
  photo: 'photo', photos: 'photo', picture: 'photo', pictures: 'photo', pic: 'photo', pics: 'photo', image: 'photo', images: 'photo', snap: 'photo',
  password: 'password', passwords: 'password', login: 'password', logins: 'password', username: 'password', pin: 'password', credentials: 'password',
  appointment: 'visit', appointments: 'visit', callout: 'visit', 'call-out': 'visit', visit: 'visit', visits: 'visit', booking: 'visit', job: 'job', jobs: 'job', project: 'job',
  note: 'note', notes: 'note',
  payment: 'payment', payments: 'payment', paid: 'payment',
  device: 'device', devices: 'device', serial: 'device', model: 'device', specs: 'device',
  contact: 'client', contacts: 'client',
};

const STOP = new Set(
  (
    "a an the and or but if so of to in on at by for from with about as into onto over under than that this these those there here " +
    "i me my mine we us our you your he she it its they them their his her him who whom whose which what when where why how " +
    "is am are was were be been being do does did done doing have has had having can could would should will shall may might must " +
    "one ones some someone someones somebody something sometime sometimes any anyone anything thing things stuff " +
    "show find get give tell look looking search pull bring see open display want need needed please help " +
    "think thought remember recall maybe probably perhaps guess believe kind sort like just really very also too again " +
    "worked work working went go going came come did was client clients customer customers person people someone's " +
    "time times day days details detail info information record records all every each other another same " +
    "last this next ago year years month months week weeks recently recent lately around during since before after " +
    "morning afternoon evening night today yesterday tonight back then now done fixed fix fixing sorted " +
    "female male woman man lady ladies gentleman mrs mr ms miss sir madam granny gran grandma grandpa"
  ).split(/\s+/),
);

/** Domain synonyms: each key expands to alternatives that count as the same idea. */
const SYNONYMS: string[][] = [
  ['ram', 'memory', 'dimm', 'sodimm', 'ddr'],
  ['ssd', 'hard drive', 'hdd', 'harddrive', 'disk', 'drive', 'storage', 'nvme'],
  ['wifi', 'wi-fi', 'wireless', 'router', 'network', 'internet', 'mesh'],
  ['internet', 'wifi', 'fibre', 'fiber', 'lte', 'router', 'adsl', 'data'],
  ['router', 'wifi', 'modem', 'fibre', 'ont'],
  ['tv', 'television', 'smart tv', 'hdmi', 'decoder', 'dstv', 'channels', 'telly'],
  ['printer', 'printing', 'print', 'scanner', 'ink', 'toner', 'cartridge'],
  ['laptop', 'notebook', 'computer', 'pc', 'macbook', 'chromebook'],
  ['computer', 'pc', 'laptop', 'desktop', 'tower', 'imac', 'macbook'],
  ['pc', 'computer', 'desktop', 'laptop'],
  ['virus', 'malware', 'antivirus', 'scam', 'hacked', 'popup', 'pop-up', 'scammer'],
  ['email', 'e-mail', 'gmail', 'outlook', 'hotmail', 'mail', 'inbox'],
  ['phone', 'cellphone', 'cell', 'smartphone', 'iphone', 'android', 'mobile', 'samsung'],
  ['tablet', 'ipad', 'tab'],
  ['upgrade', 'upgraded', 'upgrading', 'install', 'installed', 'replace', 'replaced', 'added', 'fitted', 'swapped'],
  ['install', 'installed', 'setup', 'set up', 'configured', 'configure'],
  ['setup', 'set up', 'install', 'configured'],
  ['backup', 'back up', 'backed up', 'onedrive', 'google drive', 'icloud', 'photos'],
  ['update', 'updated', 'updates', 'upgrade'],
  ['slow', 'speed', 'performance', 'sluggish', 'faster', 'cleanup', 'clean up'],
  ['screen', 'display', 'monitor'],
  ['cable', 'cables', 'wiring', 'wire', 'hdmi', 'cord'],
  ['wiring', 'cable', 'cables', 'wire', 'hdmi', 'ports', 'behind the tv'],
  ['ports', 'port', 'hdmi', 'usb', 'connections', 'sockets'],
  ['banking', 'bank', 'fnb', 'absa', 'capitec', 'nedbank', 'standard bank', 'investec'],
  ['whatsapp', 'whats app', 'wa'],
  ['camera', 'cctv', 'security camera', 'webcam'],
  ['battery', 'charger', 'charging', 'power'],
  ['speaker', 'sound', 'audio', 'soundbar', 'alexa', 'google home'],
];

const synonymIndex = new Map<string, string[]>();
for (const group of SYNONYMS) {
  const key = group[0]!;
  synonymIndex.set(key, [...new Set([...(synonymIndex.get(key) ?? []), ...group])]);
}

export function stem(word: string): string {
  let w = word.toLowerCase().replace(/['’]s$/, '').replace(/['’]/g, '');
  if (w.length > 5 && w.endsWith('ing')) w = w.slice(0, -3);
  else if (w.length > 4 && w.endsWith('ed')) w = w.slice(0, -2);
  else if (w.length > 4 && w.endsWith('es')) w = w.slice(0, -2);
  else if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) w = w.slice(0, -1);
  return w;
}

function expand(word: string): string[] {
  const s = stem(word);
  const direct = synonymIndex.get(word) ?? synonymIndex.get(s);
  if (direct) return direct;
  // "upgrading" → stem "upgrad" matches the group containing "upgraded"
  for (const alts of synonymIndex.values()) {
    if (alts.some((a) => !a.includes(' ') && stem(a) === s)) return [word, ...alts.filter((a) => a !== word)];
  }
  return [word];
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function seasonRange(season: string, which: 'last' | 'this', now: Date): DateRange | undefined {
  // Southern hemisphere seasons
  const map: Record<string, [number, number]> = { summer: [11, 2], autumn: [2, 3], fall: [2, 3], winter: [5, 3], spring: [8, 3] };
  const def = map[season];
  if (!def) return undefined;
  const [startMonth, len] = def;
  let start = new Date(now.getFullYear(), startMonth, 1);
  if (start > now) start = new Date(now.getFullYear() - 1, startMonth, 1);
  if (which === 'last' && addMonths(start, len) > now) start = new Date(start.getFullYear() - 1, startMonth, 1);
  const end = endOfMonth(addMonths(start, len - 1));
  return { from: start, to: end, label: `${which} ${season}` };
}

export function parseQuery(text: string, ctx: ParseContext = {}): ParsedQuery {
  const now = ctx.now ?? new Date();
  let s = ` ${text.toLowerCase().replace(/[’‘]/g, "'").replace(/[“”]/g, '"')} `;
  const q: ParsedQuery = { raw: text, terms: [], places: [], people: [], types: [] };
  const consume = (re: RegExp) => {
    s = s.replace(re, ' ');
  };

  // ── places & people known from the database (longest first so "Amber Valley" beats "Valley")
  for (const place of [...(ctx.places ?? [])].sort((a, b) => b.length - a.length)) {
    const p = place.trim().toLowerCase();
    if (p.length < 3) continue;
    const re = new RegExp(`\\b${escapeRe(p)}\\b`, 'g');
    if (re.test(s)) {
      q.places.push(place);
      consume(re);
    }
  }
  for (const person of [...(ctx.people ?? [])].sort((a, b) => b.length - a.length)) {
    const p = person.trim().toLowerCase();
    if (p.length < 3) continue;
    const re = new RegExp(`\\b${escapeRe(p)}('s)?\\b`, 'g');
    if (re.test(s)) {
      q.people.push(person);
      consume(re);
    }
  }

  // ── dates
  const setRange = (from: Date, to: Date, label: string) => {
    if (!q.dateRange) q.dateRange = { from, to, label };
  };
  let m: RegExpExecArray | null;

  if ((m = /\b(today|this morning|this afternoon|this evening|tonight)\b/.exec(s))) {
    setRange(startOfDay(now), endOfDay(now), 'today');
    if (m[1] === 'this morning') q.timeOfDay = 'morning';
    if (m[1] === 'this afternoon') q.timeOfDay = 'afternoon';
    if (m[1] === 'this evening' || m[1] === 'tonight') q.timeOfDay = 'evening';
    consume(/\b(today|this morning|this afternoon|this evening|tonight)\b/g);
  }
  if (/\byesterday\b/.test(s)) {
    const y = addDays(now, -1);
    setRange(startOfDay(y), endOfDay(y), 'yesterday');
    consume(/\byesterday\b/g);
  }
  // "3 weeks ago", "a couple of months ago", "a few days ago"
  if ((m = /\b(\d+|a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|couple|few|several)(?: of)?\s+(day|week|month|year)s?\s+ago\b/.exec(s))) {
    const n = /^\d+$/.test(m[1]!) ? Number(m[1]) : NUMBER_WORDS[m[1]!] ?? 1;
    const unit = m[2]!;
    const fuzzy = m[1] === 'few' || m[1] === 'couple' || m[1] === 'several';
    const lo = fuzzy ? Math.max(1, n - 1) : n;
    const hi = fuzzy ? n + 2 : n;
    const label = m[0].trim();
    if (unit === 'year' && !fuzzy) {
      setRange(startOfYear(now.getFullYear() - n), endOfYear(now.getFullYear() - n), label);
    } else {
      const daysPer = unit === 'day' ? 1 : unit === 'week' ? 7 : unit === 'month' ? 30.4 : 365;
      const slack = unit === 'day' ? 0 : daysPer / 2;
      setRange(
        startOfDay(addDays(now, -Math.round(hi * daysPer + slack))),
        endOfDay(addDays(now, -Math.max(0, Math.round(lo * daysPer - slack)))),
        label,
      );
    }
    consume(new RegExp(escapeRe(m[0]), 'g'));
  }
  // "last 3 months", "past two weeks"
  if ((m = /\b(?:last|past|previous)\s+(\d+|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|couple of|few)\s+(day|week|month|year)s?\b/.exec(s))) {
    const word = m[1]!.replace(' of', '');
    const n = /^\d+$/.test(word) ? Number(word) : NUMBER_WORDS[word] ?? 3;
    const unit = m[2]!;
    const from =
      unit === 'day' ? addDays(now, -n) : unit === 'week' ? addDays(now, -7 * n) : unit === 'month' ? addMonths(now, -n) : addMonths(now, -12 * n);
    setRange(startOfDay(from), endOfDay(now), m[0].trim());
    consume(new RegExp(escapeRe(m[0]), 'g'));
  }
  if ((m = /\b(this|last|past|previous)\s+(week|month|year)\b/.exec(s))) {
    const which = m[1]!;
    const unit = m[2]!;
    if (which === 'past') {
      const from = unit === 'week' ? addDays(now, -7) : unit === 'month' ? addMonths(now, -1) : addMonths(now, -12);
      setRange(startOfDay(from), endOfDay(now), m[0].trim());
    } else if (unit === 'week') {
      const start = which === 'this' ? startOfWeek(now) : addDays(startOfWeek(now), -7);
      setRange(start, endOfDay(addDays(start, 6)), `${which} week`);
    } else if (unit === 'month') {
      const ref = which === 'this' ? now : addMonths(startOfMonth(now), -1);
      setRange(startOfMonth(ref), endOfMonth(ref), `${which} month`);
    } else {
      const y = which === 'this' ? now.getFullYear() : now.getFullYear() - 1;
      // keep the year to combine with a month name, e.g. "in March last year"
      setRange(startOfYear(y), endOfYear(y), `${which} year`);
    }
    consume(new RegExp(escapeRe(m[0]), 'g'));
  }
  if ((m = /\b(last|this)\s+(summer|winter|autumn|fall|spring)\b/.exec(s))) {
    const r = seasonRange(m[2]!, m[1] as 'last' | 'this', now);
    if (r) setRange(r.from, r.to, r.label);
    consume(new RegExp(escapeRe(m[0]), 'g'));
  }
  if (/\b(christmas|xmas|festive season)\b/.test(s)) {
    let y = now.getFullYear();
    if (now < new Date(y, 11, 15)) y -= 1;
    setRange(new Date(y, 11, 15), endOfDay(new Date(y + 1, 0, 5)), 'Christmas');
    consume(/\b(christmas|xmas|festive season)\b/g);
  }
  // month names, optionally with a year: "in March", "march 2024", "may 2023"
  const monthRe = /\b(?:(in|during|of|around|early|late|mid|since|before|after)\s+)?(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept|sep|oct|nov|dec)\b(?:\s+(\d{4}))?/;
  if ((m = monthRe.exec(s))) {
    const isMay = m[2] === 'may';
    if (!isMay || m[1] || m[3]) {
      const month = MONTHS[m[2]!]!;
      let year: number;
      if (m[3]) year = Number(m[3]);
      else if (q.dateRange && q.dateRange.to.getTime() - q.dateRange.from.getTime() > 300 * 86_400_000) year = q.dateRange.from.getFullYear();
      else year = month > now.getMonth() ? now.getFullYear() - 1 : now.getFullYear();
      const from = new Date(year, month, 1);
      q.dateRange = { from, to: endOfMonth(from), label: `${m[2]} ${year}` };
      consume(new RegExp(escapeRe(m[0]), 'g'));
    }
  }
  if ((m = /\b(19[89]\d|20[0-4]\d)\b/.exec(s))) {
    const y = Number(m[1]);
    setRange(startOfYear(y), endOfYear(y), String(y));
    consume(new RegExp(`\\b${m[1]}\\b`, 'g'));
  }
  if (/\b(recent|recently|lately|the other day)\b/.test(s)) {
    setRange(startOfDay(addDays(now, -60)), endOfDay(now), 'recently');
    consume(/\b(recent|recently|lately|the other day)\b/g);
  }
  // weekdays: "on a tuesday", "last friday", weekends
  if ((m = /\b(last|this past|on a|on|a)?\s*(sunday|monday|tuesday|wednesday|thursday|friday|saturday)s?\b/.exec(s))) {
    const wd = WEEKDAYS[m[2]!]!;
    if (m[1] === 'last' || m[1] === 'this past') {
      let d = addDays(startOfDay(now), -1);
      while (d.getDay() !== wd) d = addDays(d, -1);
      setRange(d, endOfDay(d), `last ${m[2]}`);
    } else {
      q.weekdays = [wd];
    }
    consume(new RegExp(escapeRe(m[0]), 'g'));
  }
  if (/\bweekends?\b/.test(s)) {
    q.weekdays = [0, 6];
    consume(/\b(over the |on the |last )?weekends?\b/g);
  }

  // ── time of day
  if (!q.timeOfDay) {
    if (/\b(morning|mornings|early|breakfast)\b/.test(s)) q.timeOfDay = 'morning';
    else if (/\b(afternoon|afternoons|lunchtime|after lunch)\b/.test(s)) q.timeOfDay = 'afternoon';
    else if (/\b(evening|evenings|dinner time|supper)\b/.test(s)) q.timeOfDay = 'evening';
    else if (/\b(night|late night|midnight)\b/.test(s)) q.timeOfDay = 'night';
  }
  if (/\b(after[- ]hours|emergency|weekend call)\b/.test(s)) q.afterHours = true;

  // ── status
  if (/\b(unpaid|outstanding|owing|owes|owed|not paid|hasn't paid|hasnt paid)\b/.test(s)) q.status = 'unpaid';
  else if (/\boverdue|late payment|late payers?\b/.test(s)) q.status = 'overdue';

  // ── words: gender, types, keywords
  const words = s.split(/[^a-z0-9'\-+]+/).filter(Boolean);
  const terms: TermGroup[] = [];
  const seen = new Set<string>();
  for (const raw of words) {
    const w = raw.replace(/^'+|'+$/g, '');
    if (!w) continue;
    if (FEMALE.has(w) && !q.gender) q.gender = 'female';
    if (MALE.has(w) && !q.gender) q.gender = 'male';
    const t = TYPE_WORDS[w];
    if (t && !q.types.includes(t)) q.types.push(t);
    if (t && t !== 'device') continue; // "invoice" is a request type, not a keyword
    if (STOP.has(w) || FEMALE.has(w) || MALE.has(w)) continue;
    if (w.length < 2 || /^\d{1,2}$/.test(w)) continue;
    const st = stem(w);
    if (seen.has(st) || STOP.has(st)) continue;
    seen.add(st);
    terms.push({ term: w, alts: expand(w) });
  }
  q.terms = terms;
  return q;
}

/* ───────────────────────── ranking ───────────────────────── */

export interface SearchDoc {
  id: string;
  type: DocType;
  title: string;
  subtitle?: string;
  text: string;
  date?: Date;
  clientId?: string;
  clientName?: string;
  /** Extra names the client is known by ("Mrs Botha", spouse name...) */
  personNames?: string[];
  gender?: 'female' | 'male' | '';
  places: string[];
  afterHours?: boolean;
  status?: 'unpaid' | 'paid' | 'overdue' | 'draft' | 'void';
  route: string;
  related?: { invoiceId?: string; jobId?: string; appointmentId?: string };
}

export interface SearchHit {
  doc: SearchDoc;
  score: number;
  matched: string[];
}

export interface SearchResult {
  query: ParsedQuery;
  hits: SearchHit[];
  /** Filters that were dropped because nothing matched with them. */
  relaxed: string[];
}

export function timeOfDayOf(d: Date): TimeOfDay {
  const h = d.getHours();
  if (h >= 5 && h < 12) return 'morning';
  if (h >= 12 && h < 17) return 'afternoon';
  if (h >= 17 && h < 21) return 'evening';
  return 'night';
}

const norm = (s: string) => ` ${s.toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9+\-]+/g, ' ')} `;

function altMatches(hay: string, alt: string): boolean {
  const a = alt.toLowerCase().replace(/['’]/g, '');
  if (a.includes(' ')) return hay.includes(` ${a}`);
  const st = stem(a);
  return hay.includes(` ${st.length >= 3 ? st : a}`);
}

type FilterKey = 'time' | 'weekday' | 'gender' | 'date' | 'place' | 'people' | 'status';

function passes(doc: SearchDoc, q: ParsedQuery, relax: Set<FilterKey>): boolean {
  if (q.dateRange && !relax.has('date')) {
    if (!doc.date || doc.date < q.dateRange.from || doc.date > q.dateRange.to) return false;
  }
  if (q.timeOfDay && !relax.has('time')) {
    if (!doc.date || timeOfDayOf(doc.date) !== q.timeOfDay) return false;
  }
  if (q.weekdays?.length && !relax.has('weekday')) {
    if (!doc.date || !q.weekdays.includes(doc.date.getDay())) return false;
  }
  if (q.gender && !relax.has('gender')) {
    if (doc.gender && doc.gender !== q.gender) return false;
  }
  if (q.places.length && !relax.has('place')) {
    const docPlaces = doc.places.map((p) => p.toLowerCase());
    if (!q.places.some((p) => docPlaces.some((dp) => dp.includes(p.toLowerCase()) || p.toLowerCase().includes(dp)))) return false;
  }
  if (q.people.length && !relax.has('people')) {
    const names = norm([doc.clientName, ...(doc.personNames ?? [])].join(' '));
    if (!q.people.some((p) => names.includes(norm(p).trim()))) return false;
  }
  if (q.status && !relax.has('status') && doc.type === 'invoice') {
    if (q.status === 'unpaid' && !(doc.status === 'unpaid' || doc.status === 'overdue')) return false;
    if (q.status === 'overdue' && doc.status !== 'overdue') return false;
    if (q.status === 'paid' && doc.status !== 'paid') return false;
  }
  return true;
}

function score(doc: SearchDoc, q: ParsedQuery): { score: number; matched: string[] } {
  const title = norm(`${doc.title} ${doc.subtitle ?? ''}`);
  const body = norm(`${doc.text} ${doc.clientName ?? ''} ${(doc.personNames ?? []).join(' ')}`);
  let sc = 0;
  const matched: string[] = [];
  for (const g of q.terms) {
    let best = 0;
    for (const alt of g.alts) {
      const exact = alt === g.term ? 1 : 0.8; // synonym hits count a little less
      if (altMatches(title, alt)) best = Math.max(best, 3 * exact);
      else if (altMatches(body, alt)) best = Math.max(best, 2 * exact);
    }
    if (best > 0) {
      sc += best;
      matched.push(g.term);
    }
  }
  if (q.terms.length && matched.length === 0) return { score: 0, matched };
  // the more of the question's ideas a document covers, the better
  if (q.terms.length) sc *= 0.5 + matched.length / q.terms.length;
  if (q.types.includes(doc.type)) sc += 2;
  if (q.types.includes('invoice') && doc.related?.invoiceId) sc += 1.5;
  if (doc.type === 'visit' || doc.type === 'job') sc += 0.5;
  if (q.afterHours && doc.afterHours) sc += 1;
  if (!q.terms.length) sc += 1;
  return { score: sc, matched };
}

const RELAX_ORDER: FilterKey[] = ['time', 'weekday', 'gender', 'status', 'date', 'people', 'place'];
const RELAX_LABEL: Record<FilterKey, string> = {
  time: 'time of day',
  weekday: 'day of week',
  gender: 'client gender',
  status: 'payment status',
  date: 'date',
  people: 'client name',
  place: 'place',
};

export function runSearch(docs: SearchDoc[], q: ParsedQuery, limit = 60): SearchResult {
  const relax = new Set<FilterKey>();
  const relaxed: string[] = [];
  const hasAnything = q.terms.length || q.dateRange || q.places.length || q.people.length || q.types.length || q.status;
  if (!hasAnything) return { query: q, hits: [], relaxed };

  const attempt = () => {
    const hits: SearchHit[] = [];
    for (const doc of docs) {
      if (!passes(doc, q, relax)) continue;
      const { score: sc, matched } = score(doc, q);
      if (sc <= 0) continue;
      hits.push({ doc, score: sc, matched });
    }
    hits.sort((a, b) => b.score - a.score || (b.doc.date?.getTime() ?? 0) - (a.doc.date?.getTime() ?? 0));
    return hits;
  };

  let hits = attempt();
  for (const key of RELAX_ORDER) {
    if (hits.length) break;
    const active =
      (key === 'time' && q.timeOfDay) ||
      (key === 'weekday' && q.weekdays?.length) ||
      (key === 'gender' && q.gender) ||
      (key === 'status' && q.status) ||
      (key === 'date' && q.dateRange) ||
      (key === 'people' && q.people.length) ||
      (key === 'place' && q.places.length);
    if (!active) continue;
    relax.add(key);
    relaxed.push(RELAX_LABEL[key]);
    hits = attempt();
  }
  return { query: q, hits: hits.slice(0, limit), relaxed };
}

/** Human summary of how the question was understood (shown as chips in the UI). */
export function describeQuery(q: ParsedQuery): string[] {
  const out: string[] = [];
  if (q.dateRange) out.push(`📅 ${q.dateRange.label}`);
  if (q.timeOfDay) out.push(`🕑 ${q.timeOfDay}`);
  if (q.weekdays?.length) out.push(`📆 ${q.weekdays.map((d) => Object.keys(WEEKDAYS)[d]).join('/')}`);
  if (q.gender) out.push(q.gender === 'female' ? '👩 female client' : '👨 male client');
  for (const p of q.places) out.push(`📍 ${p}`);
  for (const p of q.people) out.push(`👤 ${p}`);
  for (const t of q.types) out.push(`🔎 ${t}`);
  if (q.status) out.push(`💰 ${q.status}`);
  if (q.afterHours) out.push('🌙 after-hours');
  for (const t of q.terms) out.push(`“${t.term}”`);
  return out;
}
