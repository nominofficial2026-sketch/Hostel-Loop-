> The recommended path is now the guided setup wizard with "Sign in with Google" — see [DEPLOY-CLOUD-RUN.md](DEPLOY-CLOUD-RUN.md) and the README. This page documents the robot-key (service account) alternative.

# Deployment and setup

Use a **separate test Google workspace (test spreadsheets and test Drive folders)** first. Connect the production branch only after the checklist at the end passes.

## 1. Hosting model

- Run **exactly one** server process (`npm ci && npm run build && npm start`) on a VM or container with Node 22+, behind HTTPS (a reverse proxy such as Caddy or nginx, or a managed load balancer with TLS). Serverless or multi-instance platforms are **not** supported: the writer lease would leave other instances read-only and returning `NOT_WRITER`.
- Keep the clock NTP-synchronised; the lease relies on it within a few seconds.
- Set `X-Forwarded-For` only at your proxy, because sign-in rate limits use it.
- `/api/health` returns 200 when this instance holds the writer lease and Sheets is reachable. Use it for uptime checks.

## 2. Google Cloud and Workspace

1. Create a Google Cloud project and enable the **Google Sheets API** and the **Google Drive API**.
2. Create a **service account** and a JSON key. Put `client_email` in `GOOGLE_SERVICE_ACCOUNT_EMAIL` and `private_key` in `GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY`, using your secret manager and never source control.
3. In a Shared Drive owned by the institution, create:
   - an empty spreadsheet for the **central** workbook (`HOSTEL_LOOP_CENTRAL`), giving its ID to `HL_CENTRAL_WORKBOOK_ID`,
   - an empty spreadsheet for **credentials** (`HOSTEL_LOOP_CREDENTIALS`), giving its ID to `HL_CREDENTIALS_WORKBOOK_ID`. Share it with the service account **only**.
   - an empty spreadsheet per **branch** (for example `HOSTEL_LOOP_BRANCH_BLR`),
   - a private folder for photos (`HL_DRIVE_PHOTO_FOLDER_ID`) and one for archives (`HL_DRIVE_ARCHIVE_FOLDER_ID`).
4. Share every item with the service account as **Editor**. Do not create "anyone with the link" sharing.
5. On first start the server adds the tabs and headers, writes `SystemMeta` (schema 3.0.0, workbook kind, branch mapping) and **protects every database tab** so that only the service account can edit it. Staff can still view the sheets if you share them read-only.
6. Re-check the Sheets limits (https://developers.google.com/workspace/sheets/api/limits) before go-live. On 2026-12-26 they were 60 reads + 60 writes per minute per user and 300 per project.

## 3. First administrator

1. Set `SESSION_SECRET` (32+ random characters). Start the server; it prints a one-time setup link in its console.
2. Open `https://<host>/setup`. Enter the token, the first branch (code, name, timezone `Asia/Kolkata`, branch workbook ID), the collection schedule (pre-filled 17:30 cutoff, 18:00–20:00 window) and your own admin account with a 6-digit PIN.
3. Setup disables itself once a staff account exists (and permanently after **Go live**).

## 4. Branch configuration

Go to **Branch Settings**:

- **Floors:** add the floor names staff actually use. None are pre-filled.
- **Schedules:** gate-to-room transfer cutoff, collection window start and end, gate locations, laundry collection days, usual turnaround. Until the parcel schedule is set, parcels need a supervisor release (see DECISIONS.md #3).
- **Branches & roles** (Central Super Admin): add further branches with their own workbook IDs, and adjust role permission bundles.

## 5. Staff onboarding

**Staff and Permissions → Add staff.** Branch admins add their own branch's staff; central admins any branch. A one-time **temporary PIN** is shown once — hand it over in person. At first sign-in the person creates their own PIN and chooses English, Kannada or Hindi. **Reset PIN** (admins only) issues a new temporary PIN and signs the person out everywhere; **Unlock** clears a lockout after 5 wrong PINs. Never create shared team accounts.

## 6. Students

**Students → Import CSV.** Download the template (`member_id,display_name,room,floor,status`). The preview shows every new record, every change with its old and new value, and every rejected row with a reason. Nothing is written until **Confirm import**. If the directory changes after the preview, the import is refused and you must preview again. Single records can be edited by staff holding `students.edit`.

## 7. Backup and archive

- Google Sheets keeps version history. In addition, take a monthly **File → Download → .xlsx** copy of each workbook into a restricted archive folder.
- **Branch Settings → Archive** exports append-only history older than a chosen date to a private CSV. It reads the file back, verifies the row count, every ID and the SHA-256 checksum, then records the export in `ArchiveManifest`. Source rows are kept; deleting them waits for an approved retention policy.
- Watch **System health → Cells**. Google allows 10 million cells per spreadsheet; archive before a branch workbook passes about 5 million.

## 8. Troubleshooting

| Symptom | Meaning / action |
| --- | --- |
| `NOT_WRITER` on saves | Another instance holds the lease, or this one cannot reach Sheets. Run a single instance and check System health. |
| `SHEETS_SCHEMA_MISMATCH` | Someone edited a header or tab. Restore it from version history. Writes stay stopped until fixed. |
| `SHEETS_BRANCH_MISMATCH` | A branch was given another branch's workbook ID. Correct the ID. |
| `SHEETS_PERMISSION` | The workbook or folder is not shared with the service account. |
| Saves are slow (several seconds) | The write budget is saturated (see System health → write budget). See LOAD-TEST-REPORT.md for options. |
| A worker sees "Saved on this device" | The device is offline, or the server did not confirm. The item syncs automatically, and **My Work** shows its state. |

## 9. Security notes

- Secrets live only in the server environment or secret manager. The browser never receives Google credentials.
- PINs are hashed with scrypt (N=32768) in a separate credentials workbook. Strict PIN rules; 5 wrong PINs lock the account until an admin unlocks it (branch admins are alerted); per-account and per-IP limits; timing-equalised unknown-user checks; every sign-in, failure and lockout is in the central audit.
- Sessions use HMAC-signed HttpOnly SameSite=Strict cookies: **server-enforced quick lock after 2 minutes** idle (PIN to resume), full expiry after 20 minutes, 12-hour absolute limit. Revocation bumps `auth_version`.
- Every mutation and page is authorised server-side by permission and branch. Cross-branch attempts are refused (covered by automated tests).
- Photos go to a private Drive folder and are served only through the authenticated endpoint, with `no-store` caching.
- Offline data on devices is AES-GCM encrypted with a per-user key, which is removed at sign-out.

## 10. Production checklist

- [ ] Test workspace: all automated tests pass; the load test was repeated against **real** test spreadsheets.
- [ ] Service account, five Drive items shared, APIs enabled; `/api/health` = ok.
- [ ] HTTPS, a single instance, NTP, secrets in a secret manager, Go live pressed after testing.
- [ ] Floors, schedules and gate locations configured by the supervisor; student import verified.
- [ ] Staff accounts are individual; temporary passwords changed.
- [ ] Outstanding decisions in DECISIONS.md reviewed and signed off by the institution.
- [ ] Kannada and Hindi text reviewed by native speakers.
- [ ] Camera capture verified on the actual gate devices (desktop webcam and phones).
- [ ] Backup and archive procedure rehearsed once.
