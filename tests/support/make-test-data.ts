import { existsSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";
import { createRuntime } from "@/lib/server/runtime";
import { MemorySheetsApi } from "@/lib/server/sheets/memory-api";
import { testConfig } from "../helpers/harness";
import { fillWithTestData } from "./test-data";

it("fills a throwaway folder with made-up data", async () => {
  const dir = path.resolve(process.env.HL_TEST_DATA_DIR ?? ".data-test");
  expect(existsSync(path.join(dir, "local-sheets.json")), `${dir} already holds records; choose an empty folder`).toBe(false);
  const api = new MemorySheetsApi(path.join(dir, "local-sheets.json"));
  api.createBook("local-central", "central");
  api.createBook("local-credentials", "credentials");
  api.createBook("local-branch-blr", "branch");
  const runtime = await createRuntime({ api, config: testConfig({ localDataDir: dir, centralWorkbookId: "local-central" }) });
  await fillWithTestData(runtime, Number(process.env.HL_TEST_LOAD_STAFF ?? 0));
  await runtime.lease.release();
  await new Promise((r) => setTimeout(r, 1500)); // the file is written shortly after the last save
  expect(existsSync(path.join(dir, "local-sheets.json"))).toBe(true);
});
