/** Invoice → A4 PDF (generated on the phone, works offline). jsPDF is loaded only when needed. */
import { formatDate, formatMoney, type AppSettings, type Invoice } from '@stt/core';

/** Standard PDF fonts only cover Latin-1: strip emoji and other symbols they can't draw. */
const clean = (s: string | undefined | null) =>
  (s ?? '')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, '-')
    .replace(/…/g, '...')
    .replace(/[→]/g, '->')
    .replace(/[^\x09\x0a\x0d\x20-\x7e\xa0-\xff]/g, '');

export async function invoicePdf(inv: Invoice, s: AppSettings, opts: { paid?: number } = {}): Promise<Blob> {
  const [{ jsPDF }, autoTableMod] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const autoTable = autoTableMod.default;
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const sym = s.rateCard.currencySymbol;
  const m = (c: number) => formatMoney(c, sym);
  const W = 210;
  const L = 16;
  const R = W - 16;
  const b = s.business;
  let y = 16;

  // header: logo + business details (left), INVOICE title (right)
  if (b.logoDataUrl) {
    try {
      const fmt = b.logoDataUrl.startsWith('data:image/png') ? 'PNG' : 'JPEG';
      doc.addImage(b.logoDataUrl, fmt, L, y, 22, 22);
    } catch {
      /* unsupported logo format */
    }
  }
  const bx = b.logoDataUrl ? L + 26 : L;
  doc.setFont('helvetica', 'bold').setFontSize(14).text(clean(b.name || 'Your business'), bx, y + 5);
  doc.setFont('helvetica', 'normal').setFontSize(9);
  const bizLines = [b.tagline, b.address, [b.phone, b.email].filter(Boolean).join('  |  '), b.website, b.vatNumber ? `VAT no. ${b.vatNumber}` : '', b.regNumber ? `Reg. no. ${b.regNumber}` : '']
    .filter(Boolean)
    .flatMap((t) => clean(t).split('\n'));
  doc.text(bizLines, bx, y + 10);

  const title = inv.status === 'draft' ? 'DRAFT INVOICE' : inv.status === 'void' ? 'VOID' : s.rateCard.vat.registered ? 'TAX INVOICE' : 'INVOICE';
  doc.setFont('helvetica', 'bold').setFontSize(18).text(title, R, y + 5, { align: 'right' });
  doc.setFont('helvetica', 'normal').setFontSize(10);
  const meta = [
    ['Invoice no.', inv.number ?? '-'],
    ['Date', formatDate(inv.issueDate)],
    ['Due', formatDate(inv.dueDate)],
  ];
  meta.forEach(([k, v], i) => {
    doc.setTextColor(110).text(k!, R - 45, y + 13 + i * 5);
    doc.setTextColor(20).text(clean(v), R, y + 13 + i * 5, { align: 'right' });
  });
  y = Math.max(y + 10 + bizLines.length * 4, y + 30) + 6;

  // bill to / service address
  doc.setDrawColor(220).line(L, y, R, y);
  y += 6;
  doc.setFontSize(8).setTextColor(110).text('BILL TO', L, y);
  if (inv.serviceAddress) doc.text('SERVICE ADDRESS', W / 2 + 4, y);
  doc.setFontSize(10).setTextColor(20);
  const billLines = [inv.billTo.name, inv.billTo.attention ? `Attn: ${inv.billTo.attention}` : '', inv.billTo.address ?? '', inv.billTo.email ?? '', inv.billTo.phone ?? '', inv.billTo.vatNumber ? `VAT no. ${inv.billTo.vatNumber}` : '']
    .filter(Boolean)
    .flatMap((t) => clean(t).split('\n'));
  doc.text(billLines, L, y + 5);
  if (inv.serviceAddress) doc.text(doc.splitTextToSize(clean(inv.serviceAddress), W / 2 - 20), W / 2 + 4, y + 5);
  y += 6 + billLines.length * 4.5 + 4;

  // lines
  autoTable(doc, {
    startY: y,
    margin: { left: L, right: W - R },
    head: [['Description', 'Qty', 'Rate', 'Amount']],
    body: inv.lines.map((l) => [
      clean(l.detail ? `${l.description}\n${l.detail}` : l.description),
      l.unit ? `${l.quantity} ${l.unit}` : String(l.quantity),
      m(l.unitPrice),
      m(l.amount),
    ]),
    styles: { fontSize: 9, cellPadding: 2.2, textColor: 20 },
    headStyles: { fillColor: [20, 32, 42], textColor: 255, fontStyle: 'bold' },
    columnStyles: { 1: { halign: 'right', cellWidth: 22 }, 2: { halign: 'right', cellWidth: 28 }, 3: { halign: 'right', cellWidth: 30 } },
    alternateRowStyles: { fillColor: [246, 244, 240] },
  });
  y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 6;

  // totals
  const tot: [string, string][] = [];
  if (inv.vat) {
    tot.push(['Subtotal', m(inv.subtotal)]);
    tot.push([`VAT ${Math.round(inv.vatRate * 100)}%`, m(inv.vat)]);
  }
  tot.push(['Total', m(inv.total)]);
  if (opts.paid) {
    tot.push(['Paid', `-${m(opts.paid)}`]);
    tot.push(['Balance due', m(inv.total - opts.paid)]);
  }
  tot.forEach(([k, v], i) => {
    const last = i === tot.length - 1;
    doc.setFont('helvetica', last ? 'bold' : 'normal').setFontSize(last ? 12 : 10);
    doc.text(k, R - 50, y + i * 6);
    doc.text(v, R, y + i * 6, { align: 'right' });
  });
  y += tot.length * 6 + 6;

  const ensure = (h: number) => {
    if (y + h > 280) {
      doc.addPage();
      y = 18;
    }
  };

  // work done
  if (inv.workSummary.length) {
    ensure(14);
    doc.setFont('helvetica', 'bold').setFontSize(10).text('Work done', L, y);
    y += 5;
    doc.setFont('helvetica', 'normal').setFontSize(9);
    for (const line of inv.workSummary) {
      const wrapped = doc.splitTextToSize(clean(line), R - L - 4);
      ensure(wrapped.length * 4 + 1);
      doc.text(wrapped, L + 2, y);
      y += wrapped.length * 4 + 1;
    }
    y += 4;
  }
  if (inv.notes) {
    const wrapped = doc.splitTextToSize(clean(inv.notes), R - L);
    ensure(wrapped.length * 4 + 6);
    doc.setFont('helvetica', 'italic').setFontSize(9).text(wrapped, L, y);
    y += wrapped.length * 4 + 4;
  }

  // banking details
  const bank = b.bank;
  if (bank.accountNumber) {
    ensure(30);
    doc.setDrawColor(220).line(L, y, R, y);
    y += 6;
    doc.setFont('helvetica', 'bold').setFontSize(10).text('Banking details', L, y);
    doc.setFont('helvetica', 'normal').setFontSize(9);
    doc.text(
      [
        `Bank: ${clean(bank.bankName)}`,
        `Account name: ${clean(bank.accountName || b.name)}`,
        `Account no.: ${clean(bank.accountNumber)} (${clean(bank.accountType)})`,
        `Branch code: ${clean(bank.branchCode)}`,
        `Reference: ${inv.number ?? ''}`,
      ],
      L,
      y + 5,
    );
    y += 28;
  }
  if (s.invoice.footer) {
    ensure(10);
    doc.setFontSize(8).setTextColor(110).text(doc.splitTextToSize(clean(s.invoice.footer), R - L), W / 2, Math.max(y, 285), { align: 'center' });
  }

  return doc.output('blob');
}

export function pdfFileName(inv: Invoice): string {
  return `${inv.number ?? 'draft-invoice'}.pdf`.replace(/[^\w.-]+/g, '_');
}
