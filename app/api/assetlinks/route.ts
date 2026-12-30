import { NextResponse } from "next/server";
import { readInstall } from "@/lib/server/install";

/**
 * Digital Asset Links for the Play Store app (Trusted Web Activity): tells Android that the app
 * with this package name and signing fingerprint may open this site full-screen, without a URL bar.
 * Set HL_ANDROID_PACKAGE and HL_ANDROID_SHA256 (from Play Console → App signing). See docs/PLAY-STORE.md.
 */
export function GET() {
  const install = readInstall();
  const pkg = process.env.HL_ANDROID_PACKAGE ?? install.android?.packageName ?? "";
  const fingerprints = (process.env.HL_ANDROID_SHA256 ?? install.android?.sha256 ?? "").split(",").map((f) => f.trim()).filter(Boolean);
  const body = pkg && fingerprints.length ? [{ relation: ["delegate_permission/common.handle_all_urls"], target: { namespace: "android_app", package_name: pkg, sha256_cert_fingerprints: fingerprints } }] : [];
  return NextResponse.json(body, { headers: { "Cache-Control": "public, max-age=3600" } });
}
