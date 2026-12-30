import { expect, test, type Page } from "@playwright/test";
import { pinProblems } from "../../lib/shared/pin";
import { op, shot } from "./helpers";

/**
 * The real first day: a server that knows nothing. Set-up through the screens, floors, student
 * list, staff, first entries. Needs a server on an EMPTY data folder; say so with E2E_EMPTY=1.
 */
test.describe.configure({ mode: "serial" });
test.skip(({ isMobile }) => !!isMobile || process.env.E2E_EMPTY !== "1", "Runs once, on an empty server (E2E_EMPTY=1).");

const PAGES = ["/dashboard", "/laundry", "/laundry/cycles", "/laundry/lost", "/parcels", "/parcels?tab=collect", "/parcels/notice", "/transfers", "/pending", "/my-work", "/search", "/activity", "/account", "/admin/students", "/admin/staff", "/admin/settings", "/admin/reports", "/admin/audit", "/m/home", "/m/laundry", "/m/parcels", "/m/collect", "/m/register", "/m/profile"];
const MADE_UP = /\bdemo\b|sample data|lorem|undefined|\bNaN\b|\[object|Invalid Date/i;

const post = (page: Page, url: string, body: unknown) =>
  page.evaluate(async ([u, b]) => {
    const r = await fetch(u as string, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) });
    const j = await r.json();
    return { status: r.status, body: j.data ?? j };
  }, [url, body] as const);

/** Opens every page and fails on a crash, a server error, a console error or invented content. */
async function visitAll(page: Page, who: string) {
  const problems: string[] = [];
  let at = "";
  page.on("pageerror", (e) => problems.push(`${who} ${at}: ${e.message.slice(0, 160)}`));
  page.on("console", (m) => m.type() === "error" && !/status of 40[34]/.test(m.text()) && problems.push(`${who} ${at}: ${m.text().slice(0, 160)}`));
  page.on("response", (r) => r.status() >= 500 && problems.push(`${who} ${at}: ${r.status()} ${r.url()}`));
  for (at of PAGES) {
    await page.goto(at, { waitUntil: "networkidle" });
    const text = await page.locator("body").innerText();
    const found = MADE_UP.exec(text);
    if (found) problems.push(`${who} ${at}: shows "${found[0]}"`);
    if (/something went wrong/i.test(text)) problems.push(`${who} ${at}: error page`);
  }
  expect(problems).toEqual([]);
}

const pin = () => String(Math.floor(Math.random() * 1e6)).padStart(6, "0");
let admin: { login_id: string; pin: string };

async function login(page: Page, login_id: string, code: string) {
  await page.goto("/sign-in");
  expect((await post(page, "/api/auth/login", { login_id, pin: code })).status).toBe(200);
}

