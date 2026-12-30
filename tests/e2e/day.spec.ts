import { expect, test, type Page } from "@playwright/test";
import { as, op, registerParcel, shot } from "./helpers";

/**
 * One hostel day, through the real screens: guard → warden → parcel room → student, and the
 * warden recording laundry out and back. Runs on made-up data from `npm run test:data` (E2E_DATA_DIR), never on real records.
 */
test.describe.configure({ mode: "serial" });
test.skip(({ isMobile }) => !!isMobile, "The day is run once; phone screens are checked inside it.");
const type = async (page: Page, n: number) => {
  for (const d of String(n)) await page.getByRole("button", { name: d, exact: true }).last().click();
};
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- read-only test helper over many views
const data = (page: Page, view: string) => page.evaluate(async (v) => ((await (await fetch(`/api/data/${v}`)).json()) as { data: any }).data, view);

test("parcels: sealed batches from gate to student", async ({ browser }) => {
  const admin = await as(browser, "branch_admin");
  await op(admin, "settings.update", { values: { parcel_transfer_cutoff: "23:59", parcel_collection_start: "00:00", parcel_collection_end: "23:59" } });

  const guard = await as(browser, "security_gate_operator");
  const codes = [await registerParcel(guard, "AG0101"), await registerParcel(guard, "AG0102")];
  await guard.goto("/transfers");
  const n = (await data(guard, "transfers")).atGate.length as number;
  await shot(guard, "guard-1-tiles");
  await guard.getByRole("button", { name: /Give to warden/ }).click();
  await shot(guard, "guard-2-pick");
  await guard.getByRole("button", { name: /Next/ }).click();
  await guard.getByRole("button", { name: /Demo Warden/ }).click();
  await shot(guard, "guard-3-who");
  await guard.getByRole("button", { name: /Next/ }).click();
  // A parcel comes in while the guard is counting: it must not join this batch.
  const late = await registerParcel(guard, "AG0103");
  await type(guard, n);
  await shot(guard, "guard-4-count");
  await guard.getByRole("button", { name: "Give to warden" }).last().click();
  await expect(guard.getByText("New parcels go in the next batch")).toBeVisible();
  const after = await data(guard, "transfers");
  expect(after.atGate.map((p: { parcel_id: string }) => p.parcel_id)).toEqual([late]);
  await shot(guard, "guard-5-next-batch");

  const warden = await as(browser, "warden", { width: 390, height: 844 });
  await warden.goto("/transfers");
  await shot(warden, "warden-1-called");
  await warden.getByRole("button", { name: /^Count/ }).first().click();
  await type(warden, n + 1);
  await warden.getByRole("button", { name: "I have them" }).click();
  await expect(warden.getByText(/different from the guard/)).toBeVisible();
  await shot(warden, "warden-2-mismatch");
  await type(warden, n);
  await warden.getByRole("button", { name: "I have them" }).click();
  await expect(warden.getByText("Take them to the parcel room")).toBeVisible();
  await warden.getByRole("button", { name: /Receive from gate/ }).click();
  await warden.getByRole("button", { name: /^Count/ }).first().click();
  await type(warden, n);
  await warden.getByRole("button", { name: /confirm/i }).click();
  await expect.poll(async () => (await data(warden, "transfers")).batches.length).toBe(0);

  const room = await as(browser, "parcel_room_operator");
  await room.goto("/dashboard");
  await expect(room.getByText("Ready to collect").first()).toBeVisible();
  await expect(room.getByText("Missing clothes")).toHaveCount(0); // parcels only
  await shot(room, "room-1-dashboard", true);
  await room.goto("/parcels/notice");
  await expect(room.getByText(codes[0])).toBeVisible();
  await room.emulateMedia({ media: "print" });
  await shot(room, "room-2-notice-print", true);
  await room.emulateMedia({ media: "screen" });
  await room.goto("/parcels?tab=collect");
  await room.locator("#cm").fill("AG0101");
  await room.keyboard.press("Enter");
  await room.getByRole("button", { name: new RegExp(codes[0]) }).click();
  await shot(room, "room-3-collect");
  expect((await op(room, "parcel.collect", { member_id: "AG0101", parcel_ids: [codes[0]] })).status).toBe(200);
});

