import {NextResponse} from "next/server";
import {getServerSession} from "next-auth/next";
import {authOptions} from "@/lib/auth";
import {db} from "@/lib/db";
import {users} from "@/lib/db/schema";
import {eq} from "drizzle-orm";
import {generatePatToken, hashPatToken} from "@/lib/pat";

/**
 * GET /api/settings/tokens
 * Returns whether the current user has a PAT configured (never the token itself).
 */
export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session?.user) {
    return NextResponse.json({error: "Unauthorized"}, {status: 401});
  }

  const [row] = await db
    .select({patTokenHash: users.patTokenHash})
    .from(users)
    .where(eq(users.id, session.user.id))
    .limit(1);

  return NextResponse.json({hasToken: !!row?.patTokenHash});
}

/**
 * POST /api/settings/tokens
 * Generate (or regenerate) the current user's PAT. Returns plaintext once.
 */
export async function POST() {
  const session = await getServerSession(authOptions);
  if (!session?.user) {
    return NextResponse.json({error: "Unauthorized"}, {status: 401});
  }

  const token = generatePatToken();
  const tokenHash = hashPatToken(token);

  await db
    .update(users)
    .set({patTokenHash: tokenHash, updatedAt: new Date()})
    .where(eq(users.id, session.user.id));

  return NextResponse.json({token});
}

/**
 * DELETE /api/settings/tokens
 * Revoke the current user's PAT.
 */
export async function DELETE() {
  const session = await getServerSession(authOptions);
  if (!session?.user) {
    return NextResponse.json({error: "Unauthorized"}, {status: 401});
  }

  await db
    .update(users)
    .set({patTokenHash: null, updatedAt: new Date()})
    .where(eq(users.id, session.user.id));

  return NextResponse.json({ok: true});
}
