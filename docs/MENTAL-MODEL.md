# Mental model — read this first

For the next person or AI agent who works on Hostel Loop. It explains how to *think* about the app. Exact details live in the code and in the documents linked at the end. Written 30 Dec 2026.

## 1. What it is

A web app for hostel staff at Gurukul Bangalore. It makes sure two things are never lost:

1. **Clothes.** Staff count a student's clothes when they come in and again when they go back. The two counts must match.
2. **Parcels.** Every parcel has a photo and one known holder at all times: gate → on the way → parcel room → student (or a staff member).

Many users have little computer experience, work standing up, and share a tablet. So: few words, big targets, one main action per screen, English/Kannada/Hindi.

## 2. The five ideas that explain the code

1. **Google Sheets is the database.** Drive holds photos. There is no other permanent store, by the owner's decision. Never add one.
2. **One door for changes.** Every change is `POST /api/ops` with a `type`, a `payload` and an `operation_id`. Nothing else writes records.
3. **One writer.** Sheets has no locking, so exactly one server may write, proved by a *lease* row in the central spreadsheet. Changes queue up, run one after another in memory, and are sent together about every 250 ms as one request.
4. **Reads come from memory.** The server keeps a copy of the spreadsheets and re-reads them every 5 minutes. Pages therefore use no Google quota. A hand edit in the sheet takes up to 5 minutes to appear.
5. **History is never rewritten.** Current state is one row that changes; what happened is added to history tabs (custody events, corrections, audit).

## 3. Follow one tap from screen to sheet

The warden records 12 clothes coming back:

```
components/features/laundry/RoomStep.tsx      warden types ID and count, confirms the room
lib/client/submit.ts  submitOperation()       online → send; offline → encrypted queue on the device
app/api/ops/route.ts                          who is signed in? is the screen locked?
lib/server/ops/dispatch.ts                    known type → permission → branch → payload shape → already done?
lib/server/ops/registry.ts                    "laundry.return.submitRoom" → its handler
lib/server/domain/laundry.ts                  the rule: count must equal what came in
lib/server/db/writer.ts                       holds the lease? → one batchUpdate for everything in this tick
Google Sheets                                 return rows + receipt + audit row, all or nothing
```

If the answer is lost on the way back, the device sends the same `operation_id` again. The receipt is already there, so the saved result is returned and nothing is recorded twice.

## 4. Where things are

| You want to change… | Go to |
| --- | --- |
| A rule (who may do what, when, how many) | `lib/server/domain/*.ts` |
| Which roles may do something | `lib/shared/permissions.ts` |
| The shape of a request | `lib/shared/validation.ts` |
| A tab or column | `lib/server/sheets/schema.ts` (section 6) |
| What a page is given to show | `lib/server/queries.ts`, served by `app/api/data/[view]/route.ts` |
| A tablet or desktop screen | `components/features/<area>/` |
| A phone screen | `mobile/`; laundry, register, collect and profile are shared screens that ask `usePhone()` |
| Any text staff see | `lib/shared/i18n.ts`, always in en, kn and hi |
| Colours and themes | `app/globals.css` (base), `lib/shared/look.ts` (themes) |
| Sidebar, header, lock screen | `components/shell/` |
| Sign-in and opening animation | `components/features/sign-in/`, `components/brand/BlobCurtain.tsx` (opening, phone wave), `BlobOcean.tsx` with `lib/client/water.ts` (simulated ocean on tablet and desktop) |
| Setup wizard | `components/features/setup/Setup.tsx` (one `case` per card), `lib/server/setup.ts`, `lib/server/install.ts` |
| Clean-up (old photos, expired reports), hourly and also when the app is used | `lib/server/scheduler.ts` |

## 5. Adding a new action

