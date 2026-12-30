import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { readFileSync } from "node:fs";

/**
 * Browser smoke + accessibility checks against a local-mode server (synthetic demo data).
 * Requires: npx playwright install chromium; server started with HL_STORAGE=local.
 * Credentials are read from the git-ignored seed file, never hard-coded.
 */
const creds = (role: string) => {
  const line = readFileSync(".data/DEMO-CREDENTIALS.txt", "utf8").split("\n").find((l) => l.startsWith(role));
  const m = /login:\s+(\S+)\s+password:\s+(\S+)/.exec(line ?? "");
  if (!m) throw new Error(`no demo credentials for ${role}`);
  return { login: m[1], password: m[2] };
};

async function signIn(page: import("@playwright/test").Page, role: string) {
  const c = creds(role);
  await page.goto("/sign-in");
  await page.getByLabel("Staff ID").fill(c.login);
  await page.getByLabel("Password", { exact: true }).fill(c.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL("**/dashboard");
  const english = page.getByRole("button", { name: "English" });
  if (await english.isVisible().catch(() => false)) await english.click();
}

test("sign-in page has no serious accessibility violations", async ({ page }) => {
  await page.goto("/sign-in");
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
  expect(results.violations.filter((v) => v.impact === "serious" || v.impact === "critical")).toEqual([]);
});

test("laundry operator sees only laundry tools; admin pages are refused", async ({ page }) => {
  await signIn(page, "laundry_operator");
  const nav = page.getByRole("navigation", { name: "Main" });
  await expect(nav.getByRole("link", { name: "Laundry" })).toBeVisible();
  await expect(nav.getByRole("link", { name: "Parcels" })).toHaveCount(0);
  await expect(nav.getByRole("link", { name: "Staff and Permissions" })).toHaveCount(0);
  const res = await page.goto("/admin/staff");
  expect(res?.status()).toBe(404);
});

test("gate operator cannot call a laundry operation (server-side check)", async ({ page }) => {
  await signIn(page, "security_gate_operator");
  const status = await page.evaluate(async () => (await fetch("/api/ops", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ operation_id: "op_e2e_forbidden_01", type: "laundry.cycle.close", payload: { cycle_id: "cyc_x" } }) })).status);
  expect(status).toBe(403);
});
