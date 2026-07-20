import {NextResponse} from "next/server";
import {getServerSession} from "next-auth/next";
import {authOptions} from "@/lib/auth";
import {db} from "@/lib/db";
import {agents} from "@/lib/db/schema";
import {and, eq, or} from "drizzle-orm";

/**
 * POST /api/agents/[id]/duplicate
 *   复制一份内置或自建 agent 为当前用户的自建副本（is_builtin=false）。
 *   用于"基于内置 agent 改造"场景。
 */
export async function POST(
  _request: Request,
  {params}: {params: Promise<{id: string}>},
) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({error: "Unauthorized"}, {status: 401});
  }
  const {id} = await params;

  const [src] = await db
    .select()
    .from(agents)
    .where(
      and(
        eq(agents.id, id),
        or(eq(agents.isBuiltin, true), eq(agents.creatorId, session.user.id)),
      ),
    );
  if (!src) return NextResponse.json({error: "not found"}, {status: 404});

  const [created] = await db
    .insert(agents)
    .values({
      name: `${src.name} 副本`,
      description: src.description,
      kind: "custom",
      systemPrompt: src.systemPrompt,
      modelProvider: src.modelProvider,
      modelName: src.modelName,
      temperature: src.temperature ?? 0.5,
      skillIds: src.skillIds ?? [],
      maxToolRounds: src.maxToolRounds ?? 8,
      isBuiltin: false,
      creatorId: session.user.id,
    })
    .returning();

  return NextResponse.json(created, {status: 201});
}

export const dynamic = "force-dynamic";
