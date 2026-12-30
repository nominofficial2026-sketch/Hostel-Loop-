import { AppError } from "../errors";
import { columnLetter, tabRange, type RawCell, type SheetRequest, type SheetsApi } from "../sheets/api";
import type { SheetsExecutor } from "../sheets/executor";
import { META_KEYS, MIGRATIONS, SCHEMA_VERSION, SYSTEM_META, tabsFor, type TabDef, type WorkbookKind } from "../sheets/schema";

export type Rec = Record<string, RawCell>;

interface Row {
  rowNumber: number;
  rec: Rec;
}

class Table {
  readonly rows = new Map<string, Row>();
  readonly order: string[] = [];
  /** Highest spreadsheet row that holds data (header = row 1). */
  lastRow = 1;
  constructor(readonly def: TabDef) {}
}

interface OpenOptions {
  provision: boolean;
  /** Expected SystemMeta.branch_id for branch workbooks (branch mapping validation). */
  branchId?: string;
  /** Service-account email; when set during provisioning every tab is protected to it. */
  protectEditor?: string;
}

/**
 * One Google Sheets workbook loaded into memory.
 *
 * The in-memory tables are a read model rebuilt from Sheets on start and on every refresh.
 * They are updated only after Google confirms a commit, so they never contain unconfirmed
 * data. Sheets stays the single source of truth.
 */
export class WorkbookStore {
  private tables = new Map<string, Table>();
  loadedAt = 0;
  stale = false;
  protected_ = false;
  /** Set when this start-up migrated the workbook (for SchemaVersions logging). */
  migratedFrom = "";

  private constructor(
    readonly api: SheetsApi,
    readonly exec: SheetsExecutor,
    readonly workbookId: string,
    readonly kind: WorkbookKind,
    private readonly options: OpenOptions,
  ) {}

  get defs(): readonly TabDef[] {
    return tabsFor(this.kind);
  }

  def(tab: string): TabDef {
    const d = this.defs.find((t) => t.name === tab);
    if (!d) throw new AppError(500, "SCHEMA_UNKNOWN_TAB", `Tab ${tab} is not part of the ${this.kind} schema.`);
    return d;
  }

  static async open(api: SheetsApi, exec: SheetsExecutor, workbookId: string, kind: WorkbookKind, options: OpenOptions): Promise<WorkbookStore> {
    if (!/^[A-Za-z0-9_-]{5,120}$/.test(workbookId)) {
      throw new AppError(503, "WORKBOOK_ID_INVALID", `The configured ${kind} workbook ID is not a valid spreadsheet ID.`);
    }
    const store = new WorkbookStore(api, exec, workbookId, kind, options);
    await store.ensureStructure();
    await store.reload();
    return store;
  }

