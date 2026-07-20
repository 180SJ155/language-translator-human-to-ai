import {NextResponse} from "next/server";
import {getServerSession} from "next-auth/next";
import {authOptions} from "@/lib/auth";
import {db} from "@/lib/db";
import {
  projectAgents,
  projectSkills,
  projectMcps,
  agents,
  mcps,
} from "@/lib/db/schema";
import {and, eq} from "drizzle-orm";

/**
 * GET /api/projects/[id]/ai-assets
 *
 * 返回项目挂载的全部 agent / skill / mcp 列表
 */
export async function GET(
  _request: Request,
  {params}: {params: Promise<{id: string}>},
) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({error: "Unauthorized"}, {status: 401});
  }
  const {id} = await params;

  const [agentRows, skillRows, mcpRows] = await Promise.all([
    db
      .select({
        projectId: projectAgents.projectId,
        agentId: projectAgents.agentId,
        isDefault: projectAgents.isDefault,
        createdAt: projectAgents.createdAt,
        agent: agents,
      })
      .from(projectAgents)
      .innerJoin(agents, eq(projectAgents.agentId, agents.id))
      .where(eq(projectAgents.projectId, id)),
    db
      .select()
      .from(projectSkills)
      .where(eq(projectSkills.projectId, id)),
    db
      .select({
        projectId: projectMcps.projectId,
        mcpId: projectMcps.mcpId,
        createdAt: projectMcps.createdAt,
        mcp: mcps,
      })
      .from(projectMcps)
      .innerJoin(mcps, eq(projectMcps.mcpId, mcps.id))
      .where(eq(projectMcps.projectId, id)),
  ]);

  return NextResponse.json({
    agents: agentRows,
    skills: skillRows,
    mcps: mcpRows.map((r) => ({...r, mcp: {...r.mcp, credentialsEncrypted: undefined}})),
  });
}

/**
 * POST /api/projects/[id]/ai-assets
 * body: { type: "agent"|"skill"|"mcp", targetId: string, isDefault?: boolean }
 */
export async function POST(
  request: Request,
  {params}: {params: Promise<{id: string}>},
) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({error: "Unauthorized"}, {status: 401});
  }
  const {id} = await params;

  let body: {
    type?: "agent" | "skill" | "mcp";
    targetId?: string;
    isDefault?: boolean;
  };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({error: "invalid JSON"}, {status: 400});
  }

  if (!body.type || !body.targetId) {
    return NextResponse.json(
      {error: "type and targetId are required"},
      {status: 400},
    );
  }

  try {
    if (body.type === "agent") {
      const [row] = await db
        .insert(projectAgents)
        .values({
          projectId: id,
          agentId: body.targetId,
          isDefault: body.isDefault || false,
        })
        .onConflictDoNothing()
        .returning();
      return NextResponse.json(row || {ok: true, alreadyExists: true}, {status: 201});
    }
    if (body.type === "skill") {
      const [row] = await db
        .insert(projectSkills)
        .values({projectId: id, skillId: body.targetId})
        .onConflictDoNothing()
        .returning();
      return NextResponse.json(row || {ok: true, alreadyExists: true}, {status: 201});
    }
    if (body.type === "mcp") {
      const [row] = await db
        .insert(projectMcps)
        .values({projectId: id, mcpId: body.targetId})
        .onConflictDoNothing()
        .returning();
      return NextResponse.json(row || {ok: true, alreadyExists: true}, {status: 201});
    }
    return NextResponse.json({error: "invalid type"}, {status: 400});
  } catch (err) {
    return NextResponse.json(
      {error: err instanceof Error ? err.message : String(err)},
      {status: 400},
    );
  }
}

/**
 * DELETE /api/projects/[id]/ai-assets?type=xxx&targetId=yyy
 */
export async function DELETE(
  request: Request,
  {params}: {params: Promise<{id: string}>},
) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({error: "Unauthorized"}, {status: 401});
  }
  const {id} = await params;
  const {searchParams} = new URL(request.url);
  const type = searchParams.get("type") as "agent" | "skill" | "mcp" | null;
  const targetId = searchParams.get("targetId");
  if (!type || !targetId) {
    return NextResponse.json({error: "type and targetId required"}, {status: 400});
  }

  if (type === "agent") {
    await db
      .delete(projectAgents)
      .where(
        and(eq(projectAgents.projectId, id), eq(projectAgents.agentId, targetId)),
      );
  } else if (type === "skill") {
    await db
      .delete(projectSkills)
      .where(
        and(eq(projectSkills.projectId, id), eq(projectSkills.skillId, targetId)),
      );
  } else if (type === "mcp") {
    await db
      .delete(projectMcps)
      .where(
        and(eq(projectMcps.projectId, id), eq(projectMcps.mcpId, targetId)),
      );
  }
  return NextResponse.json({ok: true});
}

export const dynamic = "force-dynamic";
