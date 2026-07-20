import {NextResponse} from "next/server";
import {getServerSession} from "next-auth/next";
import {authOptions} from "@/lib/auth";
import {db} from "@/lib/db";
import {mcps} from "@/lib/db/schema";
import {desc, eq, or} from "drizzle-orm";
import {encryptToken} from "@/lib/crypto";

/**
 * GET /api/mcps
 *   返回当前用户自建 + 公共（creator_id IS NULL）的 MCP 列表
 *   credentials_encrypted 字段不回前端
 */
export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({error: "Unauthorized"}, {status: 401});
  }

  const list = await db
    .select({
      id: mcps.id,
      name: mcps.name,
      description: mcps.description,
      transport: mcps.transport,
      config: mcps.config,
      isEnabled: mcps.isEnabled,
      creatorId: mcps.creatorId,
      hasCredentials: mcps.credentialsEncrypted,
      createdAt: mcps.createdAt,
      updatedAt: mcps.updatedAt,
    })
    .from(mcps)
    .where(
      or(eq(mcps.creatorId, session.user.id), eq(mcps.isEnabled, true)),
    )
    .orderBy(desc(mcps.updatedAt));

  // 标记是否有加密凭证（不暴露明文）
  return NextResponse.json(
    list.map((r) => ({
      ...r,
      hasCredentials: !!r.hasCredentials,
    })),
  );
}

/**
 * POST /api/mcps
 * body: { name, description?, transport, config, credentials? }
 *   credentials 是 { apiKey: "xxx" } 形式的对象，会被加密为 credentials_encrypted
 */
export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({error: "Unauthorized"}, {status: 401});
  }

  let body: {
    name?: string;
    description?: string;
    transport?: "stdio" | "sse" | "http";
    config?: Record<string, unknown>;
    credentials?: Record<string, string>;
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
  if (!body.transport) {
    return NextResponse.json({error: "transport is required"}, {status: 400});
  }
  if (!body.config) {
    return NextResponse.json({error: "config is required"}, {status: 400});
  }

  // 校验 config 形态
  if (body.transport === "stdio") {
    const cfg = body.config as {command?: string};
    if (!cfg.command) {
      return NextResponse.json(
        {error: "stdio transport 需要 config.command"},
        {status: 400},
      );
    }
  } else {
    const cfg = body.config as {url?: string};
    if (!cfg.url) {
      return NextResponse.json(
        {error: `${body.transport} transport 需要 config.url`},
        {status: 400},
      );
    }
  }

  const credentialsEncrypted = body.credentials
    ? encryptToken(JSON.stringify(body.credentials))
    : null;

  try {
    const [created] = await db
      .insert(mcps)
      .values({
        name,
        description: body.description?.trim() || null,
        transport: body.transport,
        config: stripSecretsFromBody(body.config, body.credentials),
        credentialsEncrypted,
        isEnabled: true,
        creatorId: session.user.id,
      })
      .returning();

    return NextResponse.json(
      {...created, credentialsEncrypted: undefined},
      {status: 201},
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (message.includes("unique")) {
      return NextResponse.json({error: `MCP 名 "${name}" 已存在`}, {status: 400});
    }
    throw err;
  }
}

/** 把 config 中的敏感字段（与 credentials 同名 key）剥掉 */
function stripSecretsFromBody(
  config: Record<string, unknown>,
  credentials?: Record<string, string>,
): Record<string, unknown> {
  if (!credentials) return config;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(config)) {
    if (!(k in credentials)) out[k] = v;
  }
  return out;
}

export const dynamic = "force-dynamic";