test("laundry: warden records, checks twice, saves what is missing", async ({ browser }) => {
  const warden = await as(browser, "warden");
  const ctx = await data(warden, "laundry-context");
  const cycle = ctx.cycles[0].cycle_id;
  const floor = ctx.floors[0];
  // Clothes can be returned only once a round, so each run takes the next student without an entry.
  let member = "";
  for (let n = 111; !member && n < 150; n++) {
    const id = `AG0${n}`;
    const r = await op(warden, "laundry.intake.submitRoom", { cycle_id: cycle, floor_id: floor.floor_id, room: "D104", entries: [{ entry_id: "e1", member_id: id, count: 7 }] });
    if ((r.body.result?.accepted as unknown[] | undefined)?.length) member = id;
  }
  expect(member, "a student without laundry this round").not.toBe("");
  await warden.goto("/laundry?mode=return");
  await warden.getByRole("button", { name: floor.label }).click();
  await warden.locator("#room").fill("D104");
  await warden.keyboard.press("Enter");
  if (await warden.locator("#room").count()) await warden.getByRole("button", { name: /Next|Start|Continue/ }).last().click();
  const answer = async (count: number) => {
    await warden.locator("#entry, main input").first().fill(String(count));
    await warden.keyboard.press("Enter");
  };
  await warden.locator("#entry, main input").first().fill(member);
  await warden.keyboard.press("Enter");
  await expect(warden.getByText(member).first()).toBeVisible();
  await warden.waitForTimeout(600);
  await answer(5);
  const popup = warden.getByRole("dialog");
  await expect(popup.getByText("The number is different")).toBeVisible();
  await expect(popup.getByRole("button", { name: "Save as missing" })).toHaveCount(0);
  await warden.waitForTimeout(400);
  await shot(warden, "laundry-1-popup");
  await popup.getByRole("button", { name: "Check again" }).click();
  await answer(5);
  await expect(popup.getByRole("button", { name: "Save as missing" })).toBeVisible();
  await warden.waitForTimeout(400);
  await shot(warden, "laundry-2-again");
  await popup.getByRole("button", { name: "Save as missing" }).click();
  await expect(warden.getByText(`${member} · 2 missing`)).toBeVisible();

  await warden.goto("/dashboard");
  await expect(warden.getByText(member).first()).toBeVisible();
  await expect(warden.getByText("Ready to collect")).toHaveCount(0); // laundry only
  await shot(warden, "warden-3-laundry-dashboard", true);
  await warden.getByRole("radio", { name: "Parcels" }).or(warden.getByRole("tab", { name: "Parcels" })).first().click();
  await expect(warden.getByText("Missing clothes")).toHaveCount(0);
});

test("managers see both sides and cannot do the work", async ({ browser }) => {
  for (const role of ["hostel_supervisor", "central_super_admin"]) {
    const boss = await as(browser, role, { width: 1440, height: 900 });
    await boss.goto("/dashboard");
    await expect(boss.getByText("Are the records right?")).toBeVisible();
    await expect(boss.getByText("Missing clothes").first()).toBeVisible();
    await expect(boss.getByText("Ready to collect").first()).toBeVisible();
    await expect(boss.getByRole("button", { name: "Start work" })).toHaveCount(0);
    expect((await op(boss, "parcel.collect", { member_id: "AG0102", parcel_ids: ["x_1"] })).status).toBe(403);
    await boss.goto("/laundry");
    await expect(boss).toHaveURL(/laundry\/cycles/);
    if (role === "hostel_supervisor") {
      await boss.goto("/dashboard");
      await boss.waitForTimeout(1500);
      await shot(boss, "boss-1-overview", true);
      await boss.setViewportSize({ width: 390, height: 844 });
      await boss.goto("/m/home");
      await boss.waitForTimeout(1500);
      expect(await boss.evaluate(() => document.documentElement.scrollHeight <= innerHeight)).toBe(true);
      await shot(boss, "boss-2-phone");
    }
  }
  const warden = await as(browser, "warden", { width: 390, height: 844 });
  await warden.goto("/m/home");
  await warden.waitForTimeout(1500);
  await shot(warden, "warden-4-phone");
});
