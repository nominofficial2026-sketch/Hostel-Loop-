/** Reading the key file Google offers under "Download JSON" (client_secret_….json). */
export type KeyFile = { ok: true; client_id: string; client_secret: string } | { ok: false; problem: string };

export function readKeyFile(text: string, redirectUri?: string): KeyFile {
  const no = (problem: string): KeyFile => ({ ok: false, problem });
  let web: { client_id?: unknown; client_secret?: unknown; redirect_uris?: unknown } | undefined;
  let other = false;
  try {
    const file = JSON.parse(text) as { web?: typeof web; installed?: unknown; type?: unknown };
    web = file?.web;
    other = !!(file?.installed || file?.type);
  } catch {
    return no("This is not the key file. Its name starts with “client_secret”.");
  }
  if (!web) return no(other ? "This key is the wrong kind. Make a new one and choose “Web application”." : "This is not the key file. Its name starts with “client_secret”.");
  if (typeof web.client_id !== "string" || typeof web.client_secret !== "string") return no("The key file is not complete. Make a new key and download it again.");
  if (redirectUri && !(Array.isArray(web.redirect_uris) && web.redirect_uris.includes(redirectUri))) return no("The address was not pasted into this key. Go back one card, paste it, press Save, and download the file again.");
  return { ok: true, client_id: web.client_id, client_secret: web.client_secret };
}

/** A Staff ID and branch code to start from, so most people only press Continue. */
export function suggestStaffId(name: string): string {
  const id = name.toLowerCase().replace(/[^a-z0-9]+/g, ".").replace(/^\.+|\.+$/g, "").slice(0, 40);
  return id.length >= 3 ? id : "";
}
export function suggestBranchCode(name: string): string {
  const letters = name.toUpperCase().replace(/[^A-Z]/g, "");
  return letters.length >= 2 ? letters.slice(0, 3) : "";
}
