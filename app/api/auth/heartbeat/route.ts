import { route } from "@/lib/server/http";

/**
 * Sent by the device only while the person is actually using it (taps, typing). It keeps the
 * server-side activity time fresh so the 2-minute quick lock and 20-minute sign-out are enforced
 * on the server, not just on screen.
 */
export const POST = route(async () => ({ at: new Date().toISOString() }));
