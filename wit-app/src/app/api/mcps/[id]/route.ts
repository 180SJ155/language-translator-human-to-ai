import {NextResponse} from "next/server";
import {getServerSession} from "next-auth/next";
import {authOptions} from "@/lib/auth";
import {db} from "@/lib/db";
import {mcps} from "@/lib/db/schema";
import {and, eq, or} from "drizzle-orm";
import {encryptToken} from "@/lib/crypto";

async function ensureAccessible(id: string, userId: string) {
  const [m] = await db
    .select()
    .from(mcps)
    .where(
      and(eq(mcps.id, id), or(eq(mcps.creatorId, userId), eq(mcps.isEnabled, true))),
    )
    .limit(1);
  return m;
}

/** GET /api/mcps/[id] */
export async function GET(
  _request: Request,
  {params}: {params: Promise<{id: string}>},
) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({error: "Unauthorized"}, {status: 401});
  }
  const {id} = await params;
  const mcp = await ensureAccessible(id, session.user.id);
  if (!mcp) return NextResponse.json({error: "not found"}, {status: 404});
  return NextResponse.json({...mcp, credentialsEncrypted: undefined});
}

/** PATCH /api/mcps/[id] */
export async function PATCH(
  request: Request,
  {params}: {params: Promise<{id: string}>},
) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({error: "Unauthorized"}, {status: 401});
  }
  const {id} = await params;
  const existing = await ensureAccessible(id, session.user.id);
  if (!existing) return NextResponse.json({error: "not found"}, {status: 404});

  let body: {
    name?: string;
    description?: string;
    transport?: "stdio" | "sse" | "http";
    config?: Record<string, unknown>;
    credentials?: Record<string, string>;
    isEnabled?: boolean;
  };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({error: "invalid JSON"}, {status: 400});
  }

  const patch: Record<string, unknown> = {updatedAt: new Date()};
  if (typeof body.name === "string") patch.name = body.name;
  if (typeof body.description === "string") patch.description = body.description;
  if (body.transport) patch.transport = body.transport;
  if (body.config) patch.config = body.config;
  if (typeof body.isEnabled === "boolean") patch.isEnabled = body.isEnabled;
  if (body.credentials) {
    patch.credentialsEncrypted = encryptToken(JSON.stringify(body.credentials));
  }

  const [updated] = await db
    .update(mcps)
    .set(patch)
    .where(and(eq(mcps.id, id), eq(mcps.creatorId, session.user.id)))
    .returning();
  return NextResponse.json({...updated, credentialsEncrypted: undefined});
}

/** DELETE /api/mcps/[id] —— 仅创建者可删 */
export async function DELETE(
  _request: Request,
  {params}: {params: Promise<{id: string}>},
) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({error: "Unauthorized"}, {status: 401});
  }
  const {id} = await params;
  await db
    .delete(mcps)
    .where(and(eq(mcps.id, id), eq(mcps.creatorId, session.user.id)));
  return NextResponse.json({ok: true});
}

export const dynamic = "force-dynamic";
