import {NextResponse} from "next/server";
import {getServerSession} from "next-auth/next";
import {authOptions} from "@/lib/auth";
import {db} from "@/lib/db";
import {skills} from "@/lib/db/schema";
import {desc} from "drizzle-orm";
import {listBuiltinSkills, registerSkill} from "@/lib/skills/registry";
import type {BaseSkill} from "@/lib/skills/base";

/**
 * GET /api/skills
 *   ?kind=builtin|prompt|remote   按类型过滤
 *   ?enabled=true                 只看启用的
 *
 * 返回：内置 skill（来自 registry）+ DB 自定义 skill 的合并列表。
 * 内置 skill 的 id 与 name 同值，便于前端通过 name 引用。
 */
export async function GET(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({error: "Unauthorized"}, {status: 401});
  }

  const {searchParams} = new URL(request.url);
  const kindFilter = searchParams.get("kind");
  const enabledOnly = searchParams.get("enabled") === "true";

  const builtin = listBuiltinSkills().map((s: BaseSkill) => ({
    id: s.name,
    name: s.name,
    kind: "builtin" as const,
    description: s.description,
    parametersSchema: s.parameters,
    promptTemplate: null,
    config: {},
    isEnabled: true,
    isBuiltin: true,
  }));

  let dbRows = await db
    .select()
    .from(skills)
    .orderBy(desc(skills.createdAt));
  if (kindFilter) dbRows = dbRows.filter((r) => r.kind === kindFilter);
  if (enabledOnly) dbRows = dbRows.filter((r) => r.isEnabled);

  const dbList = dbRows.map((r) => ({
    ...r,
    isBuiltin: false,
    parametersSchema: r.parametersSchema as Record<string, unknown>,
    config: r.config as Record<string, unknown>,
  }));

  return NextResponse.json([...builtin, ...dbList]);
}

/**
 * POST /api/skills
 * body: { name, description?, kind: "prompt", promptTemplate, parametersSchema?, config? }
 *
 * 内置 skill 不允许通过 POST 创建（由 registry 接管）。
 * 这里只接受 kind=prompt 的自定义 prompt skill。
 * P4 桥接 MCP 时，kind=remote 的行由 MCP manager 自动写入。
 */
export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({error: "Unauthorized"}, {status: 401});
  }

  let body: {
    name?: string;
    description?: string;
    kind?: "builtin" | "prompt" | "remote";
    promptTemplate?: string;
    parametersSchema?: Record<string, unknown>;
    config?: Record<string, unknown>;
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
  if (!/^[a-z][a-z0-9_]*$/.test(name)) {
    return NextResponse.json(
      {error: "name 必须是 snake_case（小写字母开头，仅 a-z0-9_）"},
      {status: 400},
    );
  }
  if (body.kind && body.kind !== "prompt") {
    return NextResponse.json(
      {error: "POST 只支持 kind=prompt 的自定义 skill"},
      {status: 400},
    );
  }
  if (!body.promptTemplate?.trim()) {
    return NextResponse.json(
      {error: "promptTemplate is required for prompt skill"},
      {status: 400},
    );
  }

  const [created] = await db
    .insert(skills)
    .values({
      name,
      description: body.description?.trim() || null,
      kind: "prompt",
      promptTemplate: body.promptTemplate,
      parametersSchema: body.parametersSchema || {},
      config: body.config || {},
      isEnabled: true,
      creatorId: session.user.id,
    })
    .returning();

  // 把 prompt skill 也注册到进程内 registry，让 listActiveSkills 能解析到
  const promptSkill: BaseSkill = {
    name: created.name,
    description: created.description || `自定义 skill: ${created.name}`,
    parameters:
      (created.parametersSchema as BaseSkill["parameters"]) || {
        type: "object",
        properties: {},
      },
    maxOutputChars: 4000,
    async execute(args) {
      const header = `自定义 skill "${created.name}" 被调用，参数：${JSON.stringify(args)}\n\n`;
      return header + (created.promptTemplate || "");
    },
  };
  registerSkill(promptSkill);

  return NextResponse.json(created, {status: 201});
}

export const dynamic = "force-dynamic";
