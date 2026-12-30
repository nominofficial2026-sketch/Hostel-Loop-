import { expect, type Browser, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import path from "node:path";

/** Credentials are read from the throwaway data folder, never hard-coded. */
function creds(role: string) {
  const file = path.join(process.env.E2E_DATA_DIR ?? ".data-test", "DEMO-CREDENTIALS.txt");
  const line = readFileSync(file, "utf8").split("\n").find((l) => l.startsWith(`${role} `));
  const m = /login:\s+(\S+)\s+pin:\s+(\S+)/.exec(line ?? "");
  if (!m) throw new Error(`no demo credentials for ${role}`);
  return { login_id: m[1], pin: m[2] };
}

export async function signIn(page: Page, role: string) {
  await page.goto("/sign-in");
  const status = await page.evaluate(async (c) => (await fetch("/api/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(c) })).status, creds(role));
  expect(status, `sign in as ${role}`).toBe(200);
  const lang = await op(page, "staff.language", { language: "en" });
  expect(lang.status).toBe(200);
}

export async function as(browser: Browser, role: string, size = { width: 1180, height: 820 }) {
  const page = await (await browser.newContext({ viewport: size, baseURL: process.env.E2E_BASE_URL ?? "http://127.0.0.1:3000" })).newPage();
  await signIn(page, role);
  return page;
}

/** One save, the way the app sends it. */
export async function op(page: Page, type: string, payload: unknown): Promise<{ status: number; body: { result: Record<string, unknown>; error?: { code: string } } }> {
  return page.evaluate(
    async ([t, p]) => {
      const res = await fetch("/api/ops", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ operation_id: `op_${crypto.randomUUID().replace(/-/g, "")}`, type: t, payload: p, origin: "online" }) });
      const out = await res.json();
      return { status: res.status, body: out.data ?? out };
    },
    [type, payload] as const,
  );
}

/** Registers a parcel with a real (drawn) photo and returns its code. */
export async function registerParcel(page: Page, member: string): Promise<string> {
  const ref = await page.evaluate(async (m) => {
    const c = document.createElement("canvas");
    c.width = 640;
    c.height = 480;
    const g = c.getContext("2d")!;
    g.fillStyle = `hsl(${Math.random() * 40 + 20} 45% 60%)`;
    g.fillRect(0, 0, 640, 480);
    g.fillStyle = "#fff";
    g.fillRect(160, 150, 320, 180);
    g.fillStyle = "#111";
    g.font = "bold 56px sans-serif";
    g.fillText(m, 200, 260);
    const blob = await new Promise<Blob>((r) => c.toBlob((b) => r(b!), "image/jpeg", 0.9));
    const f = new FormData();
    f.append("file", blob, "p.jpg");
    f.append("client_key", `op_${crypto.randomUUID().replace(/-/g, "")}`);
    const res = await fetch("/api/photos", { method: "POST", body: f });
    const out = await res.json();
    if (!res.ok) throw new Error(JSON.stringify(out));
    return out.ref ?? out.data?.ref ?? JSON.stringify(out);
  }, member);
  const r = await op(page, "parcel.register", { member_id: member, photo_ref: ref, gate_location: "Security gate" });
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  return String(r.body.result.parcel_id);
}

export const shot = (page: Page, name: string, fullPage = false) => (process.env.E2E_SHOTS ? page.screenshot({ path: path.join(process.env.E2E_SHOTS, `${name}.png`), fullPage }) : Promise.resolve());
