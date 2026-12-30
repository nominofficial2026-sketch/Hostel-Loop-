#!/usr/bin/env node
/**
 * HOSTEL LOOP concurrent-user load test.
 *
 * Drives N authenticated staff sessions (default 120) through realistic mixed workflows
 * against a RUNNING server that uses the in-memory Sheets fake wrapped with Google-like latency
 * and Google's documented per-user quota (60 reads + 60 writes per minute — the real ceiling for
 * one service account). Never point this at a live operational spreadsheet.
 *
 *   node tests/load/run-load-test.mjs --base http://127.0.0.1:3100 --data .data-loadtest --minutes 3
 *
 * Workflows per role:
 *   warden                — intake room batches (4 students), later exact returns; 10% of
 *                           submissions are replayed with the same operation ID (network retry);
 *                           some VUs deliberately race on the SAME student (duplicate guard).
 *   security_gate_operator— photo upload + parcel registration, then counted batch to a warden, who carries it.
 *   parcel_room_operator  — accepts pending batches with the right count.
 *   everyone              — dashboard polling every ~30 s.
 * Afterwards the persisted spreadsheet snapshot is inspected for duplicates and lost records.
 */
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, v, i, a) => (v.startsWith("--") ? [...acc, [v.slice(2), a[i + 1]]] : acc), []));
const BASE = args.base ?? "http://127.0.0.1:3100";
const DATA = args.data ?? ".data-loadtest";
const MINUTES = Number(args.minutes ?? 3);
const OUT = args.out ?? "docs/load-test-results.json";
const creds = JSON.parse(readFileSync(path.join(DATA, "LOADTEST-CREDENTIALS.json"), "utf8"));
const VUS = Math.min(Number(args.vus ?? creds.staff.length), creds.staff.length);
const END = Date.now() + MINUTES * 60_000;