1. Name it in `lib/shared/validation.ts` with its payload schema.
2. Write the handler in `lib/server/domain/`: `scope`, `permission`, `run`. `run` is **synchronous**; slow work such as hashing goes in `prepare`.
3. Register it in `lib/server/ops/registry.ts`.
4. Use `fx.audit(...)` for anything another person might later ask about.
5. Refuse with `new AppError(status, "CODE", "Plain sentence the worker can act on.")`.
6. Call it with `runOp(type, payload)`. Use `submitOperation` only for the few actions allowed offline.
7. Test it in `tests/integration/` with `createHarness()`: it runs the real server code on an in-memory spreadsheet. `tests/integration/profile.test.ts` is a short example.

## 6. Changing the spreadsheet

Older spreadsheets already hold real records, so only **add**: new tabs, or new columns **at the end**.

1. Edit `schema.ts`. 2. Raise `SCHEMA_VERSION`. 3. Add a `MIGRATIONS` entry for all three kinds (central, branch, credentials). The server upgrades sheets when it starts, and refuses to write if headers do not match. Restart the dev server afterwards.

## 7. Rules of the hostel, as coded

- **The warden records laundry, the worker counts aloud.** Workers (`laundry_operator`) can only look.
- **Laundry return is blind.** A wrong count opens a popup that never shows the right number. From the second mismatch it can also be saved as missing, which opens a lost-clothes report kept 30 days.
- **A laundry round closes only when every student matches** or has a report.
- **Own mistakes** can be fixed for 15 minutes; supervisors can fix ordinary entries later, with a reason.
- **Gate → warden → parcel room, counted three times.** `parcel.batch.create` (guard, names the warden), `parcel.batch.carry` (warden at the gate), `parcel.batch.accept` (parcel room). A wrong number moves nothing.
- **A batch is sealed when it is made** and numbered from 1 each day (`nextBatchNo`). Later parcels always wait for the next batch.
- **Managers only watch.** The jobs in `HANDS_ON` (`lib/shared/permissions.ts`) are in no manager role, not even the top admin.
- **Laundry and parcels are separate dashboards.** Someone who works in both (a warden) switches; only managers see both at once (`useHome.ts`).
- **Record checks** (`recordChecks` in `queries.ts`) compare saved rows with each other for managers. They only read.
- **Collection:** parcels accepted by 5:30 PM can be collected 6–8 PM the same day; later ones wait for the next window. Each branch can change these times.
- **No photo, no handover** to the student. An unknown Member ID is registered as *unidentified* and cannot be collected until a supervisor assigns it.
- **Photos are deleted 90 days after collection** unless a supervisor puts a hold on them.
- **Five wrong PINs** lock the account until an admin unlocks it.
- **Shared devices** lock after 2 minutes and sign out after 20. A *trusted* device stays signed in until sign-out.

Do not invent policy. Open questions and their safe defaults are in [DECISIONS.md](DECISIONS.md).

## 8. Security facts

- The branch comes from the session, never from the browser. Only `branch.all` holders may choose one.
- Check permissions, never role names. One exception: the top admin always has every permission, so nobody can be locked out.
- PIN hashes live in a separate spreadsheet that staff never see.
- Text is written to Sheets as plain strings, so `=FORMULA` typed by someone does nothing.
- Setup can only be started on the computer that runs the server. The Start button opens a listener on `127.0.0.1` (`openLocalDoor`), which other devices cannot reach. Online, use the link in the server log.
- Without `SESSION_SECRET`, each computer makes its own random `secret.key`. Losing it means doing setup again.
- Offline data is encrypted per person and wiped at sign-out; unsent work is kept, still encrypted.
- **Never commit** `.data/`, `.hostel-loop/`, `.env*`: they hold records, photos, sign-in details and Google keys.

## 9. How it should look

The owner cares a great deal about this. Agreed so far:

- Warm grey background, near-black ink, white cards, **one** accent (blue `#0400ff`, unless the person picks another theme). No gradients, glow, ghost buttons, taglines or developer notices.
- Oswald capitals for titles, Geist for everything else. Phone text stays small.
- **A phone page fits the screen without scrolling.** Longer content opens as a card that grows out of the button (`components/ui/LayerSheet.tsx`) with a back arrow.
- Only the main *Continue* button is oversized. Cards are not.
- Desktop fills the window and has a floating sidebar card; tablets have a rail; phones a bottom bar.
- The logo is a line drawing of a shirt and a box, drawn once. It never loops.
- Animate only `transform` and `opacity`, easing `cubic-bezier(0.32, 0.72, 0, 1)`; anything else stutters on cheap tablets.
- Settings pages show what is set now, one line each; a tap asks one question with big answers (`components/features/admin/SimpleSettings.tsx`). Never a form full of boxes.
- Plain words (no "custody", "sync conflict" on worker screens) and 12-hour times.

