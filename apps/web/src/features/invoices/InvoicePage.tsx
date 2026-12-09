import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  daysOverdue,
  formatDate,
  INVOICE_STATE_LABEL,
  invoiceState,
  lineAmount,
  newId,
  paidFor,
  whatsappPhone,
  type Invoice,
  type InvoiceLine,
  type InvoiceLineKind,
} from '@stt/core';
import { Page } from '../../app/Page';
import { useClient, useClientInvoices, useClientPayments, useRecord } from '../../data/hooks';
import { useSettings } from '../../data/settings';
import { deleteDraft, issueInvoice, markSent, saveInvoiceLines, voidInvoice } from '../../services/invoicing';
import { composeMessage, mailtoUrl, moneyVar, openExternal, whatsappUrl } from '../../lib/links';
import { Badge, Button, Empty, Input, money, MoneyInput, Section, Select, TextArea } from '../../components/ui';
import { toast } from '../../lib/events';
import { STATE_TONE } from '../clients/ClientPage';
import { PaymentSheet } from './PaymentSheet';
import { invoicePdf, pdfFileName } from './pdf';

export function InvoicePage() {
  const { id } = useParams();
  const inv = useRecord<Invoice>('invoices', id);
  const client = useClient(inv?.clientId);
  const payments = useClientPayments(inv?.clientId) ?? [];
  const invoices = useClientInvoices(inv?.clientId) ?? [];
  const settings = useSettings();
  const nav = useNavigate();
  const [editing, setEditing] = useState(false);
  const [paying, setPaying] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  if (inv === undefined) return <Page title="" back>{null}</Page>;
  if (!inv) return <Page title="Invoice not found" back="/invoices"><Empty title="This invoice was deleted" /></Page>;

  const paid = paidFor(inv.id, payments);
  const state = invoiceState(inv, paid);
  const owing = inv.total - paid;
  const invPayments = payments.filter((p) => p.invoiceId === inv.id);

  const pdf = async () => {
    const blob = await invoicePdf(inv, settings, { paid });
    return new File([blob], pdfFileName(inv), { type: 'application/pdf' });
  };
  const download = async () => {
    setBusy('pdf');
    try {
      const f = await pdf();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(f);
      a.download = f.name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
    } finally {
      setBusy(null);
    }
  };
  const message = () =>
    composeMessage('invoice', client, {
      invoiceNumber: inv.number ?? '',
      amount: moneyVar(owing > 0 ? owing : inv.total),
      dueDate: formatDate(inv.dueDate),
      lines: inv.lines.map((l) => `• ${l.description}: ${moneyVar(l.amount)}`).join('\n'),
    });
  /** Android share sheet → choose WhatsApp (or Gmail) and the contact; the PDF goes along. */
  const share = async () => {
    setBusy('share');
    try {
      const f = await pdf();
      const text = message();
      if (navigator.canShare?.({ files: [f] })) {
        await navigator.share({ files: [f], text, title: inv.number ?? 'Invoice' });
        await markSent(inv.id, 'share');
      } else {
        await download();
        openExternal(whatsappUrl(client ? whatsappPhone(client) : undefined, text));
        await markSent(inv.id, 'whatsapp');
        toast('PDF downloaded — attach it in WhatsApp', 'info');
      }
    } catch (e) {
      if ((e as Error).name !== 'AbortError') toast((e as Error).message, 'error');
    } finally {
      setBusy(null);
    }
  };

  return (
    <Page
      title={inv.number ?? 'Draft invoice'}
      back
      actions={inv.status !== 'draft' ? <Badge tone={STATE_TONE[state]}>{INVOICE_STATE_LABEL[state]}</Badge> : null}
    >
      <div className="stack">
        {inv.status === 'draft' ? (
          <div className="callout info small">Draft — check the lines, then issue it. The number ({settings.invoice.numberFormat}) is assigned when issued.</div>
        ) : null}
        {inv.status === 'void' ? <div className="callout danger small">Void{inv.voidReason ? `: ${inv.voidReason}` : ''}. The work on it is free to be billed again.</div> : null}

        {editing && inv.status === 'draft' ? (
          <LinesEditor inv={inv} onDone={() => setEditing(false)} />
        ) : (
          <InvoiceDoc inv={inv} paid={paid} />
        )}

        {inv.status === 'draft' && !editing ? (
          <div className="stack-sm no-print">
            <Button onClick={() => setEditing(true)}>✏️ Edit lines</Button>
            <Button
              variant="primary"
              size="lg"
              block
              busy={busy === 'issue'}
              onClick={async () => {
                setBusy('issue');
                try {
                  const issued = await issueInvoice(inv.id);
                  toast(`Issued ${issued.number}`, 'success');
                } finally {
                  setBusy(null);
                }
              }}
            >
              ✓ Issue invoice
            </Button>
            <Button
              variant="danger"
              onClick={async () => {
                if (!confirm('Delete this draft? The work goes back to unbilled.')) return;
                await deleteDraft(inv.id);
                nav(-1);
              }}
            >
              Delete draft
            </Button>
          </div>
        ) : inv.status === 'issued' ? (
          <div className="stack-sm no-print">
            <div className="actions">
              <button className="action" onClick={share} disabled={!!busy}>
                <span className="ic">💬</span>Send
              </button>
              <button className="action" onClick={download} disabled={!!busy}>
                <span className="ic">📄</span>PDF
              </button>
              <button className="action" onClick={() => window.print()}>
                <span className="ic">🖨️</span>Print
              </button>
              <button
                className="action"
                disabled={!inv.billTo.email}
                onClick={async () => {
                  window.location.href = mailtoUrl(inv.billTo.email ?? '', `Invoice ${inv.number} from ${settings.business.name}`, message());
                  await markSent(inv.id, 'email');
                  toast('Attach the PDF (download it with the PDF button)', 'info');
                }}
              >
                <span className="ic">✉️</span>Email
              </button>
              <button className="action" onClick={() => setPaying(true)}>
                <span className="ic">💵</span>Paid
              </button>
            </div>
            {inv.sentAt ? (
              <div className="tiny muted">
                Sent {formatDate(inv.sentAt)} via {inv.sentVia}
              </div>
            ) : null}
            {owing > 0 && daysOverdue(inv) > -3 ? (
              <Button
                onClick={() =>
                  openExternal(
                    whatsappUrl(
                      client ? whatsappPhone(client) : undefined,
                      composeMessage('paymentReminder', client, { invoiceNumber: inv.number ?? '', amount: moneyVar(owing), dueDate: formatDate(inv.dueDate) }),
                    ),
                  )
                }
              >
                🔔 Send payment reminder ({daysOverdue(inv) > 0 ? `${daysOverdue(inv)} days overdue` : 'due soon'})
              </Button>
            ) : null}
            <Button
              variant="ghost"
              onClick={async () => {
                const reason = prompt('Why are you voiding this invoice?');
                if (reason === null) return;
                await voidInvoice(inv.id, reason);
                toast('Invoice voided');
              }}
            >
              Void invoice
            </Button>
          </div>
        ) : null}

        {invPayments.length ? (
          <Section title="Payments">
            <div className="list">
              {invPayments.map((p) => (
                <div key={p.id} className="item">
                  <span>💵</span>
                  <div className="grow">
                    <div className="title">{money(p.amount)}</div>
                    <div className="sub">
                      {formatDate(p.date)} · {p.method.toUpperCase()}
                      {p.reference ? ` · ${p.reference}` : ''}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </Section>
        ) : null}
      </div>
      {client ? <PaymentSheet open={paying} onClose={() => setPaying(false)} clientId={client.id} invoices={invoices} payments={payments} invoiceId={inv.id} /> : null}
    </Page>
  );
}

/** On-screen (and printable) invoice. */
function InvoiceDoc({ inv, paid }: { inv: Invoice; paid: number }) {
  const s = useSettings();
  const b = s.business;
  return (
    <div className="card stack">
      <div className="row between top">
        <div className="row top">
          {b.logoDataUrl ? <img src={b.logoDataUrl} alt="" style={{ width: 52, height: 52, objectFit: 'contain' }} /> : null}
          <div>
            <div className="bold">{b.name || 'Your business name (Settings)'}</div>
            <div className="tiny muted pre">{[b.address, b.phone, b.email, b.vatNumber ? `VAT ${b.vatNumber}` : ''].filter(Boolean).join('\n')}</div>
          </div>
        </div>
        <div className="right">
          <div className="bold">{inv.status === 'draft' ? 'DRAFT' : s.rateCard.vat.registered ? 'TAX INVOICE' : 'INVOICE'}</div>
          <div className="small">{inv.number}</div>
          <div className="tiny muted">
            {formatDate(inv.issueDate)}
            <br />
            Due {formatDate(inv.dueDate)}
          </div>
        </div>
      </div>
      <div className="grid2 small">
        <div>
          <div className="tiny muted">BILL TO</div>
          <div className="bold">{inv.billTo.name}</div>
          <div className="pre tiny">{[inv.billTo.attention ? `Attn: ${inv.billTo.attention}` : '', inv.billTo.address, inv.billTo.email, inv.billTo.phone].filter(Boolean).join('\n')}</div>
        </div>
        {inv.serviceAddress ? (
          <div>
            <div className="tiny muted">SERVICE ADDRESS</div>
            <div className="pre tiny">{inv.serviceAddress}</div>
          </div>
        ) : null}
      </div>
      <table className="table">
        <thead>
          <tr>
            <th>Description</th>
            <th className="num">Qty</th>
            <th className="num">Amount</th>
          </tr>
        </thead>
        <tbody>
          {inv.lines.map((l) => (
            <tr key={l.id}>
              <td>
                {l.description}
                {l.detail && s.invoice.showSessionTimes ? <div className="tiny muted">{l.detail}</div> : null}
              </td>
              <td className="num">
                {l.quantity} {l.unit}
                <div className="tiny muted">@ {money(l.unitPrice)}</div>
              </td>
              <td className="num">{money(l.amount)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="totals">
        {inv.vat ? (
          <>
            <div className="row">
              <span>Subtotal</span>
              <span>{money(inv.subtotal)}</span>
            </div>
            <div className="row">
              <span>VAT {Math.round(inv.vatRate * 100)}%</span>
              <span>{money(inv.vat)}</span>
            </div>
          </>
        ) : null}
        <div className="row grand">
          <span>Total</span>
          <span>{money(inv.total)}</span>
        </div>
        {paid ? (
          <>
            <div className="row">
              <span>Paid</span>
              <span>-{money(paid)}</span>
            </div>
            <div className="row bold">
              <span>Balance</span>
              <span>{money(inv.total - paid)}</span>
            </div>
          </>
        ) : null}
      </div>
      {inv.workSummary.length ? (
        <div>
          <div className="tiny muted">WORK DONE</div>
          <ul className="small" style={{ margin: '4px 0 0', paddingLeft: 18 }}>
            {inv.workSummary.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {inv.notes ? <div className="tiny muted pre">{inv.notes}</div> : null}
      {b.bank.accountNumber ? (
        <div className="tiny">
          <b>Banking:</b> {b.bank.bankName} · {b.bank.accountName || b.name} · {b.bank.accountNumber} ({b.bank.accountType}) · branch {b.bank.branchCode} · ref {inv.number ?? '—'}
        </div>
      ) : null}
    </div>
  );
}

const ADD_KINDS: { kind: InvoiceLineKind; label: string }[] = [
  { kind: 'other', label: 'Item' },
  { kind: 'travel', label: 'Travel' },
  { kind: 'fee', label: 'Fee' },
  { kind: 'discount', label: 'Discount' },
];

function LinesEditor({ inv, onDone }: { inv: Invoice; onDone: () => void }) {
  const [lines, setLines] = useState<InvoiceLine[]>(inv.lines);
  const [summary, setSummary] = useState(inv.workSummary.join('\n'));
  const [notes, setNotes] = useState(inv.notes ?? '');
  const [busy, setBusy] = useState(false);
  const set = (i: number, p: Partial<InvoiceLine>) => setLines(lines.map((l, j) => (j === i ? { ...l, ...p } : l)));
  const total = lines.reduce((s, l) => s + lineAmount(l), 0);
  return (
    <div className="stack">
      {lines.map((l, i) => (
        <div key={l.id} className="card stack-sm">
          <div className="row">
            <Input className="grow" aria-label="Line description" value={l.description} onChange={(e) => set(i, { description: e.target.value })} />
            <Button size="sm" variant="ghost" onClick={() => setLines(lines.filter((_, j) => j !== i))} aria-label="Remove line">
              ✕
            </Button>
          </div>
          <Input aria-label="Line detail" value={l.detail ?? ''} placeholder="Detail (optional)" onChange={(e) => set(i, { detail: e.target.value })} className="small" />
          <div className="row tight">
            <Input style={{ width: 60, flex: 'none' }} className="num" aria-label="Quantity" inputMode="decimal" value={l.quantity} onChange={(e) => set(i, { quantity: Number(e.target.value.replace(',', '.')) || 0 })} />
            <Select className="compact" style={{ width: 64 }} aria-label="Unit" value={l.unit} onChange={(e) => set(i, { unit: e.target.value })}>
              <option value="">—</option>
              <option value="hr">hr</option>
              <option value="ea">ea</option>
              <option value="km">km</option>
            </Select>
            <span className="muted">×</span>
            <MoneyInput aria-label="Unit price" value={l.unitPrice} onChange={(v) => set(i, { unitPrice: v ?? 0 })} />
          </div>
          <div className="row between small">
            <span className="muted">Line total</span>
            <span className="bold num">{money(lineAmount(l))}</span>
          </div>
        </div>
      ))}
      <div className="row wrap">
        {ADD_KINDS.map((k) => (
          <Button
            key={k.kind}
            size="sm"
            onClick={() => setLines([...lines, { id: newId(), kind: k.kind, description: k.label, quantity: 1, unit: k.kind === 'travel' ? 'km' : 'ea', unitPrice: 0, amount: 0 }])}
          >
            + {k.label}
          </Button>
        ))}
      </div>
      <div className="row between bold">
        <span>Total (before VAT)</span>
        <span>{money(total)}</span>
      </div>
      <div className="label">Work done (one line each — from your visit notes)</div>
      <TextArea rows={5} value={summary} onChange={(e) => setSummary(e.target.value)} />
      <div className="label">Notes on invoice</div>
      <TextArea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
      <div className="row">
        <Button className="grow" onClick={onDone}>
          Cancel
        </Button>
        <Button
          className="grow"
          variant="primary"
          busy={busy}
          onClick={async () => {
            setBusy(true);
            await saveInvoiceLines(inv.id, lines, { workSummary: summary.split('\n').map((x) => x.trim()).filter(Boolean), notes });
            setBusy(false);
            onDone();
          }}
        >
          Save changes
        </Button>
      </div>
    </div>
  );
}
