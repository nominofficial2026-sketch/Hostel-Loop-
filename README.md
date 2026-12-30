# Hostel Loop

Multi-branch hostel operations for staff: **laundry intake and exact-match returns**, and **parcel custody from the security gate to the student**, with audit history, offline support and role-based access. It is built for the Gurukul Bangalore hostel first and designed for 50+ branches.

**Google Sheets is the permanent database. Google Drive stores photos and archives.** There is no other database.

## For the Gurukul admin — set it up in five steps

1. **Run it.** On a computer: `npm ci` then `npm run dev:lan`. To put it online for everyone, follow [docs/DEPLOY-CLOUD-RUN.md](docs/DEPLOY-CLOUD-RUN.md).
2. **Open the setup link** printed in the server window (it starts with `http://localhost:3000/api/setup/enter?code=`). Only someone who can see the server can start setup.
3. **Follow the wizard:** make a Google key (buttons open each Google page), **Sign in with Google** with the hostel's own account, press **Create my spreadsheets**, then create your administrator account. The app makes its own Drive folder and spreadsheets — nothing to copy by hand.
4. **Try it.** Friends on the same Wi-Fi open the address the wizard shows. Everything they do lands in your Google Sheets right away.
5. **Go live.** Sign in → **Settings → Go live** (press and hold). Every branch starts with fresh, empty records; staff added while testing are paused; setup closes for good.

Phones: iPhone → Safari → Share → Add to Home Screen. Android → Play Store app, see [docs/PLAY-STORE.md](docs/PLAY-STORE.md).

## For developers

```bash
npm ci
npm run dev:fresh      # a brand-new install in a throwaway folder (port 3200) — try the setup wizard
npm run dev            # starts empty, at the setup wizard (port 3000)
npm run dev:lan        # reachable from other devices on the same Wi-Fi
npm run typecheck && npm run lint && npm test && npm run build
```

The app has no demo mode and never makes up data; test data comes from `npm run test:data`. Without Google connected the app keeps data in an in-memory Sheets fake persisted to `.data/` (development only; production refuses it). The older robot-key deployment (service account in environment variables) still works — see [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

## What it does

| Area | Highlights |
| --- | --- |
| Laundry | The warden records, the worker counts. Intake/Return switch, floor + typed room, large keypad for Member ID and count, room batch, duplicate Member ID → "correction?" prompt, one-screen summary with a single Confirm, valid entries saved while invalid ones stay pending. Returns are blind: a different number asks to check again, then can be saved as missing and shows on the dashboard. Cycles close only when every student matches. 15-minute author corrections that keep the original values. |
| Parcels | Gate registration with a required photo and auto-generated Parcel ID (one per package), sealed daily batches counted by guard, warden and parcel room, a printable list for students, configurable transfer cutoff and collection window, collection of several parcels in one visit with per-parcel custody history, parcel room ↔ staff handovers with acceptance, uncollected parcels kept and listed the next day. |
| Staff experience | Role-aware sidebar, header with branch, search, sync state, alerts and quick sign-out, English/ಕನ್ನಡ/हिन्दी chosen at first sign-in, 20-minute inactivity sign-out (or a trusted device), personal profile with name, picture and themes, installable PWA. |
| Offline | Encrypted per-user IndexedDB outbox for intake, return and gate registration. Same-operation-ID sync. Conflicts preserved for supervisor verification. Shared-device wipe at sign-out. Custody changes require a connection. |
| Administration | Students (CSV preview → confirm, audited updates), staff and granular permissions, branch settings and floors, branches and role bundles, reports from server-confirmed data, audit log with before/after values, verified archive export, system health (lease, quota, queues, cells). |

## Architecture in one paragraph

One Node server (Next.js 16). Every mutation goes to `POST /api/ops`, which authenticates, checks the permission and branch scope, validates the payload and checks the idempotency receipt. It then runs as a job in the workbook's **single writer**. Jobs in a 250 ms tick are committed in **one Sheets `batchUpdate`**, together with their receipts and audit events. A **fenced lease** in the central workbook guarantees one writer across instances. Reads come from an in-memory read model rebuilt from Sheets, so page loads use no quota. Details: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Documentation

| Document | Contents |
| --- | --- |
| [docs/BRANCH-INDEPENDENCE-REPORT.md](docs/BRANCH-INDEPENDENCE-REPORT.md) | Research: independent branches, n8n, free hosting, Play Store, retention, open questions |
| [docs/HANDOVER.md](docs/HANDOVER.md) | **Current state, starting with real records, and the tasks left** |
| [docs/MENTAL-MODEL.md](docs/MENTAL-MODEL.md) | **Start here:** how the whole app fits together, how to change it, known traps |
| [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) | Environment, Google Sheets/Drive setup, first admin, branches, staff onboarding, student import, backup/archive, troubleshooting, security notes, production checklist |
| [docs/STAFF-GUIDE.md](docs/STAFF-GUIDE.md) | Laundry, gate, parcel room, offline and supervisor workflows |
| [docs/DECISIONS.md](docs/DECISIONS.md) | 15 outstanding policy decisions with safe defaults, plus technical decisions |
| [docs/LOAD-TEST-REPORT.md](docs/LOAD-TEST-REPORT.md) | 120-user concurrency test and measured capacity |
| [docs/AUDIT.md](docs/AUDIT.md) | What existed, what was reused, what was retired to `_legacy/` |
| [docs/THIRD_PARTY_COMPONENTS.md](docs/THIRD_PARTY_COMPONENTS.md) | React Bits and coss ui (formerly Origin UI) components and licences |
| [.env.example](.env.example) | Complete environment variable reference |

## Verification (what was actually run)

| Check | Result |
| --- | --- |
| Typecheck, lint, production build | Pass (no warnings) |
| Automated tests (`npm test`) | **90 / 90 pass** (includes sealed parcel batches, managers who can only watch, ocean limits, trusted devices, profile name and look, recovery after the server sleeps, migrations up to 3.4.0, PIN policy, lockout + admin unlock, admin-only reset, quick lock, lost-clothes reports and 30-day expiry, unidentified parcels, 90-day photo retention with hold, photo hold): laundry rules, parcel custody and collection windows, every role × every forbidden operation, cross-branch reads and writes, idempotent replay, concurrent races, lost-response reconciliation, 429 backoff, lease fencing, schema and branch-mapping validation, formula injection, sessions and passwords, encrypted offline outbox and sign-out wipe |
| Browser tests (`tests/e2e`, Chromium) | **9 / 9 pass:** a first day on an empty install, a full hostel day from gate to student, laundry out and back with a wrong count, managers who can only watch, role checks, accessibility of the sign-in page |
| Load test | 120 staff at once, simulated Google speed and limits: 0 lost, 0 duplicate records. Full run of 4 minutes on 26 December, repeated for 1 minute on 30 December with the warden step |
| Not run | Live Google Sheets/Drive; real cameras and printers; Safari/Firefox |

## Production blockers

1. **Not connected to real Google Sheets/Drive yet.** The Google adapters are implemented but untested without credentials. Set up a test workspace, then repeat the tests and the load test against it.
2. **Policy sign-off** on the items in [docs/DECISIONS.md](docs/DECISIONS.md), especially collection times, mismatch procedures, the authentication provider, photo retention and the student data source.
3. Native-speaker review of the Kannada and Hindi text; some admin and helper text is English only.
4. Camera capture verified on the real gate devices; HTTPS hosting on a single instance with secrets in a secret manager.
5. Institutional approval for processing real student data.
