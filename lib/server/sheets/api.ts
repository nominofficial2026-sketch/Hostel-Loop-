import { sheets as sheetsClient, type sheets_v4 } from "@googleapis/sheets";
import { googleAuth, type GoogleCredentials } from "../google-auth";

/** A literal cell value. Strings are always written as literal strings, never as formulas. */
export type RawCell = string | number | boolean | null;

export type SheetRequest =
  | { addSheet: { title: string } }
  | { updateCells: { sheet: string; startRowIndex: number; startColumnIndex?: number; rows: RawCell[][] } }
  | { appendCells: { sheet: string; rows: RawCell[][] } }
  /** Protects a whole tab so only the listed editors (the service account) can change it. */
  | { protectSheet: { sheet: string; description: string; editors: string[] } };

export interface SpreadsheetMeta {
  spreadsheetId: string;
  title: string;
  tabs: Array<{ sheetId: number; title: string; protected?: boolean }>;
}

export interface ValueRangeResult {
  range: string;
  values: RawCell[][];
}

/**
 * Minimal transport-agnostic Google Sheets API. Production uses GoogleSheetsApi; local
 * development and tests use MemorySheetsApi which mirrors the same semantics.
 */
export interface SheetsApi {
  readonly kind: "google" | "memory";
  getSpreadsheet(spreadsheetId: string): Promise<SpreadsheetMeta>;
  /** Applies all requests in ONE spreadsheets.batchUpdate call (one quota unit, applied together). */
  batchUpdate(spreadsheetId: string, requests: SheetRequest[]): Promise<void>;
  batchGetValues(spreadsheetId: string, ranges: string[]): Promise<ValueRangeResult[]>;
  batchUpdateValues(spreadsheetId: string, data: Array<{ range: string; values: RawCell[][] }>): Promise<void>;
}

export class SheetsApiError extends Error {
  readonly status: number;
  readonly retryAfterMs?: number;
  constructor(status: number, message: string, options?: { retryAfterMs?: number }) {
    super(message);
    this.name = "SheetsApiError";
    this.status = status;
    this.retryAfterMs = options?.retryAfterMs;
  }
  /** 429 and 5xx are transient; network failures use status 0. */
  get retryable(): boolean {
    return this.status === 0 || this.status === 408 || this.status === 429 || this.status >= 500;
  }
}

export function tabRange(tab: string, a1: string): string {
  return `'${tab.replace(/'/g, "''")}'!${a1}`;
}

export function columnLetter(index: number): string {
  let n = index + 1;
  let out = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

function toCellData(value: RawCell): sheets_v4.Schema$CellData {
  if (value === null || value === undefined || value === "") return { userEnteredValue: { stringValue: "" } };
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return { userEnteredValue: { stringValue: String(value) } };
    return { userEnteredValue: { numberValue: value } };
  }
  if (typeof value === "boolean") return { userEnteredValue: { boolValue: value } };
  // stringValue is literal; formulaValue is never used (formula-injection guard).
  return { userEnteredValue: { stringValue: String(value) } };
}

function fromApiCell(value: unknown): RawCell {
  if (value === null || value === undefined) return null;
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return value;
  return String(value);
}

/** Production transport: the real Google Sheets REST API (robot key or "Sign in with Google"). */
export class GoogleSheetsApi implements SheetsApi {
  readonly kind = "google" as const;
  private readonly client: sheets_v4.Sheets;
  private readonly tabIds = new Map<string, Map<string, number>>();

  constructor(creds: GoogleCredentials) {
    const auth = googleAuth(creds, ["https://www.googleapis.com/auth/spreadsheets"]);
    this.client = sheetsClient({ version: "v4", auth, timeout: 60_000 });
  }

  private wrap(action: string, error: unknown): SheetsApiError {
    if (error instanceof SheetsApiError) return error;
    const e = error as { code?: number | string; status?: number; response?: { status?: number; headers?: Record<string, string> }; message?: string };
    const numeric = Number(e?.status ?? e?.response?.status ?? e?.code ?? 0);
    const message = String(e?.message ?? "Google Sheets request failed").slice(0, 240);
    if (Number.isFinite(numeric) && numeric >= 400 && numeric < 600) {
      const retryAfter = e?.response?.headers?.["retry-after"];
      const retryAfterMs = retryAfter && /^\d+$/.test(retryAfter) ? Number(retryAfter) * 1000 : undefined;
      return new SheetsApiError(numeric, `${action} failed (HTTP ${numeric}): ${message}`, { retryAfterMs });
    }
    return new SheetsApiError(0, `${action} failed (network): ${message}`);
  }

