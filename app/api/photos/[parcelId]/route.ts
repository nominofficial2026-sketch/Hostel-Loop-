import { NextResponse } from "next/server";
import { AppError } from "@/lib/server/errors";
import { route } from "@/lib/server/http";
import { requirePermission, resolveBranch } from "@/lib/server/auth/actor";

/**
 * Streams a parcel photo only to signed-in staff with parcel.view in the parcel's branch.
 * Photos are never exposed through public or Drive links.
 */
export const GET = route(async ({ req, actor, runtime }) => {
  requirePermission(actor, "parcel.view", "parcel.register", "parcel.collect");
  const parcelId = decodeURIComponent(new URL(req.url).pathname.split("/").pop() ?? "");
  const branchId = resolveBranch(actor, new URL(req.url).searchParams.get("branch"));
  const { store } = await runtime.branch(branchId);
  const parcel = store.get("Parcels", parcelId);
  if (!parcel || !parcel.photo_ref) throw new AppError(404, "NOT_FOUND", "Photo not found.", { retryable: false });
  const data = await runtime.photos.read(String(parcel.photo_ref));
  if (!data) throw new AppError(404, "NOT_FOUND", "Photo file is not available.", { retryable: true });
  return new NextResponse(new Uint8Array(data), {
    status: 200,
    headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "Content-Disposition": "inline", "Cross-Origin-Resource-Policy": "same-origin" },
  });
});
