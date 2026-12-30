import type { NextRequest } from "next/server";
import { toErrorBody } from "@/lib/server/errors";
import { assertSameOrigin, json } from "@/lib/server/http";
import { createStorage, plainGoogleError, requireSetupAccess } from "@/lib/server/setup";

/** Wizard step 3: one click creates the Drive folder, photo/archive folders and spreadsheets. */
export async function POST(req: NextRequest) {
  try {
    assertSameOrigin(req);
    requireSetupAccess(req);
    const storage = await createStorage().catch((e) => {
      throw plainGoogleError(e);
    });
    return json({ ok: true, data: { folderUrl: `https://drive.google.com/drive/folders/${storage.folderId}` } });
  } catch (error) {
    const { status, body: b } = toErrorBody(error);
    return json(b, status);
  }
}
