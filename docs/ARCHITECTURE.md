# Architecture

Built to grow from one person and one phone to a team without a rewrite.

## Layers

```
┌─────────────────────────── apps/web (React 19 + Vite, installable PWA) ───────────────────────────┐
│ features/*        screens: home, calendar, clients, work (field mode, jobs), invoices, vault, …     │
│ services/*        app actions: saveClient, startSession, createDraftInvoice, smartSearch, …         │
│ integrations/*    Google Calendar + Contacts (OAuth token client), Claude AI (optional)              │
│ data/*            Dexie (IndexedDB) tables, repositories, live React hooks, settings, backup         │
│ sync/*            outbox → Supabase push/pull, durable background task queue                         │
└──────────────────────────────────────────────┬──────────────────────────────────────────────────────┘
                                               │ imports
┌──────────────────────────── packages/core (pure TypeScript, no browser APIs) ─────────────────────┐
│ types · billing · invoicing · numbering · accounts · scheduling · search · people · vault crypto · │
│ holidays · templates · settings                                                                     │
└─────────────────────────────────────────────────────────────────────────────────────────────────────┘
```

`packages/core` holds the rules: how a session is billed, how numbers are formatted, how a question is parsed. It has no UI or browser code, so the same logic can later run in a server function, a worker, a native app or a staff web portal. Every rule has unit tests.

## Local-first data

- **Every write goes to IndexedDB first** (`data/repo.ts`). The UI reads through live queries, so it is instant and works with no signal.
- Each write also adds the record to an **outbox**. When online, `sync/cloud.ts` pushes the outbox to Supabase. It then pulls anything newer using a server-side sequence cursor.
- Conflicts are resolved **last-writer-wins** on `updatedAt` (in the `push_records` SQL function). This is fine for one user with a few devices. Per-field merging can be added later without changing the schema.
- **Soft deletes** (`deletedAt`) let other devices learn about deletions.
- **Money is integer cents.** Timestamps are ISO-8601 UTC. Business-hours rules are evaluated in local time.
- New fields are always optional, so old records stay valid. Settings are deep-merged with defaults, so new settings get sensible values automatically.

## Cloud schema (Supabase)

One generic table, `records(org_id, id, kind, data jsonb, client_updated_at, deleted, server_seq)`, protected by row-level security, plus `orgs` and `org_members` with roles (owner / admin / technician / bookkeeper). Today you are the only member of your org. Adding staff later is a membership row, not a migration. Read-only SQL views (`v_clients`, `v_invoices`, `v_payments`) make reporting from Supabase easy.

Photos go to a private storage bucket under your user ID. Vault entries are encrypted on the phone, so **the server only ever stores ciphertext**.

## Background tasks

Calls to Google (create or update calendar events, save contacts) and photo uploads go into a **durable task queue** in IndexedDB (`sync/tasks.ts`). It retries with exponential backoff. A booking made with no signal reaches Google Calendar when you're back online.

## Integrations

- **Google Calendar**: reads chosen calendars as busy time. Each booking becomes an event tagged with the appointment ID, so updates and cancellations follow. The event includes the client's number and a Waze link.
- **Google Contacts**: import and update clients, push edits back (with etag checks). "Refer to as" is saved as a custom field; the spouse is saved as a relation.
- **WhatsApp**: `wa.me` deep links with pre-filled, editable templates. PDFs go through the Android share sheet. (WhatsApp Business Cloud API automation is on the roadmap. It needs a small server.)
- **Waze / Google Maps**: deep links that prefer the hand-placed pin over the street address.
- **Claude AI (optional)**: only the question text is sent, and results are always matched locally. The app uses Anthropic's server-side fallbacks; if the AI is unavailable it falls back to the built-in parser.

## Security

- **Vault**: PBKDF2-SHA256 (310 000 iterations) derives an AES-256-GCM key from your passphrase. Each entry is encrypted separately. The key exists only in memory. The vault auto-locks after inactivity or when the app is in the background.
- Device-only secrets (Supabase key, Anthropic key) live in local storage and are never synced.
- Supabase row-level security limits every row to members of your org.

## Growing it

| Want | Where |
|---|---|
| New field on a client | `packages/core/src/types.ts` (optional), the form in `features/clients/ClientEditPage.tsx`. No migration needed. |
| New billing rule | `packages/core/src/billing.ts` plus a test in `billing.test.ts` |
| New screen | `features/<area>/…`, then add a route in `app/App.tsx` |
| New background integration | `registerTask('x.do', handler)` and `enqueue('x.do', payload)` |
| React to events (automations) | `on('invoice.issued', …)` in `lib/events.ts` |
| New local table | add a `this.version(2).stores({...})` block in `data/db.ts` and add it to `SYNC_TABLES` |
| Staff / technicians | add `org_members` rows, set `assignee` on appointments, filter by role in the UI |
