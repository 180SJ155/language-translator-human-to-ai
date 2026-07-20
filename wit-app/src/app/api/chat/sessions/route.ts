import {NextResponse} from "next/server";
import {getServerSession} from "next-auth/next";
import {authOptions} from "@/lib/auth";
import {db} from "@/lib/db";
import {chatSessions, chatMessages} from "@/lib/db/schema";
import {and, desc, eq, isNull} from "drizzle-orm";

/**
 * GET /api/chat/sessions
 *   ?projectId=xxx     按项目过滤（传 "null" 表示只看全局）
 *   ?limit=50          默认 50
 *
 * 只返回当前用户的会话。
 */
export async function GET(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({error: "Unauthorized"}, {status: 401});
  }

  const {searchParams} = new URL(request.url);
  const projectId = searchParams.get("projectId");
  const limit = Math.min(200, Number(searchParams.get("limit") || 50));

  const conditions = [eq(chatSessions.userId, session.user.id)];

  if (projectId === "null") {
    conditions.push(isNull(chatSessions.projectId));
  } else if (projectId && projectId !== "all") {
    conditions.push(eq(chatSessions.projectId, projectId));
  }

  const list = await db
    .select({
      id: chatSessions.id,
      title: chatSessions.title,
      projectId: chatSessions.projectId,
      requirementId: chatSessions.requirementId,
      agentId: chatSessions.agentId,
      visibility: chatSessions.visibility,
      metadata: chatSessions.metadata,
      lastMessageAt: chatSessions.lastMessageAt,
      createdAt: chatSessions.createdAt,
      updatedAt: chatSessions.updatedAt,
    })
    .from(chatSessions)
    .where(and(...conditions))
    .orderBy(desc(chatSessions.lastMessageAt))
    .limit(limit);

  return NextResponse.json(list);
}

/**
 * POST /api/chat/sessions
 * body: { title?, projectId?, requirementId?, agentId?, visibility?, metadata? }
 *
 * 创建新会话，默认 title "新对话"（runChat 在首轮会基于用户消息自动改名）。
 */
export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({error: "Unauthorized"}, {status: 401});
  }

  let body: {
    title?: string;
    projectId?: string;
    requirementId?: string;
    agentId?: string;
    visibility?: "private" | "shared";
    metadata?: Record<string, unknown>;
  };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({error: "invalid JSON"}, {status: 400});
  }

  const [created] = await db
    .insert(chatSessions)
    .values({
      userId: session.user.id,
      title: body.title?.trim() || "新对话",
      projectId: body.projectId || null,
      requirementId: body.requirementId || null,
      agentId: body.agentId || null,
      visibility: body.visibility || "private",
      metadata: body.metadata || {},
    })
    .returning();

  return NextResponse.json(created, {status: 201});
}

// 防止 lint 抱怨未使用
export const dynamic = "force-dynamic";
void chatMessages;
