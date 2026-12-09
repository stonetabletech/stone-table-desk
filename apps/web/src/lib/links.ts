/** Deep links to Waze, Google Maps, WhatsApp, phone, SMS and email. */
import {
  clientName,
  formatDate,
  formatMoney,
  formatTime,
  referTo,
  renderTemplate,
  toInternational,
  type Client,
  type GeoPin,
  type TemplateKey,
} from '@stt/core';
import { settingsSnapshot } from '../data/settings';
import { addressForNavigation } from '../services/clients';

export interface NavTarget {
  pin?: GeoPin | null;
  address?: string;
}

export function navTargetFor(c: Pick<Client, 'pin' | 'physicalAddress'>): NavTarget {
  return { pin: c.pin, address: addressForNavigation(c) };
}

/** Prefers the hand-placed pin (exact house in the estate) over the street address. */
export function wazeUrl(t: NavTarget): string | null {
  if (t.pin) return `https://waze.com/ul?ll=${t.pin.lat},${t.pin.lng}&navigate=yes&zoom=17`;
  if (t.address) return `https://waze.com/ul?q=${encodeURIComponent(t.address)}&navigate=yes`;
  return null;
}

export function googleMapsUrl(t: NavTarget): string | null {
  if (t.pin) return `https://www.google.com/maps/dir/?api=1&destination=${t.pin.lat},${t.pin.lng}&travelmode=driving`;
  if (t.address) return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(t.address)}&travelmode=driving`;
  return null;
}

export function whatsappUrl(phone: string | undefined | null, text: string): string {
  const base = phone ? `https://wa.me/${toInternational(phone)}` : 'https://wa.me/';
  return `${base}?text=${encodeURIComponent(text)}`;
}

export const telUrl = (phone: string) => `tel:${phone.replace(/[^\d+]/g, '')}`;
export const smsUrl = (phone: string, text: string) => `sms:${phone.replace(/[^\d+]/g, '')}?body=${encodeURIComponent(text)}`;
export const mailtoUrl = (to: string, subject: string, body: string) =>
  `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;

export function openExternal(url: string | null): void {
  if (url) window.open(url, '_blank', 'noopener');
}

/** Fills a message template for a client (uses how they like to be addressed). */
export function composeMessage(key: TemplateKey, client: Client | null | undefined, extra: Record<string, string | number | undefined> = {}): string {
  const s = settingsSnapshot();
  const tpl = s.templates[key];
  return renderTemplate(tpl, {
    referAs: client ? referTo(client) : '',
    firstName: client?.firstName,
    clientName: client ? clientName(client) : '',
    myName: s.business.ownerName || s.business.name,
    business: s.business.name,
    ...extra,
  });
}

export function appointmentVars(start: string | Date) {
  return { date: formatDate(start, false), time: formatTime(start) };
}

export function moneyVar(cents: number): string {
  return formatMoney(cents, settingsSnapshot().rateCard.currencySymbol);
}
