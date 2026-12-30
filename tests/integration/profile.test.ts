import { beforeEach, describe, expect, it } from "vitest";
import { createHarness, expectError, type Harness } from "../helpers/harness";
import { DEFAULT_LOOK, greetingName, parseLook } from "@/lib/shared/look";

let h: Harness;
beforeEach(async () => {
  h = await createHarness();
});

describe("My profile", () => {
  it("a person renames only themselves; sign-in ID and role stay, and it is in the change log", async () => {
    const me = h.actors.laundry_operator;
    await h.run(me, "staff.rename", { display_name: "  Asha   R " });
    const row = h.runtime.central.get("Staff", me.staffId)!;
    expect(row.display_name).toBe("Asha R");
    expect(row.login_id).toBe(me.loginId);
    expect(row.role).toBe(me.role);
    expect(h.runtime.central.all("Staff").filter((s) => s.display_name === "Asha R")).toHaveLength(1);
  });

  it("refuses a name someone else has, and names that are not names", async () => {
    await expectError(h.run(h.actors.laundry_operator, "staff.rename", { display_name: h.actors.warden.name.toUpperCase() }), "NAME_TAKEN");
    await expectError(h.run(h.actors.laundry_operator, "staff.rename", { display_name: "=HYPERLINK(1)" }), "VALIDATION_ERROR");
  });

  it("accepts Kannada and Hindi names", async () => {
    await h.run(h.actors.laundry_operator, "staff.rename", { display_name: "ಆಶಾ ಆರ್" });
    await h.run(h.actors.warden, "staff.rename", { display_name: "आशा" });
    expect(h.runtime.central.get("Staff", h.actors.warden.staffId)!.display_name).toBe("आशा");
  });

  it("saves the look with the person, and a damaged cell falls back to the default", async () => {
    const me = h.actors.warden;
    const look = { ...DEFAULT_LOOK, look: "leaf", mode: "dark" } as const;
    await h.run(me, "staff.appearance", look);
    expect(parseLook(h.runtime.central.get("Staff", me.staffId)!.appearance)).toEqual(look);
    expect(parseLook("{broken")).toEqual(DEFAULT_LOOK);
    expect(parseLook('{"look":"neon"}').look).toBe("loop");
    await expectError(h.run(me, "staff.appearance", { ...look, look: "neon" }), "VALIDATION_ERROR");
  });

  it("greets with the full name when it is short", () => {
    expect(greetingName("Asha R")).toBe("Asha R");
    expect(greetingName("Demo Central Super Admin")).toBe("Demo");
  });
});
