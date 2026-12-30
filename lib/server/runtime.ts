import "server-only";
import path from "node:path";
import { getConfig, type ServerConfig } from "./config";
import { AppError } from "./errors";
import { GoogleSheetsApi, type SheetsApi } from "./sheets/api";
import { MemorySheetsApi, QuotaSimulatingSheetsApi } from "./sheets/memory-api";
import { SheetsExecutor } from "./sheets/executor";
import { WorkbookStore } from "./db/store";
import { StoreWriter } from "./db/writer";
import { WriterLease } from "./db/lease";
import { createPhotoStore, type PhotoStore } from "./photos";
import { googleIdentity } from "./google-auth";

interface BranchHandle {
  branchId: string;
  store: WorkbookStore;
  writer: StoreWriter;
}

export interface Runtime {
  config: ServerConfig;
  api: SheetsApi;
  exec: SheetsExecutor;
  lease: WriterLease;
  central: WorkbookStore;
  centralWriter: StoreWriter;
  credentials: WorkbookStore;
  credentialsWriter: StoreWriter;
  photos: PhotoStore;
  startedAt: number;
  branch(branchId: string): Promise<BranchHandle>;
  loadedBranches(): BranchHandle[];
}

const g = globalThis as unknown as { __hlRuntime?: Promise<Runtime> };

/** Process-wide singleton (survives Next.js dev hot reloads). */
export function getRuntime(): Promise<Runtime> {
  if (!g.__hlRuntime) {
    g.__hlRuntime = createRuntime().catch((error) => {
      g.__hlRuntime = undefined;
      console.error("[hostel-loop] startup failed:", error instanceof Error ? `${(error as { code?: string }).code ?? ""} ${error.message}` : error);
      throw error;
    });
  }
  return g.__hlRuntime;
}

/**
 * Rebuild after setup changes where data lives (Google connected, spreadsheets created, go live):
 * the old runtime gives up its writer lease first so the new one can take over at once.
 */
export async function restartRuntime(): Promise<Runtime> {
  const old = g.__hlRuntime;
  g.__hlRuntime = undefined;
  if (old) {
    try {
      await (await old).lease.release();
    } catch {
      /* the old runtime never finished starting; nothing to release */
    }
  }
  return getRuntime();
}

export async function createRuntime(overrides: { api?: SheetsApi; config?: ServerConfig } = {}): Promise<Runtime> {
  const config = overrides.config ?? getConfig();
  let api: SheetsApi;
  // Direct handle on the local fake (even when wrapped by the quota simulator) so that local
  // branch workbooks can be created the way an administrator would create them in Drive.
  let mem: MemorySheetsApi | null = null;
  if (overrides.api) {
    api = overrides.api;
    if (overrides.api instanceof MemorySheetsApi) mem = overrides.api;
  } else if (config.storage === "google") api = new GoogleSheetsApi(config.google!);
  else {
    mem = new MemorySheetsApi(path.join(config.localDataDir, "local-sheets.json"));
    mem.createBook(config.centralWorkbookId, "HOSTEL LOOP — Central (local development)");
    mem.createBook("local-credentials", "HOSTEL LOOP — Credentials (local development)");
    api = mem;
  }
  if (config.simulateLatencyMs > 0 || config.simulateQuota) {
    api = new QuotaSimulatingSheetsApi(api, { latencyMs: config.simulateLatencyMs, readsPerMinute: config.simulateQuota ? 60 : 1e9, writesPerMinute: config.simulateQuota ? 60 : 1e9 });
  }

  const exec = new SheetsExecutor({ readPerMinute: config.quota.readPerMinute, writePerMinute: config.quota.writePerMinute });
  const protectEditor = googleIdentity(config.google);
  const central = await WorkbookStore.open(api, exec, config.centralWorkbookId, "central", { provision: true, protectEditor });
  const credentialsId = config.storage === "google" ? config.credentialsWorkbookId : "local-credentials";
  if (!credentialsId) throw new AppError(500, "CONFIG_INVALID", "HL_CREDENTIALS_WORKBOOK_ID is required with Google storage.");
  const credentials = await WorkbookStore.open(api, exec, credentialsId, "credentials", { provision: true, protectEditor });

  const lease = new WriterLease(api, exec, config.centralWorkbookId, config.instanceId);
  await lease.acquire();
  lease.start();

  const writerOptions = { intervalMs: config.commitIntervalMs, refreshMs: config.refreshSeconds * 1000 };
  const centralWriter = new StoreWriter(central, lease, writerOptions);
  const credentialsWriter = new StoreWriter(credentials, lease, writerOptions);

  const branches = new Map<string, Promise<BranchHandle>>();
  const loaded: BranchHandle[] = [];

  const runtime: Runtime = {
    config,
    api,
    exec,
    lease,
    central,
    centralWriter,
    credentials,
    credentialsWriter,
    photos: createPhotoStore(config),
    startedAt: Date.now(),
    loadedBranches: () => [...loaded],
    branch(branchId: string) {
      let p = branches.get(branchId);
      if (!p) {
        p = (async () => {
          const row = central.get("Branches", branchId);
          if (!row || row.status !== "active") throw new AppError(404, "BRANCH_NOT_FOUND", "This branch is not configured or is inactive.");
          const workbookId = String(row.workbook_id ?? "");
          if (!workbookId) throw new AppError(503, "BRANCH_WORKBOOK_MISSING", "This branch has no operational workbook configured yet.");
          if (mem && !mem.hasBook(workbookId)) mem.createBook(workbookId, `HOSTEL LOOP — ${row.branch_name}`);
          const store = await WorkbookStore.open(api, exec, workbookId, "branch", { provision: true, branchId, protectEditor });
          const handle = { branchId, store, writer: new StoreWriter(store, lease, writerOptions) };
          loaded.push(handle);
          return handle;
        })().catch((error) => {
          branches.delete(branchId);
          throw error;
        });
        branches.set(branchId, p);
      }
      return p;
    },
  };

  if (config.seedDemo) {
    try {
      const { seedDemoData } = await import("./seed");
      await seedDemoData(runtime);
    } catch (error) {
      // A half-started runtime must not keep renewing the writer lease (it would block the retry).
      await lease.release();
      throw error;
    }
  }
  if (!overrides.api) {
    const { startHousekeeping } = await import("./scheduler");
    startHousekeeping(runtime);
    // Until the first administrator exists, print the one-time setup link in the server console.
    if (central.count("Staff") === 0 && config.installMode !== "live") {
      const { announceSetup } = await import("./setup");
      announceSetup();
    }
  }
  return runtime;
}
