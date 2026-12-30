import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { drive as driveClient } from "@googleapis/drive";
import { googleAuth } from "../google-auth";
import { zonedTimeToUtc } from "@/lib/shared/time";
import { AppError } from "../errors";
import { newId, sha256 } from "../ids";
import { ARCHIVABLE } from "../sheets/schema";
import type { RawCell } from "../sheets/api";
import type { OpContext, OpHandler } from "../ops/types";

function csvCell(value: RawCell): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  // Formula-injection guard for spreadsheet programs opening the export.
  const text = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function toCsv(rows: RawCell[][]): string {
  return rows.map((r) => r.map(csvCell).join(",")).join("\r\n");
}

async function saveArchive(ctx: OpContext, name: string, content: string): Promise<{ ref: string; readBack: () => Promise<string> }> {
  const config = ctx.runtime.config;
  if (config.storage === "google") {
    if (!config.driveArchiveFolderId) throw new AppError(503, "ARCHIVE_FOLDER_MISSING", "HL_DRIVE_ARCHIVE_FOLDER_ID is not configured.", { retryable: false });
    const auth = googleAuth(config.google!, ["https://www.googleapis.com/auth/drive"]);
    const drive = driveClient({ version: "v3", auth });
    const res = await drive.files.create({ requestBody: { name, mimeType: "text/csv", parents: [config.driveArchiveFolderId] }, media: { mimeType: "text/csv", body: Readable.from(Buffer.from(content, "utf8")) }, fields: "id", supportsAllDrives: true });
    const id = res.data.id;
    if (!id) throw new AppError(503, "ARCHIVE_UPLOAD", "The archive file could not be saved to Drive.");
    return {
      ref: `drive:${id}`,
      readBack: async () => Buffer.from((await drive.files.get({ fileId: id, alt: "media", supportsAllDrives: true }, { responseType: "arraybuffer" })).data as ArrayBuffer).toString("utf8"),
    };
  }
  const dir = path.join(config.localDataDir, "archives");
  await mkdir(dir, { recursive: true });
  const file = path.join(dir, name);
  await writeFile(file, content, { mode: 0o600 });
  return { ref: `local:${name}`, readBack: () => readFile(file, "utf8") };
}

interface Prepared {
  tabs: Array<{ tab: string; rows: number; checksum: string; ref: string }>;
  periodEnd: string;
}

/**
 * Verified archive export (decision: ~1 year retention, archive rather than delete):
 *  1. select eligible append-only rows older than the cut-off date,
 *  2. write them to a private CSV (Drive archive folder or local folder),
 *  3. read the file back and verify row count, every record ID and the SHA-256 checksum,
 *  4. record the verified archive in ArchiveManifest.
 * Source rows are NOT removed: the transition that would remove rows from the live workbook
 * needs an approved policy (decision register) and is deliberately not automated.
 */
export const archiveExport: OpHandler<{ before_date: string; tabs: string[] }, Prepared> = {
  scope: "branch",
  permission: ["archive.run"],
  async prepare(ctx, p) {
    const [y, m, d] = p.before_date.split("-").map(Number);
    const cutoff = zonedTimeToUtc(y, m, d, 0, 0, ctx.timeZone);
    if (cutoff > Date.now() - 30 * 86400000) throw new AppError(422, "VALIDATION_ERROR", "Only records older than 30 days can be archived.", { retryable: false });
    const handle = await ctx.runtime.branch(ctx.branchId);
    const out: Prepared["tabs"] = [];
    for (const tab of p.tabs) {
      const timeColumn = ARCHIVABLE[tab];
      if (!timeColumn) throw new AppError(422, "VALIDATION_ERROR", `${tab} cannot be archived.`, { retryable: false });
      const grid = await handle.store.readRaw(tab);
      const header = grid[0] ?? [];
      const timeIdx = header.indexOf(timeColumn);
      const eligible = grid.slice(1).filter((r) => Date.parse(String(r[timeIdx] ?? "")) < cutoff);
      if (!eligible.length) continue;
      const csv = toCsv([header, ...eligible]);
      const checksum = sha256(csv);
      const saved = await saveArchive(ctx, `${ctx.branchCode}_${tab}_before_${p.before_date}_${newId("arc")}.csv`, csv);
      const back = await saved.readBack();
      if (sha256(back) !== checksum) throw new AppError(500, "ARCHIVE_VERIFY_FAILED", `${tab}: archive file did not read back identically. Nothing was recorded.`);
      const backRows = back.split("\r\n").length - 1;
      if (backRows !== eligible.length) throw new AppError(500, "ARCHIVE_VERIFY_FAILED", `${tab}: row count differs after read-back.`);
      for (const r of eligible) if (!back.includes(String(r[0]))) throw new AppError(500, "ARCHIVE_VERIFY_FAILED", `${tab}: record ${r[0]} missing after read-back.`);
      out.push({ tab, rows: eligible.length, checksum, ref: saved.ref });
    }
    return { tabs: out, periodEnd: p.before_date };
  },
  run(ctx, tx, _p, fx, prep) {
    const ids: string[] = [];
    for (const t of prep.tabs) {
      const id = newId("arc");
      ids.push(id);
      tx.insert("ArchiveManifest", { archive_id: id, tab: t.tab, period_end: prep.periodEnd, row_count: t.rows, checksum_sha256: t.checksum, file_ref: t.ref, verified_at: ctx.nowIso, created_by: ctx.actor.staffId, created_at: ctx.nowIso, status: "verified_export", note: "Source rows retained; removal transition awaits an approved policy." });
    }
    fx.audit("archive.exported", "ArchiveManifest", ids.join(","), null, prep.tabs);
    return { archives: prep.tabs, archive_ids: ids };
  },
};