  /** Validates tabs, headers and SystemMeta; provisions an empty workbook when allowed. */
  private async ensureStructure(): Promise<void> {
    const meta = await this.exec.read(() => this.api.getSpreadsheet(this.workbookId));
    const titles = new Set(meta.tabs.map((t) => t.title));

    // 1. Stored schema version (if the workbook was provisioned before) → apply additive migrations.
    let storedVersion = "";
    if (titles.has(SYSTEM_META)) {
      const metaRows = await this.exec.read(() => this.api.batchGetValues(this.workbookId, [tabRange(SYSTEM_META, "A2:B20")]));
      const kv = new Map((metaRows[0]?.values ?? []).map((r) => [String(r[0] ?? ""), String(r[1] ?? "")]));
      storedVersion = kv.get("schema_version") ?? "";
      if (storedVersion) {
        if (kv.get("workbook_kind") !== this.kind) throw new AppError(503, "SHEETS_WRONG_WORKBOOK", `Workbook ${this.workbookId} is a ${kv.get("workbook_kind")} workbook, not ${this.kind}.`);
        if (this.kind === "branch" && this.options.branchId && kv.get("branch_id") !== this.options.branchId) {
          throw new AppError(503, "SHEETS_BRANCH_MISMATCH", `Workbook ${this.workbookId} belongs to branch ${kv.get("branch_id")}, not ${this.options.branchId}. Nothing was written.`);
        }
      }
    }
    while (storedVersion && storedVersion !== SCHEMA_VERSION) {
      const step = MIGRATIONS[storedVersion]?.find((m) => m.kind === this.kind);
      if (!step) throw new AppError(503, "SHEETS_SCHEMA_VERSION", `Workbook schema is ${storedVersion}; this build needs ${SCHEMA_VERSION} and has no migration path.`);
      if (!this.options.provision) throw new AppError(503, "SHEETS_MIGRATION_REQUIRED", `Workbook ${this.workbookId} needs migration ${storedVersion} → ${step.to}.`);
      const tabs = Object.keys(step.addColumns);
      if (tabs.length) {
        const heads = await this.exec.read(() => this.api.batchGetValues(this.workbookId, tabs.map((tb) => tabRange(tb, "A1:ZZ1"))));
        const writes: Array<{ range: string; values: RawCell[][] }> = [];
        tabs.forEach((tb, i) => {
          const def = this.def(tb);
          const added = step.addColumns[tb];
          const before = def.columns.filter((c) => !added.includes(c));
          const row = (heads[i]?.values?.[0] ?? []).map((c) => String(c ?? ""));
          const alreadyDone = def.columns.every((c, ci) => row[ci] === c);
          if (alreadyDone) return;
          if (row.length !== before.length || !before.every((c, ci) => row[ci] === c)) {
            throw new AppError(503, "SHEETS_SCHEMA_MISMATCH", `Tab ${tb} does not match schema ${storedVersion}; migration stopped. No data was written.`);
          }
          writes.push({ range: tabRange(tb, `${columnLetter(before.length)}1`), values: [added] });
        });
        if (writes.length) await this.exec.write(() => this.api.batchUpdateValues(this.workbookId, writes));
      }
      const newTabs = step.addTabs.filter((tb) => !titles.has(tb));
      if (newTabs.length) {
        await this.exec.write(() => this.api.batchUpdate(this.workbookId, newTabs.map((tb) => ({ addSheet: { title: tb } }))));
        await this.exec.write(() => this.api.batchUpdateValues(this.workbookId, newTabs.map((tb) => ({ range: tabRange(tb, "A1"), values: [[...this.def(tb).columns]] }))));
        newTabs.forEach((tb) => titles.add(tb));
      }
      await this.exec.write(() => this.api.batchUpdateValues(this.workbookId, [{ range: tabRange(SYSTEM_META, "A2:B2"), values: [["schema_version", step.to]] }]));
      this.migratedFrom ||= storedVersion; // where the whole upgrade started, not its last step
      storedVersion = step.to;
    }

    // 2. Missing tabs and empty headers (fresh workbook) → provision; mismatched headers → refuse.
    const missing = this.defs.filter((d) => !titles.has(d.name));
    if (missing.length > 0) {
      if (!this.options.provision) throw new AppError(503, "SHEETS_SCHEMA_MISMATCH", `Workbook ${this.workbookId} is missing tabs: ${missing.map((m) => m.name).join(", ")}.`);
      await this.exec.write(() => this.api.batchUpdate(this.workbookId, missing.map((d) => ({ addSheet: { title: d.name } }))));
    }
    const headers = await this.exec.read(() => this.api.batchGetValues(this.workbookId, this.defs.map((d) => tabRange(d.name, `A1:${columnLetter(d.columns.length + 4)}1`))));
    const problems: string[] = [];
    const toWrite: Array<{ range: string; values: RawCell[][] }> = [];
    this.defs.forEach((d, i) => {
      const row = headers[i]?.values?.[0] ?? [];
      const isEmpty = !row.some((c) => String(c ?? "").trim() !== "");
      if (isEmpty) {
        if (this.options.provision) toWrite.push({ range: tabRange(d.name, "A1"), values: [[...d.columns]] });
        else problems.push(`${d.name} has no header row`);
        return;
      }
      const same = row.length === d.columns.length && d.columns.every((c, ci) => String(row[ci] ?? "") === c);
      if (!same) problems.push(`${d.name} columns differ from schema ${SCHEMA_VERSION}`);
    });
    if (problems.length) throw new AppError(503, "SHEETS_SCHEMA_MISMATCH", `Workbook ${this.workbookId} failed validation: ${problems.join("; ")}. No data was written.`);
    if (toWrite.length) await this.exec.write(() => this.api.batchUpdateValues(this.workbookId, toWrite));

    // 3. Fresh workbook: write SystemMeta (schema version, kind, branch mapping, lease rows).
    if (!storedVersion) {
      if (!this.options.provision) throw new AppError(503, "SHEETS_SCHEMA_MISMATCH", "Workbook has no schema version.");
      const rows: RawCell[][] = META_KEYS.map((k) => [k, k === "schema_version" ? SCHEMA_VERSION : k === "workbook_kind" ? this.kind : k === "branch_id" ? this.options.branchId ?? "" : k === "lease_token" ? 0 : ""]);
      await this.exec.write(() => this.api.batchUpdateValues(this.workbookId, [{ range: tabRange(SYSTEM_META, "A2"), values: rows }]));
    }

    if (this.options.provision && this.options.protectEditor && this.api.kind === "google") {
      const unprotected = (await this.exec.read(() => this.api.getSpreadsheet(this.workbookId))).tabs.filter((t) => !t.protected && this.defs.some((d) => d.name === t.title));
      if (unprotected.length) {
        await this.exec.write(() =>
          this.api.batchUpdate(this.workbookId, unprotected.map((t) => ({ protectSheet: { sheet: t.title, description: "HOSTEL LOOP database tab — edit only through the app", editors: [this.options.protectEditor!] } }))),
        );
      }
      this.protected_ = true;
    }
  }

