import {createHash, randomBytes} from "crypto";
import {db} from "@/lib/db";
import {users} from "@/lib/db/schema";
import {eq} from "drizzle-orm";

const PAT_PREFIX = "wit_pat_";

/**
 * Generate a fresh Personal Access Token (plaintext, shown to the user once).
 */
export function generatePatToken(): string {
  return PAT_PREFIX + randomBytes(24).toString("hex");
}

/**
 * Hash a PAT for storage. We never persist the plaintext token.
 */
export function hashPatToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/**
 * Extract the Bearer token from a request's Authorization header.
 */
export function extractBearerToken(request: Request): string | null {
  const header = request.headers.get("authorization") || "";
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}

export interface PatUser {
  id: string;
  username: string;
  email: string;
  roleId: string;
}

/**
 * Resolve the user identified by a PAT in the request's Authorization header.
 * Returns null when no valid token is present.
 */
export async function resolveUserFromToken(
  request: Request,
): Promise<PatUser | null> {
  const token = extractBearerToken(request);
  if (!token) return null;

  const tokenHash = hashPatToken(token);
  const [user] = await db
    .select({
      id: users.id,
      username: users.username,
      email: users.email,
      roleId: users.roleId,
      status: users.status,
    })
    .from(users)
    .where(eq(users.patTokenHash, tokenHash))
    .limit(1);

  if (!user || user.status !== "active") return null;

  return {
    id: user.id,
    username: user.username,
    email: user.email,
    roleId: user.roleId,
  };
}
