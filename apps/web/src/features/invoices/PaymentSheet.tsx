import { useEffect, useState } from 'react';
import { paidFor, toISODate, type Invoice, type Payment, type PaymentMethod } from '@stt/core';
import { recordPayment } from '../../services/invoicing';
import { Button, Field, Input, MoneyInput, Select, Sheet } from '../../components/ui';
import { money } from '../../components/ui';
import { toast } from '../../lib/events';

export function PaymentSheet({
  open,
  onClose,
  clientId,
  invoices,
  payments,
  invoiceId,
}: {
  open: boolean;
  onClose: () => void;
  clientId: string;
  /** Issued invoices of this client, for allocation. */
  invoices: Invoice[];
  payments: Payment[];
  invoiceId?: string | null;
}) {
  const outstanding = (inv: Invoice) => inv.total - paidFor(inv.id, payments);
  const unpaid = invoices.filter((i) => i.status === 'issued' && outstanding(i) > 0);
  const [inv, setInv] = useState<string>(invoiceId ?? unpaid[0]?.id ?? '');
  const [amount, setAmount] = useState<number | null>(null);
  const [date, setDate] = useState(toISODate(new Date()));
  const [method, setMethod] = useState<PaymentMethod>('eft');
  const [reference, setReference] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    const target = invoiceId ?? unpaid[0]?.id ?? '';
    setInv(target);
    const i = invoices.find((x) => x.id === target);
    setAmount(i ? outstanding(i) : null);
    setDate(toISODate(new Date()));
    setReference('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, invoiceId]);

  return (
    <Sheet open={open} onClose={onClose} title="Record a payment">
      <div className="stack">
        <Field label="For invoice">
          <Select
            value={inv}
            onChange={(e) => {
              setInv(e.target.value);
              const i = invoices.find((x) => x.id === e.target.value);
              if (i) setAmount(outstanding(i));
            }}
          >
            <option value="">Not linked (account credit)</option>
            {invoices
              .filter((i) => i.status === 'issued')
              .map((i) => (
                <option key={i.id} value={i.id}>
                  {i.number} · {money(i.total)} · owing {money(outstanding(i))}
                </option>
              ))}
          </Select>
        </Field>
        <div className="grid2">
          <Field label="Amount">
            <MoneyInput value={amount} onChange={setAmount} />
          </Field>
          <Field label="Date received">
            <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
        </div>
        <div className="grid2">
          <Field label="Method">
            <Select value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
              <option value="eft">EFT</option>
              <option value="cash">Cash</option>
              <option value="card">Card</option>
              <option value="snapscan">SnapScan / Zapper</option>
              <option value="other">Other</option>
            </Select>
          </Field>
          <Field label="Reference">
            <Input value={reference} onChange={(e) => setReference(e.target.value)} />
          </Field>
        </div>
        <Button
          variant="primary"
          block
          busy={busy}
          disabled={!amount || amount <= 0}
          onClick={async () => {
            setBusy(true);
            try {
              await recordPayment({ clientId, invoiceId: inv || null, amount: amount!, date, method, reference });
              toast(`Payment of ${money(amount)} recorded`, 'success');
              onClose();
            } finally {
              setBusy(false);
            }
          }}
        >
          Save payment
        </Button>
      </div>
    </Sheet>
  );
}
