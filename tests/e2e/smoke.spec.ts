import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { signIn } from "./helpers";

/**
 * Browser smoke + accessibility checks against a local-mode server with made-up data (`npm run test:data`).
 * Requires: npx playwright install chromium; server started with HL_STORAGE=local.
 * Credentials are read from the throwaway data folder, never hard-coded.
 */
test("sign-in page has no serious accessibility violations", async ({ page }) => {
  await page.goto("/sign-in");
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
  expect(results.violations.filter((v) => v.impact === "serious" || v.impact === "critical")).toEqual([]);
});

test("laundry operator sees only laundry tools; admin pages are refused", async ({ page }) => {
  await signIn(page, "laundry_operator");
  await page.goto("/dashboard");
  const nav = page.getByRole("navigation", { name: "Main" });
  await expect(nav.getByRole("link", { name: "Laundry" })).toBeVisible();
  await expect(nav.getByRole("link", { name: "Parcels" })).toHaveCount(0);
  await expect(nav.getByRole("link", { name: "Staff and Permissions" })).toHaveCount(0);
  // The loading screen is streamed first, so the status is 200: check what is shown and what the data API says.
  await page.goto("/admin/staff");
  await expect(page.getByText("This page does not exist, or your role does not include it.")).toBeVisible();
  for (const view of ["staff", "audit"]) {
    expect(await page.evaluate(async (v) => (await fetch(`/api/data/${v}`)).status, view), view).toBe(403);
  }
});

test("gate operator cannot call a laundry operation (server-side check)", async ({ page }) => {
  await signIn(page, "security_gate_operator");
  await page.goto("/dashboard");
  const status = await page.evaluate(async () => (await fetch("/api/ops", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ operation_id: "op_e2e_forbidden_01", type: "laundry.cycle.close", payload: { cycle_id: "cyc_x" } }) })).status);
  expect(status).toBe(403);
});
