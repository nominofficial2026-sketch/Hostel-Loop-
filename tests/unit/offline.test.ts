// @vitest-environment node
import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Device offline layer: encrypted outbox, idempotent sync, conflict/failed states and the
 * shared-device wipe. Runs against fake-indexeddb + Node's WebCrypto.
 */
const store = new Map<string, string>();
const g = globalThis as unknown as Record<string, unknown>;
g.window = globalThis;
g.sessionStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) };
Object.defineProperty(globalThis, "navigator", { value: { onLine: true }, configurable: true, writable: true });
g.dispatchEvent = () => true;

const calls: Array<{ url: string; body: Record<string, unknown> | null }> = [];
let mode: "offline" | "ok" | "reject" = "offline";

beforeEach(() => {
  calls.length = 0;
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    const body = typeof init?.body === "string" ? JSON.parse(init.body) : null;
    calls.push({ url, body });
    if (mode === "offline") throw new TypeError("Failed to fetch");
    if (mode === "reject") return new Response(JSON.stringify({ ok: false, code: "UNKNOWN_MEMBER", message: "No student", retryable: false }), { status: 422 });
    if (url === "/api/photos") return new Response(JSON.stringify({ ok: true, data: { ref: "local:" + "a".repeat(32) } }), { status: 200 });
    return new Response(JSON.stringify({ ok: true, data: { status: "applied", operation_id: body?.operation_id, result: { parcel_id: "BLR-261226-009" } } }), { status: 200 });
  });
});
afterEach(() => vi.unstubAllGlobals());

describe("offline outbox", () => {
  it("queues encrypted, retries with the same operation ID, and only shows confirmed after the server", async () => {
    const off = await import("@/lib/client/offline");
    await off.initOffline("stf_test", "dGVzdC1kZXZpY2Uta2V5LXRlc3QtZGV2aWNlLWtleQ");
    await off.enqueue({ operationId: "op_offline_000001", type: "parcel.register", label: "Parcel", payload: { member_id: "900103", gate_location: "G", photo_ref: "pending" }, photo: new Blob([new Uint8Array([255, 216, 255, 1, 2, 3])]), status: "saved_locally" });
    let [item] = await off.listOutbox();
    expect(item.status).toBe("saved_locally");
    // Stored payload is ciphertext, not readable JSON
    expect(new TextDecoder().decode(item.data)).not.toContain("900103");

    mode = "offline";
    await off.syncNow(true);
    [item] = await off.listOutbox();
    expect(item.status).toBe("pending");

    mode = "ok";
    await off.syncNow(true);
    [item] = await off.listOutbox();
    expect(item.status).toBe("confirmed");
    const opCalls = calls.filter((c) => c.url === "/api/ops");
    expect(new Set(opCalls.map((c) => c.body?.operation_id))).toEqual(new Set(["op_offline_000001"]));
    expect(opCalls.at(-1)?.body?.origin).toBe("offline");
    expect((opCalls.at(-1)?.body?.payload as { photo_ref: string }).photo_ref).toBe("local:" + "a".repeat(32));
  });

  it("marks a server-rejected item failed (needs fixing) instead of pretending it synced", async () => {
    const off = await import("@/lib/client/offline");
    await off.enqueue({ operationId: "op_offline_000002", type: "laundry.intake.submitRoom", label: "Room", payload: { cycle_id: "c", floor_id: "f", room: "1", entries: [] }, status: "pending" });
    mode = "reject";
    await off.syncNow(true);
    const item = (await off.listOutbox()).find((i) => i.operation_id === "op_offline_000002")!;
    expect(item.status).toBe("failed");
    expect(item.last_error).toContain("No student");
  });

  it("sign-out wipes cached data and the key; drafts stay encrypted", async () => {
    const off = await import("@/lib/client/offline");
    mode = "ok";
    await off.saveDraft("laundry:intake", { room: "D1", entries: [{ member_id: "900101" }] });
    expect((await off.loadDraft<{ room: string }>("laundry:intake"))?.room).toBe("D1");
    await off.lockAndWipe();
    expect(store.get("hl_dk")).toBeUndefined();
    expect(await off.loadDraft("laundry:intake")).toBeNull(); // locked without the key
    expect(await off.listOutbox()).toEqual([]); // no user → nothing visible
  });
});