  /** Re-reads every tab in ONE batchGet and rebuilds the read model. */
  async reload(): Promise<void> {
    const ranges = this.defs.map((d) => tabRange(d.name, `A1:${columnLetter(d.columns.length - 1)}`));
    const results = await this.exec.read(() => this.api.batchGetValues(this.workbookId, ranges));
    const next = new Map<string, Table>();
    this.defs.forEach((d, i) => {
      const table = new Table(d);
      const values = results[i]?.values ?? [];
      const header = values[0] ?? [];
      if (!d.columns.every((c, ci) => String(header[ci] ?? "") === c)) {
        throw new AppError(503, "SHEETS_SCHEMA_MISMATCH", `Tab ${d.name} headers changed in workbook ${this.workbookId}. Writes are stopped until it is fixed.`);
      }
      table.lastRow = Math.max(1, values.length);
      for (let r = 1; r < values.length; r += 1) {
        const row = values[r] ?? [];
        if (!row.some((c) => c !== null && c !== "")) continue;
        const rec: Rec = {};
        d.columns.forEach((c, ci) => {
          rec[c] = row[ci] ?? "";
        });
        const id = String(rec[d.id] ?? "");
        if (!id) continue;
        if (!table.rows.has(id)) table.order.push(id);
        table.rows.set(id, { rowNumber: r + 1, rec });
      }
      next.set(d.name, table);
    });
    this.tables = next;
    this.loadedAt = Date.now();
    this.stale = false;
  }

  private table(tab: string): Table {
    const t = this.tables.get(tab);
    if (!t) throw new AppError(500, "SCHEMA_UNKNOWN_TAB", `Tab ${tab} is not loaded.`);
    return t;
  }

  get(tab: string, id: string): Rec | undefined {
    return this.table(tab).rows.get(id)?.rec;
  }

  rowNumber(tab: string, id: string): number | undefined {
    return this.table(tab).rows.get(id)?.rowNumber;
  }

  /** Committed records in insertion order. Treat as read-only. */
  all(tab: string): Rec[] {
    const t = this.table(tab);
    return t.order.map((id) => t.rows.get(id)!.rec);
  }

  count(tab: string): number {
    return this.table(tab).rows.size;
  }

  cellEstimate(): number {
    let cells = 0;
    for (const t of this.tables.values()) cells += t.lastRow * t.def.columns.length;
    return cells;
  }

  /** Builds the single batchUpdate for a transaction's staged changes. */
  buildCommit(tx: Tx): SheetRequest[] {
    const requests: SheetRequest[] = [];
    for (const [tab, staged] of tx.stagedEntries()) {
      const def = this.def(tab);
      const toRow = (rec: Rec) => def.columns.map((c) => (rec[c] === undefined || rec[c] === null ? "" : rec[c]));
      const appended: RawCell[][] = [];
      for (const id of tx.newOrder(tab)) appended.push(toRow(staged.get(id)!.rec));
      for (const [id, s] of staged) {
        if (s.isNew) continue;
        const rowNumber = this.rowNumber(tab, id);
        if (!rowNumber || rowNumber < 2) throw new AppError(500, "STORE_ROW_UNKNOWN", `Row for ${tab}/${id} is unknown; refresh required.`);
        requests.push({ updateCells: { sheet: tab, startRowIndex: rowNumber - 1, startColumnIndex: 0, rows: [toRow(s.rec)] } });
      }
      if (appended.length) requests.push({ appendCells: { sheet: tab, rows: appended } });
    }
    return requests;
  }

  /** Applies a confirmed transaction to the read model. Called only after Google confirms. */
  applyCommitted(tx: Tx): void {
    for (const [tab, staged] of tx.stagedEntries()) {
      const t = this.table(tab);
      for (const id of tx.newOrder(tab)) {
        t.lastRow += 1;
        t.rows.set(id, { rowNumber: t.lastRow, rec: staged.get(id)!.rec });
        t.order.push(id);
      }
      for (const [id, s] of staged) {
        if (s.isNew) continue;
        const row = t.rows.get(id);
        if (row) row.rec = s.rec;
      }
    }
  }

