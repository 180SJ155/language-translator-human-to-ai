import {NextResponse} from "next/server";
import {getServerSession} from "next-auth/next";
import {authOptions} from "@/lib/auth";
import {db} from "@/lib/db";
import {agents} from "@/lib/db/schema";
import {and, eq, or} from "drizzle-orm";

async function ensureAccessible(id: string, userId: string) {
  const [a] = await db
    .select()
    .from(agents)
    .where(
      and(
        eq(agents.id, id),
        or(eq(agents.isBuiltin, true), eq(agents.creatorId, userId)),
      ),
    );
  return a;
}

/** GET /api/agents/[id] */
export async function GET(
  _request: Request,
  {params}: {params: Promise<{id: string}>},
) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({error: "Unauthorized"}, {status: 401});
  }
  const {id} = await params;

  const agent = await ensureAccessible(id, session.user.id);
  if (!agent) return NextResponse.json({error: "not found"}, {status: 404});
  return NextResponse.json(agent);
}

/**
 * PATCH /api/agents/[id]
 *   - 内置 agent：仅允许改 temperature / maxToolRounds（防 system prompt 被破坏）
 *   - 自建 agent：全字段可改
 */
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
    systemPrompt?: string;
    modelProvider?: string;
    modelName?: string;
    temperature?: number;
    skillIds?: string[];
    maxToolRounds?: number;
  };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({error: "invalid JSON"}, {status: 400});
  }

  // 内置 agent 只允许部分字段；非创建者也不能改
  if (existing.isBuiltin && existing.creatorId !== session.user.id) {
    const limited: Record<string, unknown> = {updatedAt: new Date()};
    if (typeof body.temperature === "number")
      limited.temperature = body.temperature;
    if (typeof body.maxToolRounds === "number")
      limited.maxToolRounds = body.maxToolRounds;
    const [updated] = await db
      .update(agents)
      .set(limited)
      .where(eq(agents.id, id))
      .returning();
    return NextResponse.json(updated);
  }

  const patch: Record<string, unknown> = {updatedAt: new Date()};
  if (typeof body.name === "string") patch.name = body.name;
  if (typeof body.description === "string") patch.description = body.description;
  if (typeof body.systemPrompt === "string") patch.systemPrompt = body.systemPrompt;
  if (typeof body.modelProvider === "string") patch.modelProvider = body.modelProvider;
  if (typeof body.modelName === "string") patch.modelName = body.modelName;
  if (typeof body.temperature === "number") patch.temperature = body.temperature;
  if (Array.isArray(body.skillIds)) patch.skillIds = body.skillIds;
  if (typeof body.maxToolRounds === "number") patch.maxToolRounds = body.maxToolRounds;

  const [updated] = await db
    .update(agents)
    .set(patch)
    .where(and(eq(agents.id, id), eq(agents.creatorId, session.user.id)))
    .returning();
  return NextResponse.json(updated);
}

/**
 * DELETE /api/agents/[id]
 *   - 内置 agent：禁止删除
 *   - 自建 agent：物理删除；chat_sessions.agent_id ON DELETE SET NULL 自动解挂
 */
export async function DELETE(
  _request: Request,
  {params}: {params: Promise<{id: string}>},
) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({error: "Unauthorized"}, {status: 401});
  }
  const {id} = await params;

  const existing = await ensureAccessible(id, session.user.id);
  if (!existing) return NextResponse.json({error: "not found"}, {status: 404});
  if (existing.isBuiltin) {
    return NextResponse.json({error: "内置 agent 不允许删除"}, {status: 400});
  }

  await db
    .delete(agents)
    .where(and(eq(agents.id, id), eq(agents.creatorId, session.user.id)));
  return NextResponse.json({ok: true});
}

export const dynamic = "force-dynamic";
