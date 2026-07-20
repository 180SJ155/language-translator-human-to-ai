import {NextResponse} from "next/server";
import {getServerSession} from "next-auth/next";
import {authOptions} from "@/lib/auth";
import {db} from "@/lib/db";
import {skills} from "@/lib/db/schema";
import {and, eq} from "drizzle-orm";
import {getSkill, listBuiltinSkills, registerSkill} from "@/lib/skills/registry";
import type {BaseSkill} from "@/lib/skills/base";

/** GET /api/skills/[id] —— 内置 skill 用 name 当 id；查不到再去 DB */
export async function GET(
  _request: Request,
  {params}: {params: Promise<{id: string}>},
) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({error: "Unauthorized"}, {status: 401});
  }
  const {id} = await params;

  const builtin = listBuiltinSkills().find((s) => s.name === id);
  if (builtin) {
    return NextResponse.json({
      id: builtin.name,
      name: builtin.name,
      kind: "builtin",
      description: builtin.description,
      parametersSchema: builtin.parameters,
      promptTemplate: null,
      config: {},
      isEnabled: true,
      isBuiltin: true,
    });
  }

  const [row] = await db.select().from(skills).where(eq(skills.id, id));
  if (!row) return NextResponse.json({error: "not found"}, {status: 404});
  return NextResponse.json({...row, isBuiltin: false});
}

/**
 * PATCH /api/skills/[id]
 *   - DB 行：可改 description / parametersSchema / promptTemplate / config / isEnabled
 *   - 内置 skill：只允许改 isEnabled（运行时覆盖），不改库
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

  let body: {
    description?: string;
    promptTemplate?: string;
    parametersSchema?: Record<string, unknown>;
    config?: Record<string, unknown>;
    isEnabled?: boolean;
  };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({error: "invalid JSON"}, {status: 400});
  }

  // 内置 skill 不入库（registry 单例）
  const isBuiltin = !!getSkill(id) && listBuiltinSkills().some((s) => s.name === id);
  if (isBuiltin) {
    // 内置 skill 无状态可改，直接回 200
    return NextResponse.json({ok: true, note: "builtin skill 不可修改"});
  }

  const patch: Record<string, unknown> = {updatedAt: new Date()};
  if (typeof body.description === "string") patch.description = body.description;
  if (typeof body.promptTemplate === "string")
    patch.promptTemplate = body.promptTemplate;
  if (body.parametersSchema) patch.parametersSchema = body.parametersSchema;
  if (body.config) patch.config = body.config;
  if (typeof body.isEnabled === "boolean") patch.isEnabled = body.isEnabled;

  const [updated] = await db
    .update(skills)
    .set(patch)
    .where(and(eq(skills.id, id), eq(skills.kind, "prompt")))
    .returning();

  if (!updated) {
    return NextResponse.json({error: "not found or not editable"}, {status: 404});
  }

  // 同步 registry 内实例（prompt skill 行级更新）
  const refreshed: BaseSkill = {
    name: updated.name,
    description: updated.description || `自定义 skill: ${updated.name}`,
    parameters:
      (updated.parametersSchema as BaseSkill["parameters"]) || {
        type: "object",
        properties: {},
      },
    maxOutputChars: 4000,
    async execute(args) {
      const header = `自定义 skill "${updated.name}" 被调用，参数：${JSON.stringify(args)}\n\n`;
      return header + (updated.promptTemplate || "");
    },
  };
  registerSkill(refreshed);

  return NextResponse.json(updated);
}

/**
 * DELETE /api/skills/[id]
 *   - 内置 skill：禁止删除
 *   - DB 行：物理删除（关联 chat_sessions.metadata.skillIds 不强外键，可能留死引用，listActiveSkills 已 filter）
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

  const isBuiltin = listBuiltinSkills().some((s) => s.name === id);
  if (isBuiltin) {
    return NextResponse.json({error: "内置 skill 不允许删除"}, {status: 400});
  }

  await db.delete(skills).where(eq(skills.id, id));
  return NextResponse.json({ok: true});
}

export const dynamic = "force-dynamic";
