import {NextResponse} from "next/server";
import {getServerSession} from "next-auth/next";
import {authOptions} from "@/lib/auth";
import {db} from "@/lib/db";
import {mcps} from "@/lib/db/schema";
import {and, eq, or} from "drizzle-orm";
import {testMcpConnection, registerMcpSkills} from "@/lib/mcp/manager";

/**
 * POST /api/mcps/[id]/test
 *   连接 MCP server，返回 listTools 结果（不注册为 skill）。
 *
 * POST /api/mcps/[id]/test?action=register
 *   连接 + 把 tools 注册为 skill（运行 chat 时可用）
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
  const {searchParams} = new URL(request.url);
  const register = searchParams.get("action") === "register";

  const [mcp] = await db
    .select()
    .from(mcps)
    .where(
      and(eq(mcps.id, id), or(eq(mcps.creatorId, session.user.id), eq(mcps.isEnabled, true))),
    )
    .limit(1);
  if (!mcp) return NextResponse.json({error: "not found"}, {status: 404});

  const startedAt = Date.now();
  try {
    const tools = await testMcpConnection(mcp);
    if (register) {
      const skills = await registerMcpSkills(mcp);
      return NextResponse.json({
        ok: true,
        tools,
        registeredSkills: skills.map((s) => s.name),
        durationMs: Date.now() - startedAt,
      });
    }
    return NextResponse.json({
      ok: true,
      tools,
      durationMs: Date.now() - startedAt,
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : String(err),
        durationMs: Date.now() - startedAt,
      },
      {status: 200},
    );
  }
}

export const dynamic = "force-dynamic";
