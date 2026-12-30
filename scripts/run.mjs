#!/usr/bin/env node
// Cross-platform launcher (Windows, macOS, Linux) for the common ways to run Hostel Loop.
//   npm run app        — for everyday use on this computer: builds when needed, then opens the browser
//                        ("Start Hostel Loop.cmd" does the same with a double-click)
//   npm run dev:lan    — friends on the same Wi-Fi can open it (prints the addresses)
//   npm run dev:fresh  — a brand-new install in a throwaway folder, to try the setup wizard
//   npm run dev:real   — your real install on this computer (settings kept in ./.hostel-loop)
//   npm run start:lan  — the production build, reachable on the Wi-Fi
import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const mode = process.argv[2] ?? "dev:lan";
const env = { ...process.env };
let args;
/** Opens the browser once the app answers. HL_NO_OPEN=1 turns this off. */
function openWhenReady(url) {
  if (env.HL_NO_OPEN === "1") return;
  const [cmd, ...rest] = process.platform === "win32" ? ["cmd", "/c", "start", "", url] : process.platform === "darwin" ? ["open", url] : ["xdg-open", url];
  const timer = setInterval(async () => {
    const up = await fetch(`${url}/api/setup`).then((r) => r.ok, () => false);
    if (!up) return;
    clearInterval(timer);
    spawn(cmd, rest, { stdio: "ignore" }).on("error", () => console.log(`Open ${url}`));
  }, 1000);
}

/** Newest change among the files that end up in the app. */
function newest(p) {
  const st = fs.statSync(p, { throwIfNoEntry: false });
  if (!st) return 0;
  return st.isDirectory() ? Math.max(st.mtimeMs, ...fs.readdirSync(p).map((n) => newest(path.join(p, n)))) : st.mtimeMs;
}

switch (mode) {
  case "app": {
    // The same settings folder as dev:real, but the finished app: faster, and no developer tools.
    const dir = path.resolve(".hostel-loop");
    env.HL_CONFIG_DIR = dir;
    env.HL_LOCAL_DATA_DIR = dir;
    env.HL_DIST_DIR = ".next-real";
    env.PORT = env.PORT ?? "3300";
    // The finished app insists on a secret. Same file as lib/server/install.ts `appSecret()`.
    const secret = path.join(dir, "secret.key");
    fs.mkdirSync(dir, { recursive: true });
    if (!fs.existsSync(secret)) fs.writeFileSync(secret, randomBytes(32).toString("base64url"), { mode: 0o600 });
    env.SESSION_SECRET ??= fs.readFileSync(secret, "utf8").trim();
    const built = fs.statSync(".next-real/BUILD_ID", { throwIfNoEntry: false })?.mtimeMs ?? 0;
    if (["app", "components", "lib", "mobile", "public", "package-lock.json", "next.config.ts"].some((p) => newest(p) > built)) {
      console.log("Getting Hostel Loop ready. This takes about a minute...");
      const r = spawnSync("npx", ["next", "build"], { env, stdio: "inherit", shell: process.platform === "win32" });
      if (r.status) process.exit(r.status);
    }
    args = ["next", "start", "-H", "0.0.0.0", "-p", env.PORT];
    openWhenReady(`http://localhost:${env.PORT}`);
    break;
  }
  case "dev:lan":
    args = ["next", "dev", "-H", "0.0.0.0", "-p", env.PORT ?? "3000"];
    break;
  case "dev:fresh": {
    const dir = path.join(os.tmpdir(), "hostel-loop-fresh");
    env.HL_CONFIG_DIR = dir;
    env.HL_LOCAL_DATA_DIR = dir;
    env.HL_DIST_DIR = ".next-fresh";
    env.PORT = env.PORT ?? "3200";
    args = ["next", "dev", "-p", env.PORT];
    console.log(`Fresh install data: ${dir} (delete the folder to start over)`);
    break;
  }
  case "dev:real": {
    // Your real install on this computer: settings kept in ./.hostel-loop (never in Git).
    const dir = path.resolve(".hostel-loop");
    env.HL_CONFIG_DIR = dir;
    env.HL_LOCAL_DATA_DIR = dir;
    env.HL_DIST_DIR = ".next-real";
    env.PORT = env.PORT ?? "3300";
    args = ["next", "dev", "-H", "0.0.0.0", "-p", env.PORT];
    console.log(`Hostel Loop settings folder: ${dir}`);
    break;
  }
  case "start:lan":
    args = ["next", "start", "-H", "0.0.0.0", "-p", env.PORT ?? "3000"];
    break;
  default:
    console.error(`Unknown mode ${mode}`);
    process.exit(1);
}
if (mode.endsWith("lan") || mode === "dev:real" || mode === "app") {
  const port = env.PORT ?? "3000";
  const urls = Object.values(os.networkInterfaces()).flat().filter((a) => a && a.family === "IPv4" && !a.internal).map((a) => `http://${a.address}:${port}`);
  if (urls.length) console.log(`\nOn the same Wi-Fi, open:\n  ${urls.join("\n  ")}\n`);
}
const child = spawn("npx", args, { env, stdio: "inherit", shell: process.platform === "win32" });
child.on("exit", (code) => process.exit(code ?? 0));
