# Repository audit (2026-12-26)

## What existed

- `app/`, `components/`: a Next.js 16 dashboard with six role pages (laundry operator, office registrar, security guard, distribution operator, supervisor, admin). It was a gateway to a separate API.
- `automation-package/`: a Fastify API with a BullMQ/Valkey worker, a scheduler, a file or single-workbook Google Sheets ledger, an n8n reference lab, and a newer but unwired `sheets-db` package (central + branch workbooks, lease coordinator, Sheets fake).
- `docs/`: design documents for that system.

## Why it was replaced rather than patched

The engine implemented a different process: QR labels and scanning, a main-office registrar, distribution sessions, accepting laundry variances, one workbook, six roles, English and Kannada only, no floors/rooms/cycles, no offline mode and no branch isolation. Nearly every confirmed requirement contradicted it.

## What was reused

| Reused | From | Now |
| --- | --- | --- |
| Sheets transport, retry/backoff, circuit breaker, quota governor | `sheets-db/api.ts`, `coordinator.ts` | `lib/server/sheets/api.ts`, `executor.ts` (rewritten onto `@googleapis/sheets`, adding metrics and priority) |
| Lease idea (fencing token in `SystemMeta`) | `sheets-db/coordinator.ts` | `lib/server/db/lease.ts` (background renewal instead of per-commit lease, to save quota) |
| In-memory Sheets fake | `sheets-db/memory-api.ts` | `lib/server/sheets/memory-api.ts` (adds a persisted snapshot and a quota simulator) |
| Photo validation and private Drive store | `integrations/photos.ts` | `lib/server/photos.ts` |
| scrypt password hashing | `apps/api/passwords.ts` | `lib/server/auth/password.ts` |
| Graphite design tokens, CountUp, SpotlightCard | `app/globals.css`, `components/` | Kept and extended |

## Dead code and files

Everything superseded was **moved, not deleted**, to `_legacy/`:

- `_legacy/hostel-loop-original-2026-12-26.tar.gz`: a full snapshot of the original repository.
- `_legacy/superseded-2026-12-26/` (no longer present): `automation-package/`, the old `docs/`, the old role pages and components (QR, Swishy, BlurText, ShinyText, MetricCard, StatusPill, LoginExperience, AppShell, Modal, CameraCapture, LanguageProvider), the old `lib/` (roles, gateway client, swishy-motion), old routes, `scripts/` (including a GitHub push script), `public/brand/`, the old manifest and `gitleaks.toml`.
- Dropped dependencies: `@zxing/browser` and `qrcode`.

After review, `_legacy/` can be deleted.

## Clean-up (30 Dec 2026)

Unused screens, old logo files and superseded drawings were deleted, and components were sorted by feature (see the folder map in ARCHITECTURE.md). Browser pop-up boxes were replaced by the app's own cards. A general border rule that cancelled every coloured selection ring was fixed.

## Not inspected

Private Gurukul systems were not accessed. Publicly listed subdomains (balsanskar, support, help → login.gurukul.org, gbase) were only noted, from certificate-transparency logs and their public landing pages. No integration with any of them was built or assumed.
