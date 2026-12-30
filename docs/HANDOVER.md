# Handover — 30 December 2026

Where Hostel Loop stands, how to start with real records, and what is left. How the app works is in [MENTAL-MODEL.md](MENTAL-MODEL.md).

## Where it stands

- **The app is built and tested on this computer.** Laundry, parcels, staff, students, settings, reports, offline work, phone, tablet and desktop screens.
- **It starts empty.** The demo generator is no longer part of the app; it lives in `tests/support/` and only fills throwaway folders. A new install knows no branch, no student and no staff until a person enters them.
- **It has never been connected to a real Google account.** That needs the hostel's own Google sign-in, which only the owner can do. Every test so far used a stand-in for Google Sheets that copies its behaviour and limits. Treat the first real connection as a test, not as go-live.

| Check, 30 December 2026 | Result |
| --- | --- |
| Automated tests, types, lint, production build | 107 of 107 pass, no errors |
| First day on an empty install, in a browser | Pass: set-up through the cards (Google played by a stand-in), floors, student list, staff with temporary PINs, first laundry, all 24 pages for admin, warden and guard, no invented content |
| A full hostel day, in a browser | Pass: guard, warden, parcel room, student, laundry out and back, managers can only watch |
| 120 staff working at once, 1 minute | 0 lost, 0 duplicated, 0 mismatched records (simulated Google speed and limits) |
| Known package vulnerabilities (`npm audit --omit=dev`) | 0 |

## Start with real records

1. Double-click `Start Hostel Loop.cmd`, or run `npm ci` and `npm run app` (settings are kept in `.hostel-loop/`, never in Git). To put it online, follow [DEPLOY-CLOUD-RUN.md](DEPLOY-CLOUD-RUN.md) instead.
2. The browser opens. Press **Start**. This works only on the computer that runs the app.
3. Follow the cards with the **hostel's own Google account**. Do not skip **Publish app**, or access ends after 7 days. An app marked "Internal" in the hostel's Google Workspace does not have this limit.
4. Create the administrator. Choose a new PIN; do not reuse one that was shared in chat or used for testing.
5. Practise for a few days with a few real people. This is saved in real spreadsheets, marked as practice.
6. **Settings → Go live** (press and hold). Every branch gets new, empty spreadsheets. The practice ones are kept in Drive and renamed "(practice)". Staff made while practising are paused; the main administrators stay.
7. **After** going live, in this order: floors, the official student list (CSV: `member_id, display_name, room, floor`), staff, collection times, the first laundry round. Floors and students entered while practising are not carried over.

## What is left, in order

**Needs the owner**

- [ ] Connect the hostel's Google account (above) and repeat a hostel day against real Sheets and Drive.
- [ ] Provide the official student list.
- [ ] Answer the daily-work doubts:
  1. May the parcel room worker also receive a batch, or only the warden? *(now: both)*
  2. Who hands the parcel to the student, the parcel room worker or the warden? *(now: the parcel room worker)*
  3. May the wall list show student names, or only Member ID and room? *(now: names are shown)*
  4. Who starts and closes a laundry round? *(now: the laundry supervisor or a manager)*
- [ ] Answer the branch survey in [BRANCH-INDEPENDENCE-REPORT.md](BRANCH-INDEPENDENCE-REPORT.md): hosting, bank card, computer, internet, alerts, number of branches. Nothing there is built until it is approved.
- [ ] Approve handling real student data, and the remaining rules in [DECISIONS.md](DECISIONS.md).

**Work for the next developer or agent**

- [ ] **Backups with a tested restore.** The app makes none. Until then Google's own version history is the only way back. Do this before relying on the app.
- [ ] Try camera, label reading, offline work and printing on a real Android phone, an iPhone and the hostel printer. Safari and Firefox are untested.
- [ ] Have native speakers check Kannada and Hindi. Recent activity and some admin text are still English only.
- [ ] Order the to-do list by urgency: `TODO(human)` in `lib/server/queries.ts`, left for the owner on purpose.
- [ ] Photos of parcels nobody collects are kept forever, because the 90 days start at collection. The rule needs a decision first.
- [ ] Put it online, set a budget alert, then the Play Store app ([PLAY-STORE.md](PLAY-STORE.md)).
- [ ] Independent branches, after approval.
- [ ] n8n automation last, guided by the owner. n8n never writes to the sheets directly. Messages to people outside the app need approval first.