const lat = {}; // name -> ms[]
const outcomes = {}; // name -> {code: count}
const record = (name, ms, code) => {
  (lat[name] ??= []).push(ms);
  const o = (outcomes[name] ??= {});
  o[code] = (o[code] ?? 0) + 1;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const jitter = (a, b) => a + Math.random() * (b - a);
const opId = () => `op_${randomUUID().replace(/-/g, "")}`;

class Session {
  constructor(login) {
    this.login = login;
    this.cookie = "";
  }
  async req(name, method, url, body, isForm) {
    const t0 = Date.now();
    let res;
    try {
      res = await fetch(BASE + url, {
        method,
        headers: { cookie: this.cookie, origin: BASE, ...(isForm ? {} : body ? { "content-type": "application/json" } : {}) },
        body: isForm ? body : body ? JSON.stringify(body) : undefined,
      });
    } catch {
      record(name, Date.now() - t0, "NETWORK");
      return null;
    }
    const set = res.headers.get("set-cookie");
    if (set && set.startsWith("hl_session=")) this.cookie = set.split(";")[0];
    let json = null;
    try {
      json = await res.json();
    } catch {
      /* ignore */
    }
    record(name, Date.now() - t0, json?.ok ? (json.data?.status ?? "ok") : (json?.code ?? `HTTP_${res.status}`));
    return json;
  }
  login_() {
    return this.req("login", "POST", "/api/auth/login", { login_id: this.login, pin: creds.pin });
  }
  op(name, type, payload, id = opId()) {
    return this.req(name, "POST", "/api/ops", { operation_id: id, type, payload });
  }
  get(name, url) {
    return this.req(name, "GET", url);
  }
}

// A tiny valid JPEG-like photo is not enough (server decodes it), so build a real PNG.
function pngBuffer(seed) {
  // 200x200 solid PNG generated without dependencies (zlib stored block).
  const zlib = globalThis.process.getBuiltinModule("node:zlib");
  const w = 200, h = 200;
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y += 1) {
    raw[y * (w * 3 + 1)] = 0;
    for (let x = 0; x < w; x += 1) {
      const o = y * (w * 3 + 1) + 1 + x * 3;
      raw[o] = (x + seed) % 256; raw[o + 1] = (y * 2 + seed) % 256; raw[o + 2] = 120;
    }
  }
  const crc32 = (buf) => { let c, crc = 0xffffffff; for (const b of buf) { c = (crc ^ b) & 0xff; for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crc = (crc >>> 8) ^ c; } return (crc ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td)); return Buffer.concat([len, td, crc]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

let cycleId = "";
const expected = { intakeAccepted: 0, returnsAccepted: 0, parcelsRegistered: 0, batchesCarried: 0, batchesAccepted: 0, raceAttempts: 0 };

async function laundryVU(s, index) {
  const base = creds.studentBase + index * creds.studentsPerStaff;
  const myStudents = Array.from({ length: creds.studentsPerStaff }, (_, i) => String(base + i));
  const intaken = [];
  const recorded = new Set();
  let round = 0;
  while (Date.now() < END) {
    round += 1;
    const pending = myStudents.filter((m) => !recorded.has(m));
    if (pending.length >= 4) {
      const chunk = pending.slice(0, 4);
      const entries = chunk.map((m, i) => ({ entry_id: `e${i}`, member_id: m, count: 1 + ((Number(m) + round) % 9) }));
      const payload = { cycle_id: cycleId, floor_id: creds.floorId, room: `L${index}`, entries };
      const id = opId();
      const r = await s.op("laundry.intake", "laundry.intake.submitRoom", payload, id);
      if (r?.ok) {
        for (const a of r.data.result.accepted) recorded.add(a.member_id);
        for (const a of r.data.result.accepted) intaken.push({ m: a.member_id, c: entries.find((e) => e.member_id === a.member_id).count });
        if (r.data.status === "applied") expected.intakeAccepted += r.data.result.accepted.length;
        if (Math.random() < 0.1) await s.op("laundry.intake.replay", "laundry.intake.submitRoom", payload, id); // same op → must replay
      }
    } else if (intaken.length) {
      const batch = intaken.splice(0, 4);
      const entries = batch.map((x, i) => ({ entry_id: `r${i}`, member_id: x.m, count: x.c }));
      const r = await s.op("laundry.return", "laundry.return.submitRoom", { cycle_id: cycleId, floor_id: creds.floorId, room: `L${index}`, entries });
      if (r?.ok && r.data.status === "applied") expected.returnsAccepted += r.data.result.accepted.length;
      if (!intaken.length && pending.length === 0) break; // all my students done
    }
    // Race: two VUs try to record the same shared student; only one may succeed.
    if (index % 5 === 0 && round === 2) {
      expected.raceAttempts += 1;
      const r = await s.op("laundry.race", "laundry.intake.submitRoom", { cycle_id: cycleId, floor_id: creds.floorId, room: "RACE", entries: [{ entry_id: "x", member_id: String(creds.studentBase + 5), count: 2 }] });
      if (r?.ok && r.data.status === "applied") expected.intakeAccepted += r.data.result.accepted.length;
    }
    await sleep(jitter(3000, 8000));
  }
}

async function gateVU(s, index) {
  let seq = 0;
  while (Date.now() < END) {
    const registered = [];
    for (let k = 0; k < 2 && Date.now() < END; k += 1) {
      seq += 1;
      const key = opId();
      const form = new FormData();
      form.append("file", new Blob([pngBuffer(index * 31 + seq)], { type: "image/png" }), "p.png");
      form.append("client_key", key);
      const up = await s.req("photo.upload", "POST", "/api/photos", form, true);
      if (!up?.ok) continue;
      const member = String(creds.studentBase + ((index * 7 + seq) % (creds.staff.length * creds.studentsPerStaff)));
      const r = await s.op("parcel.register", "parcel.register", { member_id: member, photo_ref: up.data.ref, gate_location: "Security gate" }, key);
      if (r?.ok) {
        registered.push(r.data.result.parcel_id);
        expected.parcelsRegistered += 1;
      }
      await sleep(jitter(4000, 10000));
    }
    const carrier = registered.length ? (await s.get("read.transfers", "/api/data/transfers"))?.data?.carriers?.[index % 5]?.staff_id : null;
    if (carrier) await s.op("parcel.batch.create", "parcel.batch.create", { parcel_ids: registered, outgoing_count: registered.length, carrier_staff_id: carrier });
    await sleep(jitter(5000, 12000));
  }
}

/** The warden a batch was given to counts it at the gate and carries it. */
async function carryVU(s) {
  while (Date.now() < END) {
    const t = await s.get("read.transfers", "/api/data/transfers");
    for (const b of (t?.data?.batches ?? []).filter((x) => x.carrier_mine && x.status === "pending")) {
      const r = await s.op("parcel.batch.carry", "parcel.batch.carry", { batch_id: b.batch_id, count: b.parcel_ids?.length ?? b.outgoing_count });
      if (r?.ok && r.data.status === "applied" && r.data.result.status === "carried") expected.batchesCarried += 1;
    }
    await sleep(jitter(8000, 16000));
  }
}

async function roomVU(s) {
  while (Date.now() < END) {
    const t = await s.get("read.transfers", "/api/data/transfers");
    const batches = (t?.data?.batches ?? []).filter((b) => b.status === "carried");
    if (batches.length) {
      const b = batches[Math.floor(Math.random() * batches.length)];
      const r = await s.op("parcel.batch.accept", "parcel.batch.accept", { batch_id: b.batch_id, receiving_count: b.outgoing_count });
      if (r?.ok && r.data.status === "applied" && r.data.result.status === "accepted") expected.batchesAccepted += 1;
    }
    await sleep(jitter(5000, 12000));
  }
}

async function poller(s) {
  while (Date.now() < END) {
    await s.get("read.dashboard", "/api/data/dashboard");
    await sleep(jitter(25000, 35000));
  }
}

function pct(a, p) {
  if (!a.length) return 0;
  const s = [...a].sort((x, y) => x - y);
  return s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)];
}

