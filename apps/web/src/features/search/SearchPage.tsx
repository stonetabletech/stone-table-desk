/**
 * "When was that appointment in Amber Valley where I upgraded RAM… afternoon, last year, female client?
 *  Show me the invoice." — understood offline by the built-in parser; optionally by Claude.
 */
import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { describeQuery, formatDate, formatTime, type DocType, type SearchHit } from '@stt/core';
import { Page } from '../../app/Page';
import { usePrefs } from '../../data/hooks';
import { setPrefs } from '../../data/settings';
import { smartSearch } from '../../services/search';
import { aiAvailable } from '../../integrations/ai';
import { useDictation } from '../../lib/speech';
import { Button, Check, cx, Spinner } from '../../components/ui';
import { IconMic, IconSearch } from '../../components/icons';

const TYPE_ICON: Record<DocType, string> = {
  visit: '📅',
  job: '🧰',
  invoice: '🧾',
  note: '📝',
  client: '👤',
  photo: '📷',
  password: '🔑',
  device: '💻',
  payment: '💵',
};

const EXAMPLES = [
  'RAM upgrade in Amber Valley last year, afternoon, female client — show the invoice',
  'Who owes me money?',
  'Mrs Botha wifi password',
  'photos of TV ports',
  'emergency call-outs in winter',
  'printer jobs last month',
];

type Result = Awaited<ReturnType<typeof smartSearch>>;

export function SearchPage() {
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState(params.get('q') ?? '');
  const [res, setRes] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const prefs = usePrefs();
  const nav = useNavigate();
  const inputRef = useRef<HTMLInputElement>(null);
  const useAI = prefs.aiSearch && aiAvailable();

  const run = async (text = q) => {
    if (!text.trim()) return;
    setBusy(true);
    setParams({ q: text }, { replace: true });
    try {
      setRes(await smartSearch(text, { ai: useAI }));
    } finally {
      setBusy(false);
    }
  };

  const dict = useDictation({
    continuous: false,
    onFinal: (t) => {
      setQ(t);
      void run(t);
    },
  });

  useEffect(() => {
    if (params.get('q')) void run(params.get('q')!);
    else inputRef.current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const chips = res ? describeQuery(res.query) : [];
  const best = res?.hits[0];
  const rest = res?.hits.slice(1) ?? [];

  return (
    <Page title="Ask / search" back>
      <div className="stack">
        <form
          className="searchbar"
          onSubmit={(e) => {
            e.preventDefault();
            void run();
          }}
        >
          <IconSearch />
          <input ref={inputRef} placeholder="Ask anything about your clients and work…" value={dict.listening ? dict.interim || 'Listening…' : q} onChange={(e) => setQ(e.target.value)} enterKeyHint="search" />
          {dict.supported ? (
            <button type="button" className={cx('mic', dict.listening && 'on')} onClick={dict.toggle} aria-label="Speak your question">
              <IconMic />
            </button>
          ) : null}
        </form>
        <div className="row wrap">
          <Check
            checked={prefs.aiSearch}
            onChange={(v) => setPrefs({ aiSearch: v })}
            label="Use Claude AI to understand the question"
            hint={prefs.anthropicKey ? 'Only your question is sent — never client data.' : 'Add your Anthropic API key in Settings → AI search to enable.'}
          />
        </div>
        {dict.error ? <div className="tiny muted">🎤 {dict.error}</div> : null}

        {busy ? <Spinner /> : null}

        {!res && !busy ? (
          <div className="stack-sm">
            <div className="label">Try asking</div>
            {EXAMPLES.map((e) => (
              <button
                key={e}
                className="chip"
                style={{ textAlign: 'left', whiteSpace: 'normal' }}
                onClick={() => {
                  setQ(e);
                  void run(e);
                }}
              >
                “{e}”
              </button>
            ))}
          </div>
        ) : null}

        {res && !busy ? (
          <>
            {chips.length ? (
              <div className="interp" aria-label="How your question was understood">
                {res.usedAI ? <span>✨ Claude</span> : null}
                {chips.map((c) => (
                  <span key={c}>{c}</span>
                ))}
              </div>
            ) : null}
            {res.aiError ? <div className="tiny muted">AI unavailable ({res.aiError}) — used the built-in search instead.</div> : null}
            {res.relaxed.length ? <div className="tiny muted">No exact match, so I ignored: {res.relaxed.join(', ')}.</div> : null}
            {best ? (
              <BestMatch hit={best} onOpen={(r) => nav(r)} />
            ) : (
              <div className="empty">Nothing found. Try fewer words, or a client's name or suburb.</div>
            )}
            {rest.length ? (
              <div className="list">
                {rest.map((h) => (
                  <HitRow key={`${h.doc.type}:${h.doc.id}`} hit={h} onOpen={() => nav(h.doc.route)} />
                ))}
              </div>
            ) : null}
          </>
        ) : null}
      </div>
    </Page>
  );
}

function when(h: SearchHit) {
  return h.doc.date ? `${formatDate(h.doc.date)}${h.doc.type === 'visit' ? ` · ${formatTime(h.doc.date)}` : ''}` : '';
}

function BestMatch({ hit, onOpen }: { hit: SearchHit; onOpen: (route: string) => void }) {
  const d = hit.doc;
  return (
    <div className="card best stack-sm">
      <div className="tiny muted">Best match</div>
      <div className="row top">
        <span style={{ fontSize: '1.5rem' }}>{TYPE_ICON[d.type]}</span>
        <div className="grow">
          <div className="bold">{d.title}</div>
          {d.clientName ? <div className="small">{d.clientName}</div> : null}
          <div className="small muted">{when(hit)}</div>
          {d.subtitle ? <div className="small mt pre">{d.subtitle}</div> : null}
        </div>
      </div>
      <div className="row wrap">
        <Button variant="primary" onClick={() => onOpen(d.route)}>
          Open {d.type}
        </Button>
        {d.related?.invoiceId && d.type !== 'invoice' ? <Button onClick={() => onOpen(`/invoices/${d.related!.invoiceId}`)}>🧾 Show the invoice</Button> : null}
        {d.related?.jobId && d.type !== 'job' ? <Button onClick={() => onOpen(`/jobs/${d.related!.jobId}`)}>🧰 Job details</Button> : null}
        {d.related?.appointmentId && d.type !== 'visit' ? <Button onClick={() => onOpen(`/appointments/${d.related!.appointmentId}`)}>📅 Appointment</Button> : null}
        {d.clientId && d.type !== 'client' ? <Button onClick={() => onOpen(`/clients/${d.clientId}`)}>👤 Client</Button> : null}
      </div>
    </div>
  );
}

function HitRow({ hit, onOpen }: { hit: SearchHit; onOpen: () => void }) {
  const d = hit.doc;
  return (
    <div className="item" onClick={onOpen}>
      <span>{TYPE_ICON[d.type]}</span>
      <div className="grow">
        <div className="title ellipsis">{d.title}</div>
        <div className="sub ellipsis">{[d.clientName, when(hit), d.subtitle].filter(Boolean).join(' · ')}</div>
      </div>
    </div>
  );
}
