# Decision register

## Confirmed in the requirements survey (2026-12-28) — implemented

| Topic | Decision | Where |
| --- | --- | --- |
| Devices | Mixed, tablet-first (shared tablets at stations + some personal phones) | Responsive shell: phone tab bar, tablet rail, desktop sidebar |
| Sign-in | Staff ID + 6-digit PIN for **everyone** (admins included) | `app/api/auth/login`, `lib/server/auth/pin-check.ts` |
| PIN rules | Strict: 6 digits; no repeated/sequential/mirrored/common/year PINs or staff-ID digits; **5 wrong PINs lock until an admin unlocks**; branch admins are alerted | `pinProblems`, `checkPin`, `staff.unlock` |
| Accounts | Branch admins create their branch's staff; central admins oversee all branches | `staff.upsert` + `assertCanManage` |
| Reset | **Admins only** issue a one-time temporary PIN in person; must be changed at next sign-in | `staff.resetPin` |
| Shared tablets | Quick lock after **2 min** idle (server-enforced; PIN to resume or *Switch user*); full sign-out + wipe after 20 min | `sessionLocked`, `/api/auth/unlock`, `/api/auth/heartbeat` |
| Monitoring | Per-staff work summary; in-app alerts for repeated wrong PINs / lockouts, sign-ins outside working hours (setting), batch mismatches, lost clothes, unidentified parcels | Reports → Staff work; Notifications |
| Look | Light + dark following the device (manual override in account menu); ink only, no gradients; co-branded "Hostel Loop · Shree Swaminarayan Gurukul" (no Gurukul emblem reproduced) | `app/globals.css`, `components/brand/Logo.tsx` |
| Navigation | Bottom tabs on phones (4 + More), icon rail on tablets, sidebar on desktop; React Bits for motion | `components/shell/AppShell.tsx` |
| Collection (Bangalore) | Transfer cutoff **17:30**, collection window **18:00–20:00** (editable per branch) | Setup + Branch Settings |
| Laundry mismatch after recount | Worker taps **Inform** → actual count recorded + **lost-clothes report** in Sheets (missing or extra items); student no longer outstanding; supervisors alerted; whoever is on the desk marks it **found** when collected from the lost room; unresolved reports **expire after 30 days** (hidden; audit kept). Wardens can also count. | `laundry.lost.report/resolve`, `LostClothesReports` tab, Laundry → Lost clothes |
| Unidentifiable Member ID | Register as **unidentified** with photo + label text; never collectable until a supervisor assigns the Member ID (custody event) | `parcel.register {unidentified}`, `parcel.assign` |
| Photo retention | Delete **90 days after collection** unless a supervisor places a dispute hold | `parcel.photo.hold`, `lib/server/scheduler.ts` |

| Keep it simple (round 2) | No approval queues or extra steps. Plain words on every screen, 12-hour times everywhere. | i18n + screens |
| Late corrections | Authors fix their own entry within 15 min; **supervisors and admins can fix any ordinary entry any time** with a reason (history kept). Entries with a return/custody step stay locked. | `corrections.override` granted to supervisors/admins |
| Batch count mismatch | Unchanged: stays pending, recount until it matches; supervisor alerted. | — |
| Parcel room → staff | **Just inform**: recorded as custody events, the staff member gets a message, no accept step (setting can turn acceptance back on). | `staff_handover_requires_acceptance=false` |
| Camera fails at gate | Register as **Photo needed**; anyone can add the photo later; it cannot be handed to the student until it has one. | `parcel.register {photo_missing}`, `parcel.photo.add` |
| Student data & imports | Simple defaults: admins import CSV (preview → confirm); supervisors and admins edit single students. Authoritative source still to be named by the institution. | RolePermissions |

