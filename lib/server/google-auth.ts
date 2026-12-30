import "server-only";
import { JWT, OAuth2Client } from "google-auth-library";

/**
 * How the server reaches Google. Two ways, one shape for the rest of the code:
 *  - "service": a robot account key (env GOOGLE_SERVICE_ACCOUNT_*), the original deployment path;
 *  - "oauth":   "Sign in with Google" from the setup wizard — a refresh token for the hostel's
 *               own Google account, limited to the files this app creates (drive.file scope).
 */
export type GoogleCredentials =
  | { kind: "service"; clientEmail: string; privateKey: string }
  | { kind: "oauth"; clientId: string; clientSecret: string; refreshToken: string; email: string };

export const OAUTH_SCOPES = ["openid", "email", "https://www.googleapis.com/auth/drive.file"];

export function googleAuth(creds: GoogleCredentials, scopes: string[]): JWT | OAuth2Client {
  if (creds.kind === "service") return new JWT({ email: creds.clientEmail, key: creds.privateKey, scopes });
  const client = new OAuth2Client({ clientId: creds.clientId, clientSecret: creds.clientSecret });
  client.setCredentials({ refresh_token: creds.refreshToken });
  return client;
}

/** The Google account that must stay an editor on protected ranges. */
export function googleIdentity(creds: GoogleCredentials | null): string | undefined {
  if (!creds) return undefined;
  return creds.kind === "service" ? creds.clientEmail : creds.email;
}