Check at 390, 820, 1180, 1280, 1920 and 2560 px, in light and dark, before calling a screen finished.

## 10. Traps that have already cost time

- **This Next.js is newer than most training data.** Read `node_modules/next/dist/docs/` before using a Next feature.
- **Never delete `.next` while the dev server runs.** Every page then fails with error 500. Stop, delete, start.
- **After a hard stop, saving is refused for up to a minute** ("just starting up"). The old lease has to run out. This is correct behaviour.
- **CSS outside a layer beats every Tailwind class.** Put general rules in `@layer base`.
- **Test data copied from a running server also copies its lease**, so the copy refuses to save for up to a minute. That is correct; wait for `/api/health` to say `"writer":true`.
- **A dev server upgrades its data as soon as `schema.ts` changes.** Add all new columns in one edit, or its local file is marked as upgraded with some missing.
- **Open the dev server as `localhost`, not `127.0.0.1`.** Next.js blocks the second in development and the page never starts.
- `col-span-*` resets `col-start-*`; use `[grid-column:10/span_3]`.
- Letter-by-letter animation breaks Kannada and Hindi letters. Animate whole words for them.
- `components/reactbits`, `components/swishy`, `lib/swishy-motion` and some of `components/ui` are third-party source. Theme them with props; do not rewrite them.
- Some buttons roll their text on hover, so their text appears twice in the page. Tests must allow for that.

## 11. Running it

```bash
npm ci
npm run dev          # starts empty, at the setup wizard (port 3000)
npm run app          # the finished app, for everyday use on this computer (port 3300)
npm run dev:real     # the same install with developer tools
npm run dev:fresh    # an empty install in a throwaway folder (port 3200)
npm run typecheck && npm run lint && npm test && npm run build
```

Phone app: `/m`. Node 22 or newer.

**There is no demo mode.** The app contains nothing that makes up people or records; keep it that way. Made-up data is for tests only and goes into a throwaway folder:

```bash
HL_TEST_DATA_DIR=.data-test npm run test:data        # refuses a folder that already holds records
HL_STORAGE=local HL_LOCAL_DATA_DIR=.data-test HL_ALLOW_LOCAL_IN_PRODUCTION=1 npx next start -p 3100
E2E_BASE_URL=http://127.0.0.1:3100 npx playwright test day smoke --project=desktop
```

`tests/e2e/first-day.spec.ts` needs the opposite: a server on an **empty** folder, and `E2E_EMPTY=1`.

## 12. Old code

`_legacy/hostel-loop-original-2026-12-26.tar.gz` is the complete project as it was before the rewrite: a different process with QR labels, a separate API, a job queue, and n8n examples in `automation-package/n8n-reference/`. Nothing uses it. Open it only for ideas:

```bash
mkdir -p /tmp/old && tar -xzf _legacy/hostel-loop-original-2026-12-26.tar.gz -C /tmp/old
```

Why it was replaced: [AUDIT.md](AUDIT.md).

## 13. State and next tasks

In [HANDOVER.md](HANDOVER.md): what is proven, what is not, how to start with real records, and the to-do list in order.

## 14. More detail

[ARCHITECTURE](ARCHITECTURE.md) · [DECISIONS](DECISIONS.md) · [DEPLOYMENT](DEPLOYMENT.md) · [STAFF-GUIDE](STAFF-GUIDE.md) · [THIRD_PARTY_COMPONENTS](THIRD_PARTY_COMPONENTS.md) · [phone app](../mobile/README.md) · rules for AI agents: [AGENTS.md](../AGENTS.md)
