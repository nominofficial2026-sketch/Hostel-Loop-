import { AppError } from "@/lib/server/errors";
import { rateLimit, route } from "@/lib/server/http";
import { requirePermission } from "@/lib/server/auth/actor";
import { MAX_PHOTO_BYTES } from "@/lib/server/photos";

/**
 * Uploads a parcel photo to private storage and returns an opaque reference. The reference is
 * deterministic per (branch, client_key) so an offline device can safely retry the upload.
 */
export const POST = route(async ({ req, actor, runtime }) => {
  requirePermission(actor, "parcel.register");
  rateLimit(`photo:${actor.staffId}`, 120, 60_000);
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  const clientKey = String(form?.get("client_key") ?? "");
  if (!/^[A-Za-z0-9_-]{16,80}$/.test(clientKey)) throw new AppError(400, "BAD_REQUEST", "Missing photo key.", { retryable: false });
  if (!(file instanceof Blob)) throw new AppError(422, "PHOTO_REQUIRED", "Take a photo of the package first.", { retryable: false });
  if (file.size > MAX_PHOTO_BYTES) throw new AppError(413, "PHOTO_TOO_LARGE", "The photo is too large. Take it again.", { retryable: false });
  const buffer = Buffer.from(await file.arrayBuffer());
  const saved = await runtime.photos.save({ buffer, branchCode: actor.branchCode, clientKey });
  return { ref: saved.ref, width: saved.width, height: saved.height, bytes: saved.bytes };
});
