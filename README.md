# VineTrace

An offline-first app that follows export grapes from the vineyard to the shipping container. Field staff, the weighbridge, the packhouse and the cold store each record their own step on a phone, and any box can be traced back to the plot it came from.

I built it for a working grape export business. This is a cleaned copy: the company's name, logo, server details and records are not here, and every farmer, phone number and code in the repository is made up.

<p>
  <img src="docs/screenshots/home.jpg" width="19%" alt="Home page with today's totals and the list of work to do">
  <img src="docs/screenshots/survey.jpg" width="19%" alt="First step of a field survey">
  <img src="docs/screenshots/packhouse.jpg" width="19%" alt="What is on each packing belt">
  <img src="docs/screenshots/trace.jpg" width="19%" alt="Search by farmer, lot, pallet or container">
  <img src="docs/screenshots/pallet.jpg" width="19%" alt="A pallet and the lots on it">
</p>

## What it covers

Field survey, lab sample, plot approval and rate, harvest and gate pass, weighing and quality check, packing belts, pallets, pre-cooling and cold storage, container loading, and the documents that go with them (weight slips, packing lists, claim packs, Excel reports). The app is in English and Marathi.

## The parts worth reading

| Problem | How it is solved | Where |
| --- | --- | --- |
| Vineyards have poor signal | Every save goes to SQLite on the phone first. A queue sends it later, parents before children | [`sync.ts`](mobile/src/lib/sync.ts), [`db.ts`](mobile/src/lib/db.ts) |
| Phones must agree with little data | One change counter on the server. A phone asks "what changed after N?" in one small request | [`sync.sql`](supabase/sync.sql), [`syncPull.ts`](mobile/src/lib/syncPull.ts), [design note](docs/Sync-Design.md) |
| A fetch must not miss a save still in progress | New records go out at once, but each phone's place in the line stays 40 seconds behind | [`fast-sync.sql`](supabase/fast-sync.sql) |
| Each person does a different job | 13 duties decide what a person sees in the app and which tables the server lets them write | [`access.ts`](mobile/src/lib/access.ts), [`sync.sql`](supabase/sync.sql) |
| Nobody may pack more grapes than arrived | Weight packed is checked against weight received, across all of one farmer's lots | [`stock.ts`](mobile/src/lib/stock.ts) |
| Reports needed in Excel, offline | A small `.xlsx` writer with formulas and styles, with no spreadsheet library | [`xlsx.ts`](mobile/src/lib/xlsx.ts), [`zip.ts`](mobile/src/lib/zip.ts) |

## Security

- Row-level security is on for every table, and the public key alone can read nothing. Only active staff can read, and only people with the matching duty can write.
- Logins are created by one [server function](supabase/functions/staff-admin/index.ts) that checks the caller's rights. The service key never reaches the app.
- The change history can be added to, but not edited. Only the main Admin can delete a record.
- Photos and lab reports are in private storage.
- Known limit: any active staff member can read all records through the server. The app hides what is not their work, but the server only restricts writing by duty.

## Run it

You need Node 22.18 or newer. No account, key or server is needed: without a `.env` file the app keeps everything in the browser and opens with made-up farmers.

```bash
cd mobile
npm ci
npm run web
```

Tests and type check, from `mobile/`:

```bash
node --test src/lib/*.test.ts
npx tsc --noEmit
```

To use a server, create a Supabase project, run the files in `supabase/` (`schema.sql`, `security.sql` and `sync.sql` first), deploy `staff-admin`, and copy `mobile/.env.example` to `mobile/.env`.

## Built with

React Native and Expo, TypeScript, SQLite, Supabase (Postgres, Auth, Storage, Edge Functions).

## Use

Shared so it can be read and tried. All rights reserved: please ask before reusing the code.
