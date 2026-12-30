#!/usr/bin/env node
// Cross-platform launcher (Windows, macOS, Linux) for the common ways to run Hostel Loop.
//   npm run dev:lan    — friends on the same Wi-Fi can open it (prints the addresses)
//   npm run dev:demo   — with sample staff and records, for a quick look around
//   npm run dev:fresh  — a brand-new install in a throwaway folder, to try the setup wizard
//   npm run dev:real   — your real install on this computer (settings kept in ./.hostel-loop)
//   npm run start:lan  — the production build, reachable on the Wi-Fi
import { spawn } from "node:child_process";
import os from "node:os";
import path from "node:path";

const mode = process.argv[2] ?? "dev:lan";
const env = { ...process.env };
let args;
switch (mode) {
  case "dev:lan":
    args = ["next", "dev", "-H", "0.0.0.0", "-p", env.PORT ?? "3000"];
    break;
  case "dev:demo":
    env.HL_SEED_DEMO = "1";
    args = ["next", "dev", "-p", env.PORT ?? "3000"];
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
if (mode.endsWith("lan") || mode === "dev:real") {
  const port = env.PORT ?? "3000";
  const urls = Object.values(os.networkInterfaces()).flat().filter((a) => a && a.family === "IPv4" && !a.internal).map((a) => `http://${a.address}:${port}`);
  if (urls.length) console.log(`\nOn the same Wi-Fi, open:\n  ${urls.join("\n  ")}\n`);
}
const child = spawn("npx", args, { env, stdio: "inherit", shell: process.platform === "win32" });
child.on("exit", (code) => process.exit(code ?? 0));
