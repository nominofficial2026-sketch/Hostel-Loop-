import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { SheetsApiError, type RawCell, type SheetRequest, type SheetsApi, type SpreadsheetMeta, type ValueRangeResult } from "./api";

/**
 * In-memory Google Sheets fake. It mirrors the semantics the app relies on:
 *  - literal cell values only,
 *  - a batchUpdate is validated first and then applied as a whole (or not at all),
 *  - value reads omit trailing empty cells and rows,
 *  - transient failures and lost responses can be injected for tests.
 * With `persistFile`, the grid is snapshotted to disk after every mutation so local
 * development survives restarts. It is NOT a production database and is never used in
 * production (config refuses HL_STORAGE=local there).
 */

interface FakeTab {
  sheetId: number;
  title: string;
  grid: RawCell[][];
  protected: boolean;
}

interface FakeBook {
  spreadsheetId: string;
  title: string;
  tabs: Map<string, FakeTab>;
}

interface InjectedFailure {
  status?: number;
  afterApply?: boolean;
  retryAfterMs?: number;
  method?: string;
}

function parseCol(letters: string): number {
  let n = 0;
  for (const ch of letters.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

function parseA1(range: string): { sheet: string; startRow: number; startCol: number; endRow?: number; endCol?: number } {
  const bang = range.lastIndexOf("!");
  if (bang < 0) throw new SheetsApiError(400, `Invalid range ${range}`);
  let sheet = range.slice(0, bang).trim();
  if (sheet.startsWith("'") && sheet.endsWith("'")) sheet = sheet.slice(1, -1).replace(/''/g, "'");
  const [a, b] = range.slice(bang + 1).replace(/\$/g, "").split(":");
  const cell = (part: string) => {
    const m = /^([A-Za-z]+)?(\d+)?$/.exec(part);
    if (!m) throw new SheetsApiError(400, `Invalid A1 ${range}`);
    return { col: m[1] ? parseCol(m[1]) : undefined, row: m[2] ? Number(m[2]) - 1 : undefined };
  };
  const s = cell(a ?? "");
  const e = b ? cell(b) : s;
  return { sheet, startRow: s.row ?? 0, startCol: s.col ?? 0, endRow: b ? e.row : s.row, endCol: b ? e.col : s.col };
}

const empty = (c: RawCell | undefined) => c === null || c === undefined || c === "";

export class MemorySheetsApi implements SheetsApi {
  readonly kind = "memory" as const;
  private books = new Map<string, FakeBook>();
  private failures: InjectedFailure[] = [];
  private nextSheetId = 1;
  private persistTimer: NodeJS.Timeout | null = null;
  readonly calls: Array<{ method: string; spreadsheetId: string; at: number }> = [];

  constructor(private readonly persistFile?: string) {
    if (persistFile && existsSync(persistFile)) {
      const raw = JSON.parse(readFileSync(persistFile, "utf8")) as Array<{ id: string; title: string; tabs: Array<{ title: string; sheetId: number; grid: RawCell[][]; protected?: boolean }> }>;
      for (const b of raw) {
        const book: FakeBook = { spreadsheetId: b.id, title: b.title, tabs: new Map() };
        for (const t of b.tabs) {
          book.tabs.set(t.title, { sheetId: t.sheetId, title: t.title, grid: t.grid, protected: !!t.protected });
          this.nextSheetId = Math.max(this.nextSheetId, t.sheetId + 1);
        }
        this.books.set(b.id, book);
      }
    }
  }

  /** Creates an empty spreadsheet (what an administrator does in Google Drive before sharing it). */
  createBook(spreadsheetId: string, title: string): void {
    if (!this.books.has(spreadsheetId)) {
      this.books.set(spreadsheetId, { spreadsheetId, title, tabs: new Map([["Sheet1", { sheetId: this.nextSheetId++, title: "Sheet1", grid: [], protected: false }]]) });
      this.schedulePersist();
    }
  }

  hasBook(spreadsheetId: string): boolean {
    return this.books.has(spreadsheetId);
  }

  failNext(failure: InjectedFailure | number): void {
    this.failures.push(typeof failure === "number" ? { status: failure } : failure);
  }

  private takeFailure(method: string, phase: "pre" | "post"): InjectedFailure | undefined {
    const idx = this.failures.findIndex((f) => (!f.method || f.method === method) && (phase === "post" ? !!f.afterApply : !f.afterApply));
    if (idx < 0) return undefined;
    return this.failures.splice(idx, 1)[0];
  }

  private pre(method: string, spreadsheetId: string): void {
    this.calls.push({ method, spreadsheetId, at: Date.now() });
    const f = this.takeFailure(method, "pre");
    if (f) throw new SheetsApiError(f.status ?? 503, `Injected ${method} failure`, { retryAfterMs: f.retryAfterMs });
  }

  private post(method: string): void {
    const f = this.takeFailure(method, "post");
    if (f) throw new SheetsApiError(f.status ?? 0, `Injected lost response after ${method}`);
  }

  private book(id: string): FakeBook {
    const b = this.books.get(id);
    if (!b) throw new SheetsApiError(404, `Spreadsheet ${id} not found`);
    return b;
  }

  private trim(grid: RawCell[][]): RawCell[][] {
    const rows = grid.map((row) => {
      let last = row.length - 1;
      while (last >= 0 && empty(row[last])) last -= 1;
      return row.slice(0, last + 1);
    });
    let lastRow = rows.length - 1;
    while (lastRow >= 0 && rows[lastRow].length === 0) lastRow -= 1;
    return rows.slice(0, lastRow + 1);
  }

  private write(tab: FakeTab, startRow: number, startCol: number, rows: RawCell[][]): void {
    rows.forEach((r, i) => {
      const target = startRow + i;
      while (tab.grid.length <= target) tab.grid.push([]);
      const row = tab.grid[target];
      r.forEach((cell, j) => {
        row[startCol + j] = cell ?? "";
      });
    });
  }

  private schedulePersist(): void {
    if (!this.persistFile || this.persistTimer) return;
    this.persistTimer = setTimeout(() => {
      this.persistTimer = null;
      this.flush();
    }, 150);
  }

  /** Writes the snapshot atomically (temp file + rename). */
  flush(): void {
    if (!this.persistFile) return;
    mkdirSync(path.dirname(this.persistFile), { recursive: true });
    const data = [...this.books.values()].map((b) => ({ id: b.spreadsheetId, title: b.title, tabs: [...b.tabs.values()].map((t) => ({ title: t.title, sheetId: t.sheetId, grid: this.trim(t.grid), protected: t.protected })) }));
    const tmp = `${this.persistFile}.tmp`;
    writeFileSync(tmp, JSON.stringify(data), { mode: 0o600 });
    renameSync(tmp, this.persistFile);
  }

  async getSpreadsheet(spreadsheetId: string): Promise<SpreadsheetMeta> {
    this.pre("getSpreadsheet", spreadsheetId);
    const b = this.book(spreadsheetId);
    return { spreadsheetId, title: b.title, tabs: [...b.tabs.values()].map((t) => ({ sheetId: t.sheetId, title: t.title, protected: t.protected })) };
  }

  async batchUpdate(spreadsheetId: string, requests: SheetRequest[]): Promise<void> {
    this.pre("batchUpdate", spreadsheetId);
    const b = this.book(spreadsheetId);
    const adding = new Set<string>();
    for (const req of requests) {
      if ("addSheet" in req) {
        if (b.tabs.has(req.addSheet.title) || adding.has(req.addSheet.title)) throw new SheetsApiError(400, `Tab ${req.addSheet.title} already exists`);
        adding.add(req.addSheet.title);
      } else {
        const sheet = "appendCells" in req ? req.appendCells.sheet : "updateCells" in req ? req.updateCells.sheet : req.protectSheet.sheet;
        if (!b.tabs.has(sheet) && !adding.has(sheet)) throw new SheetsApiError(400, `Unknown tab ${sheet}`);
      }
    }
    for (const req of requests) {
      if ("addSheet" in req) b.tabs.set(req.addSheet.title, { sheetId: this.nextSheetId++, title: req.addSheet.title, grid: [], protected: false });
      else if ("protectSheet" in req) b.tabs.get(req.protectSheet.sheet)!.protected = true;
      else if ("appendCells" in req) {
        const tab = b.tabs.get(req.appendCells.sheet)!;
        this.write(tab, this.trim(tab.grid).length, 0, req.appendCells.rows);
      } else {
        const tab = b.tabs.get(req.updateCells.sheet)!;
        this.write(tab, req.updateCells.startRowIndex, req.updateCells.startColumnIndex ?? 0, req.updateCells.rows);
      }
    }
    this.schedulePersist();
    this.post("batchUpdate");
  }

  async batchGetValues(spreadsheetId: string, ranges: string[]): Promise<ValueRangeResult[]> {
    this.pre("batchGetValues", spreadsheetId);
    const b = this.book(spreadsheetId);
    const out = ranges.map((range) => {
      const p = parseA1(range);
      const tab = b.tabs.get(p.sheet);
      if (!tab) throw new SheetsApiError(400, `Unknown tab ${p.sheet}`);
      const rows: RawCell[][] = [];
      const endRow = p.endRow ?? tab.grid.length - 1;
      for (let r = p.startRow; r <= endRow && r < tab.grid.length; r += 1) {
        const row = tab.grid[r] ?? [];
        rows.push(row.slice(p.startCol, p.endCol === undefined ? undefined : p.endCol + 1).map((c) => (c === undefined ? "" : c)));
      }
      return { range, values: this.trim(rows) };
    });
    this.post("batchGetValues");
    return out;
  }

  async batchUpdateValues(spreadsheetId: string, data: Array<{ range: string; values: RawCell[][] }>): Promise<void> {
    this.pre("batchUpdateValues", spreadsheetId);
    const b = this.book(spreadsheetId);
    for (const d of data) if (!b.tabs.has(parseA1(d.range).sheet)) throw new SheetsApiError(400, `Unknown tab in ${d.range}`);
    for (const d of data) {
      const p = parseA1(d.range);
      this.write(b.tabs.get(p.sheet)!, p.startRow, p.startCol, d.values);
    }
    this.schedulePersist();
    this.post("batchUpdateValues");
  }

  // ---- test helpers -------------------------------------------------------------------
  dumpRows(spreadsheetId: string, tab: string): RawCell[][] {
    return this.trim(this.book(spreadsheetId).tabs.get(tab)?.grid ?? []).map((r) => [...r]);
  }

  setCell(spreadsheetId: string, tab: string, row: number, col: number, value: RawCell): void {
    this.write(this.book(spreadsheetId).tabs.get(tab)!, row, col, [[value]]);
  }
}

/**
 * Wraps a SheetsApi with simulated Google latency and the documented per-minute quotas
 * (60 per user, 300 per project). Used by the load test so quota pressure is exercised
 * without touching a live spreadsheet. A rejected request returns HTTP 429 like Google.
 */
export class QuotaSimulatingSheetsApi implements SheetsApi {
  readonly kind = "memory" as const;
  private reads: number[] = [];
  private writes: number[] = [];
  readonly stats = { reads: 0, writes: 0, rejected429: 0 };

  constructor(
    private readonly inner: SheetsApi,
    private readonly options: { latencyMs: number; readsPerMinute: number; writesPerMinute: number },
  ) {}

  private async gate(kind: "read" | "write"): Promise<void> {
    const now = Date.now();
    const bucket = kind === "read" ? this.reads : this.writes;
    while (bucket.length && now - bucket[0] > 60_000) bucket.shift();
    const limit = kind === "read" ? this.options.readsPerMinute : this.options.writesPerMinute;
    if (bucket.length >= limit) {
      this.stats.rejected429 += 1;
      throw new SheetsApiError(429, `Simulated quota exceeded (${kind})`, { retryAfterMs: 1000 });
    }
    bucket.push(now);
    if (kind === "read") this.stats.reads += 1;
    else this.stats.writes += 1;
    const jitter = this.options.latencyMs * (0.6 + Math.random() * 0.8);
    await new Promise((r) => setTimeout(r, jitter));
  }

  async getSpreadsheet(id: string) {
    await this.gate("read");
    return this.inner.getSpreadsheet(id);
  }
  async batchUpdate(id: string, requests: SheetRequest[]) {
    await this.gate("write");
    return this.inner.batchUpdate(id, requests);
  }
  async batchGetValues(id: string, ranges: string[]) {
    await this.gate("read");
    return this.inner.batchGetValues(id, ranges);
  }
  async batchUpdateValues(id: string, data: Array<{ range: string; values: RawCell[][] }>) {
    await this.gate("write");
    return this.inner.batchUpdateValues(id, data);
  }
}
