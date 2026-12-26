# Phone-to-phone sync: how it works

Decided: every phone shares one set of records, offline first, using little
data. This note is the design; the status doc says what is built.

## What people notice

- Nothing changes while they work: every save goes on the phone first, as now.
- When there is signal, the phone sends what is waiting and fetches what
  other phones saved. Others' records show up within a few minutes.
- No signal for days: work goes on; everything goes up when signal returns.
- A new or reset phone: log in with your own username and password (needs
  signal the first time) and the phone fetches all records.
- Adding a person, resetting someone's password, or changing your own
  password needs signal, so every phone agrees on who can log in.

## How it works

**Sending (push).** As today: each saved record waits in a queue on the
phone and is sent when online, parents before children. A record that the
server refuses (say, a slip number another phone already used) stays in the
queue and is shown to the Admin; nothing is lost.

**Fetching (pull).** Every change on the server gets the next number from
one counter. The phone remembers the last number it has and asks "what
changed after N?" in one small request. Nothing changed = a tiny reply.
Records changed less than 40 seconds ago are left for the next round (so a
save still in progress is never skipped). Photos and lab PDFs are never
fetched in the background; they load only when someone opens them.

**How often.** Sending: right after each save and every 30 seconds while
something waits. Fetching: when the app opens, when signal returns, and
every 2 minutes while open.

**Two phones changing the same record.** Rare (most records are added, not
changed). The later change wins; the change history keeps both values, so
an Admin can see and fix it. A record changed on this phone and not yet
sent is never overwritten by a fetch.

**Numbering across phones.** Internal IDs are random, so they never clash.
Lot codes may repeat (The owner's choice). Slip numbers must be unique: if two
gate phones use the same one, the second stays in the queue and the Admin
changes it in Correct. Pallet number suggestions count pallets from every
phone once fetched.

## Logins and access

- Each person has a server login (Supabase Auth). The username is turned
  into an internal address (`name@vinetrace.invalid`) that can never receive
  mail; people only ever type their username.
- The phone keeps its own password check too, so logging in works offline.
  The phone also keeps a server pass (refresh token, in the phone's secure
  store) so sending and fetching continue after the app restarts.
- People are added and passwords reset through one small server function
  (`staff-admin`) that checks the caller is an Admin, with the same rules
  as the phone: only the main Admin manages co-admins; nobody manages the
  main Admin but themselves. The first main Admin is set up by the same
  function, and only while the company has nobody yet.
- **Who sees what:** every active person can read every record (the chain
  needs it, and the buyer sees the rate, as The owner said). **Who changes what:**
  only people with the matching job (Admins: everything). The job list per
  table lives in a small server table, so it can be changed without an app
  update. A blocked person can do nothing, even with a valid login.
- Records are never deleted on the server; change history can only be added.

## Setting up a server (Supabase dashboard)

1. SQL Editor: run `schema.sql`, then `security.sql`, `sync.sql` and the smaller files beside them.
2. Authentication → Sign In / Providers: turn off "Allow new users to sign up".
3. Edge Functions: create `staff-admin`, paste `supabase/functions/staff-admin/index.ts`.
4. In `mobile/.env`: `EXPO_PUBLIC_SYNC_MODE=cloud`.

Local mode (`EXPO_PUBLIC_SYNC_MODE=local`) keeps working exactly as before.

**Switching a phone over:** start sync on fresh phones. A phone used in
phone-only mode has logins the server doesn't know; its records would go up,
but its people would have to be added again. The first phone sets up the
main Admin ("First phone of the company?" on the log-in page); every other
phone just logs in.


## Where it lives

- Phone: `lib/sync.ts` (send + fetch round), `lib/syncPull.ts` (what a
  reply becomes, tested), `lib/db.ts` `applyPulled`, `lib/cloudAuth.ts`
  (server login, secure store, staff-admin calls), `lib/auth.ts`,
  `lib/useSyncEngine.ts` (when it runs), People and Login screens.
- Server: `supabase/sync.sql`, `supabase/functions/staff-admin/index.ts`.

## Faster since 24 Dec 2026 (replaces the 2-minute fetch and the 40-second wait above)

The owner: changes took 2 to 3 minutes to show. Now (`lib/syncTiming.ts`, `lib/useSyncEngine.ts`, `supabase/fast-sync.sql`):
- While the app is on screen it asks for changes about every 10 seconds; every 2 minutes when it is open but not looked at; at once when it comes back on screen, after logging in and when the signal returns. After a failure: 30 seconds. An answer with nothing new is about 30 bytes.
- The server sends new records at once. Only the phone's place in the line stays 40 seconds behind, so nothing still being saved is jumped over; the newest records are sent again for up to 40 seconds and change nothing on the phone.
- A save during a round goes out straight after it.
- `dataVersion` goes up only when something really changed; open pages then read again (EditContext `version`). Forms being filled are not touched.