  private async run<T>(action: string, fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (error) {
      throw this.wrap(action, error);
    }
  }

  private async sheetIdMap(spreadsheetId: string, refresh = false): Promise<Map<string, number>> {
    if (!refresh) {
      const cached = this.tabIds.get(spreadsheetId);
      if (cached) return cached;
    }
    const meta = await this.getSpreadsheet(spreadsheetId);
    return new Map(meta.tabs.map((t) => [t.title, t.sheetId]));
  }

  async getSpreadsheet(spreadsheetId: string): Promise<SpreadsheetMeta> {
    const response = await this.run("getSpreadsheet", () =>
      this.client.spreadsheets.get({ spreadsheetId, fields: "spreadsheetId,properties(title),sheets(properties(sheetId,title),protectedRanges(protectedRangeId))" }),
    );
    const tabs = (response.data.sheets ?? [])
      .map((s) => ({ sheetId: s.properties?.sheetId, title: s.properties?.title, protected: (s.protectedRanges ?? []).length > 0 }))
      .filter((s): s is { sheetId: number; title: string; protected: boolean } => typeof s.sheetId === "number" && typeof s.title === "string");
    this.tabIds.set(spreadsheetId, new Map(tabs.map((t) => [t.title, t.sheetId])));
    return { spreadsheetId: response.data.spreadsheetId ?? spreadsheetId, title: response.data.properties?.title ?? "", tabs };
  }

  async batchUpdate(spreadsheetId: string, requests: SheetRequest[]): Promise<void> {
    if (requests.length === 0) return;
    const ids = await this.sheetIdMap(spreadsheetId);
    const need = (sheet: string): number => {
      const id = ids.get(sheet);
      if (id === undefined) throw new SheetsApiError(400, `Unknown tab ${sheet}`);
      return id;
    };
    const apiRequests: sheets_v4.Schema$Request[] = requests.map((req): sheets_v4.Schema$Request => {
      if ("addSheet" in req) return { addSheet: { properties: { title: req.addSheet.title } } };
      if ("protectSheet" in req) {
        return {
          addProtectedRange: {
            protectedRange: {
              range: { sheetId: need(req.protectSheet.sheet) },
              description: req.protectSheet.description,
              warningOnly: false,
              editors: { users: req.protectSheet.editors },
            },
          },
        };
      }
      if ("appendCells" in req) {
        return { appendCells: { sheetId: need(req.appendCells.sheet), rows: req.appendCells.rows.map((row) => ({ values: row.map(toCellData) })), fields: "userEnteredValue" } };
      }
      const { sheet, startRowIndex, startColumnIndex = 0, rows } = req.updateCells;
      const sheetId = need(sheet);
      const width = Math.max(1, ...rows.map((r) => r.length));
      return {
        updateCells: {
          range: { sheetId, startRowIndex, endRowIndex: startRowIndex + rows.length, startColumnIndex, endColumnIndex: startColumnIndex + width },
          rows: rows.map((row) => ({ values: row.map(toCellData) })),
          fields: "userEnteredValue",
        },
      };
    });
    await this.run("batchUpdate", () => this.client.spreadsheets.batchUpdate({ spreadsheetId, requestBody: { requests: apiRequests } }));
    if (requests.some((r) => "addSheet" in r)) await this.sheetIdMap(spreadsheetId, true);
  }

  async batchGetValues(spreadsheetId: string, ranges: string[]): Promise<ValueRangeResult[]> {
    if (ranges.length === 0) return [];
    const response = await this.run("batchGetValues", () =>
      this.client.spreadsheets.values.batchGet({ spreadsheetId, ranges, majorDimension: "ROWS", valueRenderOption: "UNFORMATTED_VALUE" }),
    );
    return ranges.map((range, index) => {
      const vr = response.data.valueRanges?.[index];
      return { range: vr?.range ?? range, values: (vr?.values ?? []).map((row) => (row as unknown[]).map(fromApiCell)) };
    });
  }

  async batchUpdateValues(spreadsheetId: string, data: Array<{ range: string; values: RawCell[][] }>): Promise<void> {
    if (data.length === 0) return;
    await this.run("batchUpdateValues", () =>
      this.client.spreadsheets.values.batchUpdate({
        spreadsheetId,
        requestBody: { valueInputOption: "RAW", data: data.map((d) => ({ range: d.range, majorDimension: "ROWS", values: d.values.map((row) => row.map((c) => (c === null ? "" : c))) })) },
      }),
    );
  }
}
