import type { ReactNode } from 'react';
import { primaryEmail, primaryPhone, referTo, whatsappPhone, type Client, type GeoPin } from '@stt/core';
import { googleMapsUrl, mailtoUrl, navTargetFor, openExternal, telUrl, wazeUrl, whatsappUrl } from '../lib/links';

export function Action({ icon, label, onClick, disabled }: { icon: ReactNode; label: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button className="action" onClick={onClick} disabled={disabled}>
      <span className="ic">{icon}</span>
      {label}
    </button>
  );
}

/** Call / WhatsApp / Waze / Maps / Email for a client. `pin` overrides the client's (appointment snapshot). */
export function ContactActions({ client, pin, waText, extra }: { client: Client; pin?: GeoPin | null; waText?: string; extra?: ReactNode }) {
  const phone = primaryPhone(client);
  const wa = whatsappPhone(client) ?? phone;
  const email = client.billingEmail || primaryEmail(client);
  const target = { ...navTargetFor(client), ...(pin ? { pin } : {}) };
  const waze = wazeUrl(target);
  const gmaps = googleMapsUrl(target);
  return (
    <div className="actions">
      <Action icon="📞" label="Call" disabled={!phone} onClick={() => phone && (window.location.href = telUrl(phone))} />
      <Action icon="💬" label="WhatsApp" disabled={!wa} onClick={() => openExternal(whatsappUrl(wa, waText ?? `Hi ${referTo(client)}, `))} />
      <Action icon="🚗" label="Waze" disabled={!waze} onClick={() => openExternal(waze)} />
      <Action icon="🗺️" label="Maps" disabled={!gmaps} onClick={() => openExternal(gmaps)} />
      <Action icon="✉️" label="Email" disabled={!email} onClick={() => email && (window.location.href = mailtoUrl(email, '', ''))} />
      {extra}
    </div>
  );
}
