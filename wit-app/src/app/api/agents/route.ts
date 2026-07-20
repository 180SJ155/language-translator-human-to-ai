import {NextResponse} from "next/server";
import {getServerSession} from "next-auth/next";
import {authOptions} from "@/lib/auth";
import {db} from "@/lib/db";
import {agents} from "@/lib/db/schema";
import {desc, eq, or} from "drizzle-orm";

/**
 * GET /api/agents
 *   返回当前用户自建 agent + 全部内置 agent。
 */
export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({error: "Unauthorized"}, {status: 401});
  }

  const list = await db
    .select()
    .from(agents)
    .where(
      or(eq(agents.isBuiltin, true), eq(agents.creatorId, session.user.id)),
    )
    .orderBy(desc(agents.isBuiltin), desc(agents.updatedAt));

  return NextResponse.json(list);
}

/**
 * POST /api/agents
 * body: { name, description?, systemPrompt, modelProvider?, temperature?, skillIds?, maxToolRounds? }
 *
 * 内置 agent 不允许通过 POST 创建（只能由迁移 seed）。
 */
export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({error: "Unauthorized"}, {status: 401});
  }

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

  const name = body.name?.trim();
  if (!name) {
    return NextResponse.json({error: "name is required"}, {status: 400});
  }
  if (body.systemPrompt == null) {
    return NextResponse.json({error: "systemPrompt is required"}, {status: 400});
  }

  const [created] = await db
    .insert(agents)
    .values({
      name,
      description: body.description?.trim() || null,
      kind: "custom",
      systemPrompt: body.systemPrompt,
      modelProvider: body.modelProvider || "deepseek",
      modelName: body.modelName || null,
      temperature: typeof body.temperature === "number" ? body.temperature : 0.5,
      skillIds: Array.isArray(body.skillIds) ? body.skillIds : [],
      maxToolRounds: body.maxToolRounds || 8,
      isBuiltin: false,
      creatorId: session.user.id,
    })
    .returning();

  return NextResponse.json(created, {status: 201});
}

export const dynamic = "force-dynamic";