async function main() {
  console.log(`HOSTEL LOOP load test → ${BASE} · ${VUS} virtual staff · ${MINUTES} min`);
  const admin = new Session("demo.central-super-admin");
  const demo = readFileSync(path.join(DATA, "DEMO-CREDENTIALS.txt"), "utf8");
  const adminPin = /demo\.central-super-admin\s+pin:\s+(\S+)/.exec(demo)?.[1];
  await admin.req("login", "POST", "/api/auth/login", { login_id: "demo.central-super-admin", pin: adminPin });
  const cyc = await admin.op("laundry.cycle.open", "laundry.cycle.open", { label: `Load test ${new Date().toISOString().slice(11, 16)}`, collection_date: new Date().toISOString().slice(0, 10) });
  cycleId = cyc?.data?.result?.cycle_id;
  if (!cycleId) throw new Error(`could not open cycle: ${JSON.stringify(cyc)}`);

  const sessions = creds.staff.slice(0, VUS).map((x) => ({ s: new Session(x.login), role: x.role }));
  const t0 = Date.now();
  await Promise.all(sessions.map(({ s }) => s.login_()));
  console.log(`logged in ${sessions.length} sessions in ${Date.now() - t0} ms`);
  const started = Date.now();
  await Promise.all(
    sessions.flatMap(({ s, role }, i) => [
      role === "warden" ? laundryVU(s, i) : role === "security_gate_operator" ? gateVU(s, i) : roomVU(s),
      ...(role === "warden" ? [carryVU(s)] : []),
      poller(s),
    ]),
  );
  const wall = (Date.now() - started) / 1000;
  await sleep(4000); // let the writer drain
  const sys = await admin.get("read.system", "/api/data/system");

  // ---- verify persisted state (the spreadsheet snapshot) -------------------------------
  const books = JSON.parse(readFileSync(path.join(DATA, "local-sheets.json"), "utf8"));
  const branch = books.find((b) => b.id === "local-branch-blr");
  const tab = (name) => {
    const t = branch.tabs.find((x) => x.title === name);
    const [header, ...rows] = t.grid;
    return rows.filter((r) => r.some((c) => c !== "" && c !== null)).map((r) => Object.fromEntries(header.map((h, i) => [h, r[i]])));
  };
  const intake = tab("LaundryIntake").filter((r) => r.cycle_id === cycleId && r.status === "active");
  const perMember = new Map();
  for (const r of intake) perMember.set(r.member_id, (perMember.get(r.member_id) ?? 0) + 1);
  const dupIntake = [...perMember.values()].filter((n) => n > 1).length;
  const returns = tab("LaundryReturns").filter((r) => r.cycle_id === cycleId);
  const retPerIntake = new Map();
  for (const r of returns) retPerIntake.set(r.intake_id, (retPerIntake.get(r.intake_id) ?? 0) + 1);
  const dupReturns = [...retPerIntake.values()].filter((n) => n > 1).length;
  const mismatchedReturns = returns.filter((r) => Number(intake.find((i) => i.intake_id === r.intake_id)?.count) !== Number(r.returned_count)).length;
  const parcels = tab("Parcels");
  const dupParcelIds = parcels.length - new Set(parcels.map((p) => p.parcel_id)).size;
  const receipts = tab("OperationReceipts");
  const dupReceipts = receipts.length - new Set(receipts.map((r) => r.operation_id)).size;
  const raceWinners = intake.filter((r) => r.member_id === String(creds.studentBase + 5)).length;

  const summary = {};
  let total = 0;
  let errors = 0;
  for (const [name, arr] of Object.entries(lat)) {
    const codes = outcomes[name];
    const n = arr.length;
    total += n;
    const errs = Object.entries(codes).filter(([c]) => !["ok", "applied", "replayed", "conflict"].includes(c)).reduce((a, [, v]) => a + v, 0);
    errors += errs;
    summary[name] = { requests: n, p50: pct(arr, 50), p95: pct(arr, 95), p99: pct(arr, 99), max: Math.max(...arr), outcomes: codes };
  }
  const result = {
    run_at: new Date().toISOString(),
    environment: "Local Node server (next start, production build) with in-memory Sheets fake + simulated Google latency and per-user quota (60 reads/min, 60 writes/min). NOT a live Google Sheets measurement.",
    virtual_staff: VUS,
    duration_seconds: Math.round(wall),
    total_requests: total,
    error_responses: errors,
    endpoints: summary,
    expected,
    integrity: {
      persisted_intake_rows: intake.length,
      server_reported_intake_accepted: expected.intakeAccepted,
      lost_intake_rows: expected.intakeAccepted - intake.length,
      duplicate_intake_per_member: dupIntake,
      persisted_returns: returns.length,
      server_reported_returns_accepted: expected.returnsAccepted,
      duplicate_returns: dupReturns,
      returns_not_matching_intake: mismatchedReturns,
      persisted_parcels: parcels.length,
      server_reported_parcels: expected.parcelsRegistered,
      duplicate_parcel_ids: dupParcelIds,
      duplicate_receipts: dupReceipts,
      race_attempts_on_one_student: expected.raceAttempts,
      race_winners_recorded: raceWinners,
    },
    sheets_api: sys?.data ? { reads: sys.data.sheets.reads, writes: sys.data.sheets.writes, quota429: sys.data.sheets.quota429, uncertainWrites: sys.data.sheets.uncertainWrites, p50_ms: sys.data.sheets.p50, p95_ms: sys.data.sheets.p95, p99_ms: sys.data.sheets.p99, localThrottleWaitMs: sys.data.sheets.localThrottleWaitMs } : null,
    writers: sys?.data?.writers?.map((w) => ({ name: w.name, commits: w.commits, jobsCommitted: w.jobsCommitted, jobsRejected: w.jobsRejected, maxBatch: w.maxBatch, maxQueueDepth: w.maxQueueDepth, waitP95_ms: w.waitP95 })),
  };
  writeFileSync(OUT, JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result, null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
