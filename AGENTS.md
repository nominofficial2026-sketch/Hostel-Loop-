<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## HOSTEL LOOP project rules

- **New here? Read `docs/MENTAL-MODEL.md` first**: how the app works, where things are, known traps. Then `docs/HANDOVER.md`: current state and next tasks.
- **Google Sheets is the only permanent structured database; Drive stores files.** Never add another database. IndexedDB is a temporary device cache only.
- Every mutation goes through `POST /api/ops` → `lib/server/ops/dispatch.ts` → a handler in `lib/server/domain/*` registered in `lib/server/ops/registry.ts`. Do not add another write path, and never call the Sheets API from a route directly.
- Handlers run synchronously inside a writer transaction (`Tx`). Async work (hashing, file IO) belongs in `prepare`.
- Schema changes: edit `lib/server/sheets/schema.ts`, bump `SCHEMA_VERSION` and write a migration. The server refuses mismatched workbooks.
- Authorise by permission (`lib/shared/permissions.ts`), never by role name. The branch comes from the session (`resolveBranch`).
- The app ships no demo data and no code that makes any. Made-up records belong in `tests/support/` and throwaway folders only.
- Do not invent operational policy. Unresolved items are in `docs/DECISIONS.md`; keep their safe defaults (blocked / pending / supervisor review).
- Worker-facing text goes in `lib/shared/i18n.ts` in en, kn and hi.
- Verify with `npm run typecheck && npm run lint && npm test && npm run build`.
