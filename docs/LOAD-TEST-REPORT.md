# Load-test report — 120 concurrent staff

**Run:** 2026-12-26 · production build (`next start`) · `tests/load/run-load-test.mjs` · raw results: [`load-test-results.json`](load-test-results.json)

## What was measured — and what was not

| | |
| --- | --- |
| Server | One Node process (production Next.js build) with the real write path: dispatcher → per-workbook writer → group commit → idempotency receipts → lease. |
| Google Sheets | **Simulated.** The in-memory Sheets fake was wrapped with ~450 ms ±40 % latency per call and Google's documented **per-user quota of 60 reads/min and 60 writes/min** (one service account), returning HTTP 429 like Google. |
| Not measured | Real Google latency variance, real 5xx/timeouts, Drive upload latency, network between devices and server, a second server instance. **A live run against a test Google workspace is still required before production.** |

## Workload (deliberately heavier than real operations)

120 authenticated sessions from one IP (a shared staff network): 40 laundry operators, 40 gate operators, 40 parcel-room operators. Every session polled its dashboard every ~30 s. Each worker acted every 3–12 s:

- **Laundry:** 4-student room intake batches, then exact returns. 10 % of submissions were re-sent with the same operation ID (network retry). 8 workers deliberately raced to record the **same** student.
- **Gate:** a real PNG photo upload plus parcel registration, then a counted batch to the parcel room.
- **Parcel room:** accept any pending batch with the correct count. All 40 raced for the same batches.

## Results (final run, 267 s)

| Endpoint | Requests | p50 ms | p95 ms | p99 ms | Outcome |
| --- | ---: | ---: | ---: | ---: | --- |
| Sign-in (120 at once) | 121 | 2 571 | 3 155 | 3 156 | all OK (scrypt hashing dominates) |
| Dashboard read | 990 | 21 | 552 | 609 | all OK |
| Transfers read | 974 | 20 | 35 | 579 | all OK |
| Photo upload (validate + re-encode) | 707 | 17 | 528 | 658 | all OK |
| Laundry intake (room batch) | 80 | 833 | 1 142 | 1 197 | all applied |
| Laundry intake replay (same op ID) | 7 | 11 | 16 | 16 | all *replayed*, no new rows |
| Laundry return | 80 | 1 553 | 2 315 | 3 546 | all applied |
| Parcel registration | 707 | 1 562 | 2 874 | 3 282 | all applied |
| Batch create | 360 | 1 652 | 2 939 | 3 346 | all applied |
| Batch accept | 782 | 1 642 | 2 771 | 3 336 | 325 accepted, 457 `BATCH_CLOSED` (another worker accepted first — correct) |

**Integrity — checked against the persisted spreadsheet snapshot, not the API responses:**

| Check | Result |
| --- | --- |
| Intake rows persisted vs server-reported accepted | 320 / 320 — **0 lost** |
| Duplicate intake for one student in the cycle | **0** |
| Returns persisted vs accepted · duplicates · not equal to intake | 319 / 319 · **0** · **0** |
| Parcels persisted vs registered · duplicate Parcel IDs | 707 / 707 · **0** |
| Duplicate operation receipts | **0** |
| 8-way race on one student | **1** record |
| Google 429s · uncertain writes | 0 · 0 |
| Sheets calls in 267 s | 28 reads, 232 writes (≈ 52 writes/min — at the governor budget) |
| Group commit | 1 563 jobs in 199 commits on the branch workbook (max 40 per commit), queue wait p95 2.7 s |

## Findings fixed during testing

1. **Per-IP sign-in limit too low for a shared NAT.** The first run rejected 90 of 120 shift-start sign-ins. Raised to 600 per 15 min per IP. Brute force is still stopped by the per-account limit and the 5-attempt lockout.
2. **Lease renewal starved by the commit backlog.** The second run returned 23 `NOT_WRITER` (0.4 %) while writes were saturated. Lease calls now bypass the local queue (headroom: 50 vs 60/min). The final run returned 0.
3. **Startup could deadlock after a failed seed.** A half-started runtime kept renewing the lease. It now releases the lease on failure and logs the cause.

## Measured capacity and the bottleneck

- **Bottleneck:** the 60 writes/min per-user limit of one service account. Reads are served from the in-memory read model (28 Sheets reads over the whole run), so screen loads do not consume quota.
- With one service account the writer sustained **≈ 350 business operations per minute** (1 563 committed jobs in 4.5 min) at **p95 ≈ 2.9 s** confirmation latency for 120 very active users. Real hostel traffic, a few entries per worker per minute, is well inside this.
- **If latency must drop or volume grows (50+ branches):** each branch workbook is committed separately, but all calls share one service account's quota. The smallest change is to request a per-user quota increase for the project in Google Cloud Console, or to run per-region instances with separate service accounts and separate branch sets. The project limit is 300/min. **No database change is needed.**

## Repeated on 30 December 2026

One minute with 120 staff, after the warden step was added: 320 intakes, 319 returns, 169 parcels and 37 received batches, all present once. 0 lost, 0 duplicates, 1 record from the 8-way race. The only refusals were 100 `BATCH_CLOSED`, when several testers received the same batch at once.

## Reproduce

```bash
npm run build
HL_TEST_DATA_DIR=.data-loadtest HL_TEST_LOAD_STAFF=120 npm run test:data
NODE_ENV=production HL_ALLOW_LOCAL_IN_PRODUCTION=1 HL_STORAGE=local HL_LOCAL_DATA_DIR=.data-loadtest \
HL_SIMULATE_SHEETS_LATENCY_MS=450 HL_SIMULATE_SHEETS_QUOTA=1 \
SESSION_SECRET=<32+ chars> npx next start -p 3100
# in another terminal (after /api/health returns ok)
node tests/load/run-load-test.mjs --base http://127.0.0.1:3100 --data .data-loadtest --minutes 4
```
