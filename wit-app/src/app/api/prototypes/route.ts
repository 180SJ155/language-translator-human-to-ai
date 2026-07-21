import {NextResponse} from "next/server";
import {getServerSession} from "next-auth/next";
import {authOptions} from "@/lib/auth";
import {db} from "@/lib/db";
import {prototypes} from "@/lib/db/schema";
import {and, desc, eq, isNull, or} from "drizzle-orm";
import {randomBytes} from "crypto";
import {prototypeQueue} from "@/lib/queue/prototype-queue";

/**
 * GET /api/prototypes
 *   ?projectId=...   按项目过滤（"null" = 全局）
 *   ?sessionId=...   按会话过滤
 *   ?readyOnly=1     仅返回 status='ready'（给需求关联选择器用）
 *   ?limit=50        默认 50
 */
export async function GET(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({error: "Unauthorized"}, {status: 401});
  }

  const {searchParams} = new URL(request.url);
  const projectId = searchParams.get("projectId");
  const sessionId = searchParams.get("sessionId");
  const readyOnly = searchParams.get("readyOnly") === "1";
  const limit = Math.min(200, Number(searchParams.get("limit") || 50));

  const conditions = [
    or(eq(prototypes.creatorId, session.user.id), isNull(prototypes.creatorId)),
  ];
  if (projectId === "null") {
    conditions.push(isNull(prototypes.projectId));
  } else if (projectId && projectId !== "all") {
    conditions.push(eq(prototypes.projectId, projectId));
  }
  if (sessionId) {
    conditions.push(eq(prototypes.sessionId, sessionId));
  }
  if (readyOnly) {
    conditions.push(eq(prototypes.status, "ready"));
  }

  const list = await db
    .select({
      id: prototypes.id,
      sessionId: prototypes.sessionId,
      projectId: prototypes.projectId,
      requirementId: prototypes.requirementId,
      title: prototypes.title,
      description: prototypes.description,
      framework: prototypes.framework,
      status: prototypes.status,
      error: prototypes.error,
      version: prototypes.version,
      previewToken: prototypes.previewToken,
      createdAt: prototypes.createdAt,
      updatedAt: prototypes.updatedAt,
    })
    .from(prototypes)
    .where(and(...conditions))
    .orderBy(desc(prototypes.updatedAt))
    .limit(limit);

  return NextResponse.json(list);
}

/**
 * POST /api/prototypes
 * body: { title?, description, framework?, projectId?, sessionId? }
 *
 * 创建 pending 行 → 入队 BullMQ → worker 异步生成 source。
 */
export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({error: "Unauthorized"}, {status: 401});
  }

  let body: {
    title?: string;
    description?: string;
    framework?: "html" | "react-standalone";
    projectId?: string;
    sessionId?: string;
  };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({error: "invalid JSON"}, {status: 400});
  }

  const description = body.description?.trim();
  if (!description) {
    return NextResponse.json({error: "description is required"}, {status: 400});
  }

  const [created] = await db
    .insert(prototypes)
    .values({
      title: body.title?.trim() || description.slice(0, 30),
      description,
      framework: body.framework || "html",
      projectId: body.projectId || null,
      sessionId: body.sessionId || null,
      previewToken: randomBytes(16).toString("hex"),
      status: "pending",
      creatorId: session.user.id,
    })
    .returning();

  await prototypeQueue.add("generate", {prototypeId: created.id});

  return NextResponse.json(created, {status: 201});
}

export const dynamic = "force-dynamic";