  /** Raw grid of one tab (archive/export). */
  async readRaw(tab: string): Promise<RawCell[][]> {
    const d = this.def(tab);
    const res = await this.exec.read(() => this.api.batchGetValues(this.workbookId, [tabRange(tab, `A1:${columnLetter(d.columns.length - 1)}`)]));
    return res[0]?.values ?? [];
  }
}

interface Staged {
  rec: Rec;
  isNew: boolean;
}

/**
 * A write transaction over one workbook. Reads see committed data plus this transaction's
 * staged changes. Nothing reaches Google until the writer commits the whole group.
 */
export class Tx {
  private staged = new Map<string, Map<string, Staged>>();
  private added = new Map<string, string[]>();

  constructor(readonly store: WorkbookStore) {}

  stagedEntries(): IterableIterator<[string, Map<string, Staged>]> {
    return this.staged.entries();
  }

  newOrder(tab: string): string[] {
    return this.added.get(tab) ?? [];
  }

  get isEmpty(): boolean {
    return this.staged.size === 0;
  }

  /** Any id inserted by this transaction (used to verify an uncertain commit). */
  firstInserted(): { tab: string; id: string } | null {
    for (const [tab, ids] of this.added) if (ids.length) return { tab, id: ids[0] };
    return null;
  }

  get(tab: string, id: string): Rec | undefined {
    return this.staged.get(tab)?.get(id)?.rec ?? this.store.get(tab, id);
  }

  all(tab: string): Rec[] {
    const staged = this.staged.get(tab);
    const base = this.store.all(tab);
    if (!staged) return base;
    const out = base.map((r) => staged.get(String(r[this.store.def(tab).id]))?.rec ?? r);
    for (const id of this.newOrder(tab)) out.push(staged.get(id)!.rec);
    return out;
  }

  find(tab: string, pred: (r: Rec) => boolean): Rec | undefined {
    return this.all(tab).find(pred);
  }

  filter(tab: string, pred: (r: Rec) => boolean): Rec[] {
    return this.all(tab).filter(pred);
  }

  insert(tab: string, rec: Rec): Rec {
    const def = this.store.def(tab);
    const id = String(rec[def.id] ?? "");
    if (!id) throw new AppError(500, "STORE_MISSING_ID", `Record for ${tab} has no ${def.id}.`);
    if (this.get(tab, id)) throw new AppError(409, "DUPLICATE_RECORD", `${tab} record ${id} already exists.`);
    const full: Rec = {};
    for (const c of def.columns) full[c] = rec[c] ?? "";
    if (def.columns.includes("version") && !full.version) full.version = 1;
    let m = this.staged.get(tab);
    if (!m) this.staged.set(tab, (m = new Map()));
    m.set(id, { rec: full, isNew: true });
    this.added.set(tab, [...this.newOrder(tab), id]);
    return full;
  }

  update(tab: string, id: string, patch: Rec, expectedVersion?: number): Rec {
    const def = this.store.def(tab);
    if (def.mode === "append_only") throw new AppError(500, "STORE_APPEND_ONLY", `${tab} is append-only; history is never edited.`);
    const base = this.get(tab, id);
    if (!base) throw new AppError(404, "NOT_FOUND", `${tab} record ${id} was not found.`);
    const currentVersion = Number(base.version ?? 0) || 0;
    if (expectedVersion !== undefined && expectedVersion !== currentVersion) {
      throw new AppError(409, "VERSION_CONFLICT", "This record changed since you opened it. Reload and check again.", { details: { currentVersion } });
    }
    const next: Rec = { ...base, ...patch };
    if (def.columns.includes("version")) next.version = currentVersion + 1;
    let m = this.staged.get(tab);
    if (!m) this.staged.set(tab, (m = new Map()));
    const wasNew = m.get(id)?.isNew ?? false;
    m.set(id, { rec: next, isNew: wasNew });
    return next;
  }

  savepoint(): { staged: Map<string, Map<string, Staged>>; added: Map<string, string[]> } {
    const staged = new Map<string, Map<string, Staged>>();
    for (const [k, v] of this.staged) staged.set(k, new Map(v));
    return { staged, added: new Map([...this.added].map(([k, v]) => [k, [...v]])) };
  }

  rollback(sp: { staged: Map<string, Map<string, Staged>>; added: Map<string, string[]> }): void {
    this.staged = sp.staged;
    this.added = sp.added;
  }
}
