import "server-only";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import sharp from "sharp";
import { drive as driveClient, type drive_v3 } from "@googleapis/drive";
import { googleAuth } from "./google-auth";
import type { ServerConfig } from "./config";
import { AppError } from "./errors";
import { sha256 } from "./ids";

export const MAX_PHOTO_BYTES = 8 * 1024 * 1024;

interface StoredPhoto {
  ref: string; // "local:<id>" or "drive:<fileId>"
  sha256: string;
  bytes: number;
  width: number;
  height: number;
}

export interface PhotoStore {
  readonly kind: "local" | "drive";
  save(input: { buffer: Buffer; branchCode: string; clientKey: string }): Promise<StoredPhoto>;
  read(ref: string): Promise<Buffer | null>;
  /** Permanently removes the file (retention policy). True when it no longer exists; false when it could not be deleted, so the caller keeps the address and tries again. */
  remove(ref: string): Promise<boolean>;
  health(): Promise<{ ok: boolean; detail: string }>;
}

function sniff(buffer: Buffer): string | null {
  if (buffer.length > 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return "jpeg";
  if (buffer.length > 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "png";
  if (buffer.length > 12 && buffer.subarray(0, 4).toString("ascii") === "RIFF" && buffer.subarray(8, 12).toString("ascii") === "WEBP") return "webp";
  return null;
}

/**
 * Validates by magic bytes and by actually decoding, then re-encodes to JPEG (≤2000px).
 * Re-encoding strips EXIF/GPS metadata and anything appended to the file.
 */
async function processPhoto(buffer: Buffer): Promise<{ jpeg: Buffer; width: number; height: number }> {
  if (!buffer.length) throw new AppError(422, "PHOTO_EMPTY", "The photo is empty. Take it again.");
  if (buffer.length > MAX_PHOTO_BYTES) throw new AppError(413, "PHOTO_TOO_LARGE", "The photo is too large. Take it again.");
  if (!sniff(buffer)) throw new AppError(415, "PHOTO_INVALID", "This file is not a photo. Take the photo again with the camera.");
  try {
    const img = sharp(buffer, { failOn: "error", limitInputPixels: 50_000_000 }).rotate();
    const meta = await img.metadata();
    if ((meta.width ?? 0) < 160 || (meta.height ?? 0) < 160) throw new Error("too small");
    const { data, info } = await img.resize({ width: 2000, height: 2000, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 80, mozjpeg: true }).toBuffer({ resolveWithObject: true });
    return { jpeg: data, width: info.width, height: info.height };
  } catch {
    throw new AppError(415, "PHOTO_UNREADABLE", "The photo could not be read clearly. Take it again so the whole package is visible.");
  }
}

class LocalPhotoStore implements PhotoStore {
  readonly kind = "local" as const;
  constructor(private readonly dir: string) {}
  async save(input: { buffer: Buffer; branchCode: string; clientKey: string }): Promise<StoredPhoto> {
    const { jpeg, width, height } = await processPhoto(input.buffer);
    await mkdir(this.dir, { recursive: true });
    // Deterministic id per client key → re-uploading the same offline photo is idempotent.
    const id = sha256(`${input.branchCode}:${input.clientKey}`).slice(0, 32);
    await writeFile(path.join(this.dir, `${id}.jpg`), jpeg, { mode: 0o600 });
    return { ref: `local:${id}`, sha256: sha256(jpeg), bytes: jpeg.length, width, height };
  }
  async read(ref: string): Promise<Buffer | null> {
    const m = /^local:([a-f0-9]{32})$/.exec(ref);
    if (!m) return null;
    try {
      return await readFile(path.join(this.dir, `${m[1]}.jpg`));
    } catch {
      return null;
    }
  }
  async remove(ref: string): Promise<boolean> {
    const m = /^local:([a-f0-9]{32})$/.exec(ref);
    if (!m) return false;
    try {
      await unlink(path.join(this.dir, `${m[1]}.jpg`));
      return true;
    } catch (error) {
      return (error as NodeJS.ErrnoException).code === "ENOENT";
    }
  }
  async health() {
    return { ok: true, detail: `Local private folder (development only): ${this.dir}` };
  }
}

/**
 * Private Google Drive store. Files go under <folder>/Parcel_Photos/<branch>/<YYYY-MM>/ with no
 * sharing permissions; they are only ever streamed through the authenticated photo endpoint.
 * Not verified against a live Workspace from this environment (no credentials were provided).
 */
class DrivePhotoStore implements PhotoStore {
  readonly kind = "drive" as const;
  private readonly drive: drive_v3.Drive;
  private readonly folders = new Map<string, string>();
  constructor(private readonly config: ServerConfig) {
    const auth = googleAuth(config.google!, ["https://www.googleapis.com/auth/drive"]);
    this.drive = driveClient({ version: "v3", auth, timeout: 60_000 });
  }
  private async folder(name: string, parent: string): Promise<string> {
    const key = `${parent}/${name}`;
    const hit = this.folders.get(key);
    if (hit) return hit;
    const safe = name.replace(/[^A-Za-z0-9_-]/g, "_");
    const found = await this.drive.files.list({ q: `name='${safe}' and mimeType='application/vnd.google-apps.folder' and '${parent}' in parents and trashed=false`, fields: "files(id)", pageSize: 1, supportsAllDrives: true, includeItemsFromAllDrives: true });
    let id = found.data.files?.[0]?.id ?? undefined;
    if (!id) id = (await this.drive.files.create({ requestBody: { name: safe, mimeType: "application/vnd.google-apps.folder", parents: [parent] }, fields: "id", supportsAllDrives: true })).data.id ?? undefined;
    if (!id) throw new AppError(503, "DRIVE_FOLDER", "Google Drive folder could not be prepared.");
    this.folders.set(key, id);
    return id;
  }
  async save(input: { buffer: Buffer; branchCode: string; clientKey: string }): Promise<StoredPhoto> {
    const { jpeg, width, height } = await processPhoto(input.buffer);
    const name = `${sha256(`${input.branchCode}:${input.clientKey}`).slice(0, 32)}.jpg`;
    const now = new Date();
    const root = await this.folder("Parcel_Photos", this.config.driveFolderId);
    const br = await this.folder(input.branchCode, root);
    const month = await this.folder(`${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`, br);
    // Idempotent: an offline retry of the same photo finds the existing file.
    const existing = await this.drive.files.list({ q: `name='${name}' and '${month}' in parents and trashed=false`, fields: "files(id)", pageSize: 1, supportsAllDrives: true, includeItemsFromAllDrives: true });
    let id = existing.data.files?.[0]?.id ?? undefined;
    if (!id) {
      const res = await this.drive.files.create({ requestBody: { name, mimeType: "image/jpeg", parents: [month], appProperties: { source: "hostel-loop" } }, media: { mimeType: "image/jpeg", body: Readable.from(jpeg) }, fields: "id", supportsAllDrives: true });
      id = res.data.id ?? undefined;
    }
    if (!id) throw new AppError(503, "DRIVE_UPLOAD", "The photo could not be saved to Google Drive. Try again.");
    return { ref: `drive:${id}`, sha256: sha256(jpeg), bytes: jpeg.length, width, height };
  }
  async read(ref: string): Promise<Buffer | null> {
    const m = /^drive:([A-Za-z0-9_-]{10,200})$/.exec(ref);
    if (!m) return null;
    try {
      const res = await this.drive.files.get({ fileId: m[1], alt: "media", supportsAllDrives: true }, { responseType: "arraybuffer" });
      return Buffer.from(res.data as ArrayBuffer);
    } catch {
      return null;
    }
  }
  async remove(ref: string): Promise<boolean> {
    const m = /^drive:([A-Za-z0-9_-]{10,200})$/.exec(ref);
    if (!m) return false;
    try {
      await this.drive.files.delete({ fileId: m[1], supportsAllDrives: true });
      return true;
    } catch (error) {
      const status = (error as { response?: { status?: number }; status?: number }).response?.status ?? (error as { status?: number }).status;
      return status === 404;
    }
  }
  async health() {
    try {
      const f = await this.drive.files.get({ fileId: this.config.driveFolderId, fields: "id,mimeType", supportsAllDrives: true });
      const ok = f.data.mimeType === "application/vnd.google-apps.folder";
      return { ok, detail: ok ? "Private Drive photo folder reachable." : "Configured Drive ID is not a folder." };
    } catch (error) {
      return { ok: false, detail: error instanceof Error ? error.message.slice(0, 160) : "Drive check failed" };
    }
  }
}

export function createPhotoStore(config: ServerConfig): PhotoStore {
  if (config.storage === "google") return new DrivePhotoStore(config);
  return new LocalPhotoStore(path.join(config.localDataDir, "photos"));
}