Items 3–10, 11 (default), 13 and 14 below are therefore resolved; item 12 (the institution's official student list) and 15 (live capacity test) remain open.


Until a policy is approved, the app uses a safe, non-destructive state (pending, blocked or supervisor review). Nothing below has been turned into an institutional rule.

## Outstanding operational decisions

| # | Unanswered question | Impact | Current safe behaviour | Recommendation (not adopted) |
| --- | --- | --- | --- | --- |
| 1 | Exact laundry collection days per branch | Only informs staff; no rule depends on it | Free-text branch setting `laundry_collection_days` (empty by default) | Supervisors fill it in per branch |
| 2 | Exact turnaround and holiday exceptions | Affects the "past expected return" reminder only | `laundry_turnaround_hours` = 48 (the confirmed "about two days"); each cycle's expected return date can be overridden | Add a holiday calendar if reminders become noisy |
| 3 | Transfer cutoff and collection window times | Decides when a parcel becomes collectable | Empty by default. Accepted parcels show **"supervisor must release"** and never become ready automatically. The public site's timetable is **not** used | Set real times per branch in Branch Settings |
| 4 | Procedure when a laundry count still mismatches after recount | Clothes may be missing or extra | Return is **blocked**; after a second mismatch the worker is told to keep the clothes aside and tap *Tell supervisor*, which raises an exception. No return is recorded | Supervisor counts with the student present; policy for a recorded short return to be written |
| 5 | Can an incomplete return ever be accepted by supervisor exception? | Cycle closure | **No.** A cycle closes only when every student matches exactly. There is no override path in code | Decide; if yes, implement as a separate, audited "exception return" type |
| 6 | Parcel with unidentifiable or unverifiable Member ID | Package custody | Registration is **blocked**; the worker is told to keep the package aside and inform the supervisor | Approve an "unidentified parcel" exception workflow (with photo) before enabling one |
| 7 | Gate camera or photo upload fails | Evidence requirement | Registration is **blocked** without a photo. Phones can fall back to the system camera. Offline photos are stored encrypted and uploaded on sync | Approve a fallback (for example a supervisor-witnessed registration) if needed |
| 8 | Approval process for a gate-to-room count mismatch | Missing-package risk | Batch stays **pending/discrepancy**, an exception and alert go to supervisors, and the receiver may recount. No silent adjustment or "resolve" button | Define who investigates and how a missing package is closed |
| 9 | Handover procedure parcel room → security/hostel staff | Custody proof | Recorded as custody events. Acceptance by the receiving staff member is required by default (`staff_handover_requires_acceptance`), and they can decline | Confirm the proof required (signature, count, witness) |
| 10 | Post-15-minute correction approval | Data correctness vs audit | Author-only corrections within the window (confirmed 15 min, configurable). Afterwards the worker is told to contact the supervisor. The `corrections.override` permission exists but **is granted to no role** | Define who may correct after the window and what evidence is recorded |
| 11 | Exact central vs branch import permissions | Student data control | Branch Admin and Central Super Admin hold `students.import`; Hostel Supervisor can edit single records. All configurable in the RolePermissions tab | Confirm with the institution |
| 12 | Authoritative student data source and format | Member ID validation | CSV import with preview-and-confirm (template: `member_id,display_name,room,floor,status`). Member ID validation is permissive (1–24 letters/digits/hyphens). **No connection to any private Gurukul system** | Identify the system of record and an export owner |
| 13 | Authentication provider | Security, onboarding | **Resolved:** Staff ID + 6-digit PIN for everyone | – |
| 14 | Parcel photo retention | Privacy vs disputes | **Resolved:** deleted 90 days after collection unless on hold (`lib/server/scheduler.ts`). Known gaps are in BRANCH-INDEPENDENCE-REPORT.md, section 2 | – |
| 15 | Measured capacity at 100+ users on real Google Sheets | Production readiness | Measured on a simulated quota only (see LOAD-TEST-REPORT.md) | Repeat the load test against a non-production Google workspace before go-live |

Other items found during the build:

- **Student moving between branches:** Member IDs are unique per branch workbook only. A cross-branch registry needs a decision on the transfer procedure.
- **Translations:** Kannada and Hindi worker strings were written for this release and need review by native-speaking staff. Some admin screens and helper sentences are English only.
- **Archive transition:** exports are verified and recorded, but removing archived rows from the live workbook is not automated until a retention policy is approved.

## Technical decisions

| Decision | Reason |
| --- | --- |
| Google Sheets is the only permanent structured store; Drive holds photos and archives | Confirmed requirement. No SQL, Redis or other database was introduced |
| One Next.js server process replaces the previous Next.js + Fastify + Valkey/BullMQ stack | The old engine modelled a different workflow (QR labels, registrar, distribution sessions, variance acceptance) and was single-branch. Folding the writer into one process removes a gateway hop and three services. The previous code is preserved in `_legacy/` |
| A single writer per deployment, enforced by a fenced lease in the central workbook | An in-memory mutex cannot coordinate separate instances. A second instance cannot write (`NOT_WRITER`) |
| Group commit (one `batchUpdate` per tick) plus an in-memory read model rebuilt from Sheets | One service account gets 60 writes/min. Batching makes throughput depend on payload size, and reads use no quota |
| Idempotency receipts are written in the same `batchUpdate` as the records | A retry after a lost response is detected by reading the receipt back, never by re-sending |
| Mutable "current state" rows plus append-only history (custody events, audit, corrections, receipts) | Staff can read current status in the sheet, and history is never rewritten |
| Collection readiness is computed from `available_from`, not stored as a status | "Ready" can never appear for a parcel that was not physically accepted into the room, and no scheduler is needed |
| Offline: encrypted IndexedDB outbox; only intake, return and parcel registration may be queued | Custody changes and approvals require online confirmation (confirmed requirement) |
| UI primitives: coss ui (the verified successor of Origin UI; "orginkits" does not exist) and React Bits (CountUp, SpotlightCard) | Accessible Base UI dialogs and sheets. Motion is limited to the dashboard and sign-in, never data-entry screens |

## Design system and hand-off (28 Dec 2026)

| Topic | Decision | Notes |
| --- | --- | --- |
| Visual language | Minimal. From the two supplied guides only the layout (grid, hairlines, pale capsules, ledger rows) and type approach are kept; orb, colour tiles and dial were removed at the owner's request | Oswald (titles, uppercase) + Geist (interface) + Geist Mono (times, IDs, counts only). Motion: React Bits BlurText on the two headlines, CountUp/Counter for figures |
| Dark mode | Manual only (account menu), default is the warm light design | The OFF+BRAND guide rules out a dark page theme; kept for night shifts |
| Hosting | Google Cloud Run | Settings to live in Secret Manager |
| Google connection | "Sign in with Google" in a guided setup wizard; the app creates its own spreadsheets and private Drive folders | Use a dedicated Gurukul Google account so access survives staff changes |
| Phones | Play Store package (Trusted Web Activity) + iPhone "Add to Home Screen" | No App Store wrapper |
| Go-live and test data | **Pending** — safe default: start clean, keep only the main admin | Not answered in the survey |
| Scale | Built for staff scale (hundreds of devices). Google Sheets limits: 60 writes/min per account, 10 million cells per file | "Millions of users" is not achievable on Sheets; yearly archive keeps files small |

## Hand-off, setup and capture (28 Dec 2026, later)

| Topic | Decision | Notes |
| --- | --- | --- |
| Setup entry | One-time link printed in the server console (code stored as a hash in the encrypted install file) | Replaces the HL_SETUP_TOKEN environment secret |
| Google connection | "Sign in with Google" with the `drive.file` scope only — the app sees only files it created | Admin must press "Publish app" on an External consent screen, or Google expires access after 7 days (the wizard says so) |
| Install config | One AES-256-GCM encrypted `install.json` (key from SESSION_SECRET) in HL_CONFIG_DIR | Holds keys and spreadsheet IDs only — no operational records; Sheets stays the only database |
| Go live | Fresh, empty records spreadsheet for every branch (practice sheet kept, renamed "(practice)"); staff created while testing are **paused, not deleted**; setup closes permanently | Safe default for the unanswered survey question; reversible for staff |
| Member IDs | Shaped like AG0137 (letters then digits); validation accepts 1–24 letters/digits; keypad shows letters first, then numbers | Test data uses AG0101… |
| Camera | App's own permission card before the browser's; camera only (no microphone or location) | Asking for unused permissions erodes trust and is flagged by browsers/Play |
| Label reading | On-device (Tesseract.js, English), photo cropped to the tracked parcel, Member ID auto-filled when found; text saved as label text | Not verified with a live camera in this environment; language data is fetched by the browser on first use |
| Theme accent | Blob blue #0400ff for active/selected/focus/progress only; black and white stay the majority | |

## Profile, look and desktop (30 Dec 2026)

| Topic | Decision | Notes |
| --- | --- | --- |
| Display name | Everyone can change their own; the Staff ID for signing in never changes | A name another person already has is refused, so "who did this" stays clear. Recorded in the change log |
| Personal look | Six themes, light/dark/automatic, two title styles, full or calm movement, eight pictures | Saved with the person, follows them to every device, removed from a shared device at sign-out. Replaces the per-device dark switch |
| Trusted device | Optional tick at sign-in, off by default; stays signed in until sign-out | Listed on My profile with Remove. Ends on PIN reset, suspension or role change. Browsers cap this at 400 days |
| Top admin | Always has every permission | A stored list could miss abilities added by an update, with nobody left to restore them |
| Logo and opening | Shirt and box, drawn once in black, no background; the blob covers the screen and lifts to show sign-in | No looping loader |
| Desktop | Sidebar is a floating card; work pages fill the window from 1280px | Below that, the tablet rail; below 768px, the phone layout |

## Free limits (checked 30 Dec 2026)

| Service | Free allowance | Meaning here |
| --- | --- | --- |
| Google Sheets API | No charge; 300 reads and 300 writes a minute per project, 60 per user | All saves in the same quarter-second share one write, and pages are read from memory |
| Google Drive | Uses the Google account's own storage | Parcel photos are deleted 90 days after collection |
| Cloud Run | 2 million requests, 180,000 vCPU-seconds and 360,000 GiB-seconds a month | Needs a billing account. Set a budget alert; use above this is charged |
| n8n | Free only when self-hosted (Community Edition); n8n Cloud is paid | Needs a computer or server that stays on |

## n8n (not built yet, waiting for the owner's guidance)

n8n must not write into the spreadsheets directly: that skips the single writer, the permission checks and the audit history. It should call Hostel Loop, or only read. Messages to students, parents or staff outside the app need the owner's approval first.

## Working rules confirmed by the owner (30 December 2026)

- The worker counts, the warden records laundry in and out.
- A different return count: check again; if still different, check again or save it as missing.
- The guard gives parcels to the warden. The warden confirms at the gate and verifies in the parcel room.
- Parcels that arrive after a batch is given belong to the next batch of the day.
- Laundry and parcels have separate dashboards. Supervisor, in-charge and administrator see both but do no tasks.

Assumed until the owner answers: parcel room staff may also receive a batch; the parcel room worker (not the warden) hands parcels to students; the printed list shows student names.

## Set-up as cards (30 December 2026, evening)

| Topic | Decision | Notes |
| --- | --- | --- |
| Starting set-up | A **Start** button that works only on the computer running the app; the printed link stays for servers online | The button opens a listener on `127.0.0.1`. An address in a request header can be faked, a loopback socket cannot be reached from outside |
| Layout | One question per card, one big button, the sign-in page's look; the water rises with progress | Asked for by the owner: a child must be able to do it |
| Google key | Choose the downloaded file; typing is the fallback | The file also shows whether the address was pasted correctly |
| Local secret | Random per computer (`secret.key`) instead of one fixed value in the code | The repository is public, so the old value was known to anyone |
| Language | Set-up is in English only | Done once by an administrator, next to Google's own pages |
