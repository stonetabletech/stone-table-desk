/** Message templates for WhatsApp / SMS / email. Placeholders look like {referAs}. */

export type TemplateKey =
  | 'confirmAppointment'
  | 'onMyWay'
  | 'invoice'
  | 'paymentReminder'
  | 'statement'
  | 'thankYou'
  | 'birthday'
  | 'anniversary';

export const TEMPLATE_LABELS: Record<TemplateKey, string> = {
  confirmAppointment: 'Appointment confirmation',
  onMyWay: 'On my way',
  invoice: 'Invoice',
  paymentReminder: 'Payment reminder',
  statement: 'Statement',
  thankYou: 'Payment received',
  birthday: 'Birthday wishes',
  anniversary: 'Anniversary wishes',
};

export const DEFAULT_TEMPLATES: Record<TemplateKey, string> = {
  confirmAppointment:
    'Good day {referAs}, this is {myName} from {business}. Just confirming your appointment on {date} at {time}. Please let me know if anything changes. Thank you!',
  onMyWay: 'Hi {referAs}, {myName} here from {business} — I am on my way and should be with you in about {eta} minutes.',
  invoice:
    'Good day {referAs}, thank you for having me. Please find invoice {invoiceNumber} for {amount}, due {dueDate}. Banking details are on the invoice; please use {invoiceNumber} as the reference. Kind regards, {myName}',
  paymentReminder:
    'Good day {referAs}, a friendly reminder that invoice {invoiceNumber} for {amount} was due on {dueDate}. If you have already paid, please ignore this message and thank you! Kind regards, {myName}',
  statement: 'Good day {referAs}, here is a summary of your account with {business}:\n{lines}\nTotal outstanding: {balance}. Kind regards, {myName}',
  thankYou: 'Thank you {referAs}, I have received your payment of {amount}. Much appreciated! — {myName}',
  birthday: 'Happy birthday {referAs}! Wishing you a wonderful day. Best wishes, {myName} ({business})',
  anniversary: 'Happy anniversary {referAs}! Wishing you both a very special day. Best wishes, {myName}',
};

export function renderTemplate(tpl: string, vars: Record<string, string | number | undefined | null>): string {
  return tpl.replace(/\{(\w+)\}/g, (m, key: string) => {
    const v = vars[key];
    return v === undefined || v === null || v === '' ? m : String(v);
  }).replace(/\{\w+\}/g, '').replace(/ {2,}/g, ' ');
}
