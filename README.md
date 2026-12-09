# Stone Table Desk

The business app for **Stone Table Tech Solutions**: clients, call-outs, a visit timer, invoices, payments and clients' passwords, on your phone. It works with no signal and syncs when you're back online.

## What it does

| Area | Highlights |
|---|---|
| **Clients** | Several phones and emails, physical and postal address, a **hand-placed map pin** for estates Waze doesn't know, birthday, anniversary, SA ID (checked, and auto-fills birthday and gender), **"how they like to be addressed"** shown in big letters, and the spouse's details too. Syncs with Google Contacts. |
| **Password vault** | Per-client accounts (Gmail, banking app, Wi-Fi…). AES-256 encrypted on the phone before it is saved or synced. Searchable ("botha gmail"). Generates easy-to-read passwords. |
| **History** | A timeline for each client built automatically from visits, notes, photos, invoices and payments. |
| **Photos** | Wiring behind the TV, laptop stickers, router labels. Tagged, linked to devices, zoomable to read serial numbers. |
| **Devices** | Each client's TVs, laptops, routers, with specs, ports, serials and warranty. |
| **Calendar** | Day view with **free gaps**, Google Calendar personal events as busy time, "next free slot" finder, booking with inline client creation, WhatsApp confirmation, Waze/Maps navigation. |
| **Field mode** | Big timer: start at the door, **pause/resume**, finish in the car. Live "per hour or part thereof" preview (1h 20m → 2 h). Typed or **dictated** work log, quick tasks, and one-tap photo, password, part, device or reminder. |
| **Off-site timer** | Time work done from home; it is added to the same job. |
| **Jobs / projects** | Group any number of visits and off-site sessions, and **invoice once** when the job is done. |
| **Invoices** | Auto-filled client, address, dates, times, call-out, hourly rate, **after-hours, emergency and public-holiday rules**, parts, and a "work done" summary from your notes. Per-client numbering (`STT-BOTHM-003`). PDF, share to WhatsApp/email, print. |
| **Payments** | Record payments, see who owes what and for how long (aging), send WhatsApp statements and reminders. |
| **Ask / search** | "*When was that afternoon RAM upgrade in Amber Valley last year for a female client? Show me the invoice.*" Answered offline. You can type or speak it, and optionally use Claude AI. |
| **Reports** | Invoiced vs collected per month, hours, earnings per hour, top clients, CSV export. |
| **Offline and sync** | Everything is stored on the phone first (IndexedDB). It syncs to your own Supabase cloud and works offline as an installed app (PWA). |

## Getting started

Follow **[docs/SETUP.md](docs/SETUP.md)**. It walks through every step (Node.js, GitHub, Google, Supabase, installing on Android, and the Play Store).

```powershell
npm install
npm run dev        # http://localhost:5173
npm test           # billing, search, scheduling, vault… unit tests
npm run build      # production build in apps/web/dist
```

## Project layout

```
packages/core/     Pure TypeScript business logic (billing, invoicing, search, scheduling, vault crypto…)
apps/web/          The React app (PWA): screens, local database, sync, Google integration
supabase/          Cloud database schema (run once in Supabase)
docs/              Setup guide, architecture, roadmap
.github/workflows/ CI + automatic deploy to GitHub Pages
```

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for how it is built to grow, and [docs/ROADMAP.md](docs/ROADMAP.md) for what comes next.
