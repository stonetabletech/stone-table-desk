# Roadmap

Ideas in rough priority order. Each one fits into the existing structure (see ARCHITECTURE.md → "Growing it").

## Next

- **Quotes / estimates**: same line editor as invoices. "Accept" turns the quote into a job.
- **Recurring maintenance plans**: e.g. a quarterly check-up for a client. It creates follow-up reminders and pre-fills bookings.
- **Travel charge by distance**: an optional km fee from your base to the client's pin. This needs an offline distance estimate, with Google Distance Matrix when online.
- **Client portal link**: a read-only page where a client (or their son or daughter) sees and pays invoices.
- **Payment links**: PayFast, Yoco or SnapScan links on the invoice, with automatic "paid" when the provider confirms. Needs a small server webhook (Supabase Edge Function).
- **Statements PDF**: a monthly statement per client.

## WhatsApp Business

Today the app opens WhatsApp with a ready-written message, and you tap send. Full automation (scheduled reminders, delivery ticks, incoming messages logged to the client's history) uses the **WhatsApp Business Cloud API**. That needs:

1. A Meta Business account, verified for Stone Table Tech Solutions.
2. A dedicated business phone number.
3. Message templates approved by Meta (for reminders and invoices).
4. A small server (a Supabase Edge Function) to hold the access token and receive webhooks.

The `on('invoice.issued' | 'appointment.saved' | …)` events in `lib/events.ts` are where these automations plug in.

## Field work

- **Geofence auto-timer**: "You've arrived at Mrs Botha's — start the timer?" (needs the native app, Option B).
- **Fingerprint / face unlock** for the vault (native app, or WebAuthn PRF in the browser).
- **Signature on completion**: the client signs on the phone and the signature goes on the invoice.
- **Barcode / serial scanning** into the device register using the camera.
- **Voice-only mode** in the car: "Start timer for Mrs Botha", "Add note: replaced HDMI cable".

## AI

- **Server-side AI proxy** (Supabase Edge Function), so the Anthropic key never sits on the phone and staff can use AI too.
- **Smart invoice wording**: turn rough dictated notes into a tidy "work done" summary.
- **Photo reading**: pull model and serial numbers from a sticker photo straight into the device register.

## Team

- Staff logins via `org_members` roles (technician, bookkeeper).
- Assign appointments, keep a per-technician calendar, run payroll hours from timer sessions.
- An audit log of who changed what (`records.updated_by` already exists).

## Native Android (Capacitor)

- Native Google sign-in plugin (Google blocks OAuth inside web views).
- Background sync and notifications for reminders.
- Share PDFs straight to a chosen WhatsApp contact.
