# Architecture

```
Staff device (browser / installed PWA)
 ├─ UI (Next.js App Router, React 19, Tailwind 4, coss ui + React Bits)
 ├─ IndexedDB (encrypted per user): outbox · last-loaded views · unsubmitted drafts
 └─ service worker: static assets + last copy of visited pages (wiped at sign-out)
        │  same-origin HTTPS, HttpOnly SameSite=Strict session cookie
        ▼
One Node.js server (next start)
 ├─ /api/auth/*        sign-in (scrypt + lockout), sign-out, profile
 ├─ /api/ops           THE ONLY MUTATION ENDPOINT → dispatcher
 │     auth → permission → branch scope → zod schema → offline eligibility
 │     → idempotency receipt check → serialised writer job
 ├─ /api/data/:view    read API over the in-memory read model (permission + branch filtered)
 ├─ /api/photos        upload (magic bytes + decode + re-encode, EXIF stripped) / authorised stream
 │
 ├─ Writer per workbook (central · credentials · each branch)
 │     jobs → transaction with savepoints → ONE spreadsheets.batchUpdate per tick
 │     lost response → re-read → receipt present? applied : not applied
 ├─ Writer lease (central SystemMeta): fencing token, renew 20 s, TTL 60 s, 8 s margin
 └─ Sheets executor: token bucket below Google quota · backoff with jitter · circuit breaker
        │
        ▼
Google Sheets (the database)              Google Drive (files)
 central workbook · credentials workbook   Parcel_Photos/<branch>/<YYYY-MM>/ (private)
 one workbook per branch (schema 3.3.0)    archive CSV exports (private)
```

## Folder map

| Folder | Contents |
| --- | --- |
| `app/` | Addresses only: pages, API routes, page styles (`globals.css`) |
| `components/features/` | One folder per part of the app: `home`, `laundry`, `parcels`, `records`, `account`, `admin`, `sign-in`, `setup` |
| `components/` (rest) | `ui` (buttons, dialogs, layers), `shell` (sidebar, header, lock), `brand` (logo, blob, avatar), `providers`, `reactbits`, `swishy` |
| `mobile/` | Phone-only frame and screens |
| `lib/server/` | Everything that touches records: `ops` (dispatcher), `domain` (rules), `sheets`, `db`, `auth` |
| `lib/client/`, `lib/shared/` | Browser helpers; code used by both sides (translations, permissions, validation, looks) |

## Write path guarantees

| Guarantee | Mechanism |
| --- | --- |
| One writer | A lease row in the central workbook. Each commit checks the lease is locally valid with a margin, and every renewal re-verifies ownership. A server that was asleep (Cloud Run pauses idle instances) takes its lapsed lease back on the next save, and re-reads the workbook first; it never takes it from a live server. |
| Business rules checked against current data | Jobs run serially inside a transaction that already contains earlier jobs' staged rows (duplicate Member ID, exact return, parcel status). |
| A failing operation does not affect others | Per-job savepoint and rollback. |
| Atomic multi-row change | All rows of all jobs in a tick, including receipts and audit events, go in one `batchUpdate`. |
| No duplicates on retry | `operation_id` receipt in the same batch. A replay returns the stored result; the same ID with different data returns 409. In-process deduplication covers concurrent identical requests. |
| No blind re-send | Only 429 is retried for writes. On a timeout/5xx the writer reloads and looks for the batch's first inserted row. |
| Schema safety | Every tab header, the schema version, the workbook kind and the branch mapping are validated before any write. A changed header stops writes. |
| Formula injection | Values are always written as `stringValue` (never formulas). CSV exports escape `= + - @`. |
| External edits | Database tabs are protected to the service account at provisioning. A full re-read every 5 minutes resyncs the read model. |

## Data model (branch workbook)

`Floors · Students · LaundryCycles · LaundryRoomSessions · LaundryIntake · LaundryReturns · Parcels · ParcelBatches · ParcelCustodyEvents · ParcelCollections · StaffHandovers · Corrections · Exceptions · SyncConflicts · Notifications · AuditEvents · OperationReceipts · ImportHistory · ArchiveManifest` plus `SystemMeta`.

Central: `Branches · Staff · TrustedDevices · RolePermissions · BranchSettings · CentralAudit · OperationReceipts · ArchiveRegistry · SchemaVersions`. Credentials (separate workbook): `StaffCredentials`.

Column lists are in `lib/server/sheets/schema.ts`; that file is the contract. IDs are prefixed and time-ordered (`lin_…`, `cus_…`). Parcel IDs are human-readable and unique per branch: `BLR-261226-007`.

## Parcel states

`at_gate → in_transit (batch) → in_room → collected`, plus `handover_pending → with_staff → in_room`. The display stage adds the collection rule: `in_room` with `available_from` in the future is *awaiting window*, with an empty `available_from` it is *needs release*, otherwise *ready*. See `lib/shared/time.ts#computeAvailableFrom`.

## Offline

Queueable: laundry intake room, laundry return room, parcel registration (photo stored encrypted). Everything else requires a connection. The outbox states are `saved_locally → pending → syncing → confirmed | conflict | failed`. The UI never shows a queued item as confirmed. An offline intake that disagrees with the server becomes a `SyncConflict` holding both values, and a supervisor approves the physically verified one. Sign-out deletes cached data and the device key. Unsynced items and drafts stay encrypted and invisible to other users.

## Names and personal look

Records store the staff ID, never the name. Every list looks the name up when it is shown, so changing it on **My profile** (`staff.rename`, audited) updates every screen, old records included.

The look (theme, light/dark, titles, movement, picture) is one JSON cell, `Staff.appearance`, read by `parseLook`; a damaged cell falls back to the default. `lib/shared/look.ts` is the only list of theme colours: both the page styles and the previews come from it. The browser keeps a copy so pages open without a flash, and deletes it at sign-out.

## Roles

Permissions are granular (`lib/shared/permissions.ts`). Roles are editable bundles stored in `RolePermissions`. Every API and page checks permissions server-side, and the branch is taken from the session, never from the browser (except for `branch.all` holders).