test("set-up through the screens creates the administrator and nothing else", async ({ page }) => {
  await page.goto("/sign-in");
  const body = (p: string) => ({ branch_code: "BLR", branch_name: "Test Hostel", timezone: "Asia/Kolkata", login_id: "first.admin", display_name: "First Admin", pin: p });
  expect((await post(page, "/api/setup", body("482915"))).status, "refused before Start is pressed").toBe(403);

  // Google cannot be reached from a test, so its answers are played here; the rest is the real server.
  let step: string | null = null;
  const file = (uri: string) => ({ name: "client_secret_1.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify({ web: { client_id: "123-abc.apps.googleusercontent.com", client_secret: "not-a-real-secret", redirect_uris: [uri] } })) });
  await page.route("**/api/setup", async (route) => {
    if (route.request().method() !== "GET" || !step) return route.fallback();
    const real = await (await route.fetch()).json();
    if (real.data.adminExists) step = "test";
    await route.fulfill({ json: { ok: true, data: { ...real.data, step, google: { clientId: "x", email: "office@example.org", connected: true } } } });
  });
  await page.route("**/api/setup/google-app", (r) => { step = "connect"; return r.fulfill({ json: { ok: true, data: {} } }); });
  await page.route("**/api/setup/storage", (r) => { step = "admin"; return r.fulfill({ json: { ok: true, data: {} } }); });
  await page.context().route("https://console.cloud.google.com/**", (r) => r.fulfill({ body: "google" }));
  const title = (t: string) => expect(page.getByRole("heading", { name: t, level: 2 })).toBeVisible();
  const press = (name: string) => page.getByRole("button", { name, exact: true }).click();
  const google = async (name = "Open Google") => {
    const tab = page.context().waitForEvent("page");
    await press(name);
    await (await tab).close();
    await press("I did it");
  };

  await page.goto("/");
  await title("Let's get started");
  await shot(page, "setup-1-start");
  await page.getByRole("link", { name: "Start" }).click();
  await title("Make a place in Google");
  await expect(page).toHaveURL(/localhost:\d+\/setup$/);
  await google();
  await title("Turn on Google Drive");
  await google();
  await page.reload(); // the wizard remembers the card
  await title("Turn on Google Sheets");
  await google();
  await page.getByRole("button", { name: /ends with @gmail.com/ }).click();
  await title("Name the app");
  await google();
  await title("Keep it switched on");
  await google();
  await title("Make the key");
  await shot(page, "setup-2-key");
  await google("Copy and open Google");
  await page.setInputFiles('input[type="file"]', file("http://localhost:1/wrong"));
  await expect(page.getByText("The address was not pasted into this key")).toBeVisible();
  await page.setInputFiles('input[type="file"]', file(`${new URL(page.url()).origin}/api/setup/google/callback`));
  await title("Sign in with Google");
  step = "storage";
  await page.reload();
  await title("Make my files");
  await press("Make my files");

  await title("What is your name?");
  await page.getByLabel("Your name").fill("First Admin");
  await press("Continue");
  await expect(page.getByLabel("Letters, numbers and dots")).toHaveValue("first.admin");
  await press("Continue");
  await title("Choose a secret PIN");
  await page.keyboard.type("123456");
  await expect(page.getByText("Do not use digits in order")).toBeVisible();
  let code = pin();
  while (pinProblems(code, { loginId: "first.admin" }).length) code = pin();
  admin = { login_id: "first.admin", pin: code };
  await page.waitForTimeout(500);
  await page.keyboard.type(code);
  await title("Type it once more");
  await page.waitForTimeout(500);
  await page.keyboard.type(code);
  await title("Name of the hostel");
  await page.getByLabel("Hostel name").fill("Test Hostel");
  await expect(page.getByLabel("Short code")).toHaveValue("TES");
  await press("Continue");
  await title("Are these times right?");
  await shot(page, "setup-3-times");
  await press("Yes, finish");
  await title("It is ready");
  await shot(page, "setup-4-ready");
  expect((await post(page, "/api/setup", body(admin.pin))).status, "set-up works once").toBe(409);
  await page.unrouteAll({ behavior: "ignoreErrors" });

  await login(page, admin.login_id, admin.pin);
  await op(page, "staff.language", { language: "en" });
  const get = (v: string) => page.evaluate(async (x) => ((await (await fetch(`/api/data/${x}`)).json()) as { data: unknown }).data, v);
  const ctx = (await get("laundry-context")) as { cycles: unknown[]; floors: unknown[] };
  expect([ctx.cycles.length, ctx.floors.length]).toEqual([0, 0]);
  const people = (await get("staff")) as unknown;
  expect(JSON.stringify(people).match(/"login_id"/g)?.length).toBe(1);
  expect(JSON.stringify(await get("students")), "no students").not.toContain("member_id");
});

test("every page works while there is no data at all", async ({ page }) => {
  await login(page, admin.login_id, admin.pin);
  await visitAll(page, "admin");
  await page.goto("/dashboard");
  await page.waitForTimeout(1500);
  await shot(page, "first-1-empty", true);
});

test("floors, student list, staff, and the first real entries", async ({ page, browser }) => {
  await login(page, admin.login_id, admin.pin);
  const me = await page.evaluate(async () => ((await (await fetch("/api/auth/me")).json()) as { data: { branch: { id: string } } }).data);
  expect((await op(page, "floor.upsert", { label: "Ground", sort_order: 1 })).status).toBe(200);

  const rows = [
    { member_id: "AG0137", display_name: "ರಾಮ ಕೃಷ್ಣ", room: "101", floor: "Ground", status: "active" },
    { member_id: "ag0138", display_name: "Anand Rao", room: "101", floor: "Ground", status: "active" },
    { member_id: "", display_name: "No Number", room: "101", floor: "Ground", status: "active" },
  ];
  const plan = await post(page, "/api/students/preview", { rows });
  expect(plan.status).toBe(200);
  const hash = (plan.body as { hash: string }).hash;
  const done = await op(page, "student.import.commit", { file_name: "list.csv", preview_hash: hash, rows });
  expect(done.status, JSON.stringify(done.body)).toBe(200);

  const staff = async (login_id: string, display_name: string, role: string) => {
    const r = await op(page, "staff.upsert", { login_id, display_name, branch_id: me.branch.id, role, status: "active" });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const temp = /"temporary_pin":"(\d{6})"/.exec(JSON.stringify(r.body))?.[1] ?? "";
    expect(temp).toMatch(/^\d{6}$/);
    const p = await (await browser.newContext()).newPage();
    await login(p, login_id, temp);
    // The temporary PIN opens nothing until the person has chosen their own.
    expect((await op(p, "laundry.intake.submitRoom", {})).status).toBeGreaterThanOrEqual(400);
    let changed = 0;
    for (let i = 0; i < 8 && changed !== 200; i++) changed = (await op(p, "staff.changePin", { current_pin: temp, new_pin: pin() })).status;
    expect(changed).toBe(200);
    await op(p, "staff.language", { language: "en" });
    return p;
  };
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
  expect((await op(page, "laundry.cycle.open", { label: "Round 1", collection_date: today })).status).toBe(200);
  const warden = await staff("w.one", "Warden One", "warden");
  const guard = await staff("g.one", "Guard One", "security_gate_operator");

  const ctx = await warden.evaluate(async () => ((await (await fetch("/api/data/laundry-context")).json()) as { data: { cycles: { cycle_id: string }[]; floors: { floor_id: string }[] } }).data);
  const entry = (count: number) => ({ cycle_id: ctx.cycles[0].cycle_id, floor_id: ctx.floors[0].floor_id, room: "101", entries: [{ entry_id: "e1", member_id: "AG0137", count }] });
  expect((await op(warden, "laundry.intake.submitRoom", entry(6))).status).toBe(200);
  expect((await op(warden, "laundry.return.submitRoom", entry(6))).status).toBe(200);

  await Promise.all([visitAll(warden, "warden"), visitAll(guard, "guard"), visitAll(page, "admin")]);
  await page.goto("/dashboard");
  await expect(page.getByText("Are the records right?")).toBeVisible();
  await page.waitForTimeout(1500);
  await shot(page, "first-3-day-one", true);
});
