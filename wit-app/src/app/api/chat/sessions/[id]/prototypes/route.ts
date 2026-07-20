import {NextResponse} from "next/server";
import {getServerSession} from "next-auth/next";
import {authOptions} from "@/lib/auth";
import {db} from "@/lib/db";
import {chatSessions, prototypes} from "@/lib/db/schema";
import {and, eq} from "drizzle-orm";
import {randomBytes} from "crypto";
import {prototypeQueue} from "@/lib/queue/prototype-queue";

/**
 * POST /api/chat/sessions/[id]/prototypes
 * body: { description, framework?, title? }
 *
 * 从聊天会话里触发原型生成。自动绑定 sessionId / projectId / userId。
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

  const [sess] = await db
    .select()
    .from(chatSessions)
    .where(and(eq(chatSessions.id, id), eq(chatSessions.userId, session.user.id)));
  if (!sess) return NextResponse.json({error: "not found"}, {status: 404});

  let body: {
    description?: string;
    framework?: "html" | "react-standalone";
    title?: string;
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
      sessionId: sess.id,
      projectId: sess.projectId || null,
      title: body.title?.trim() || description.slice(0, 30),
      description,
      framework: body.framework || "html",
      previewToken: randomBytes(16).toString("hex"),
      status: "pending",
      creatorId: session.user.id,
    })
    .returning();

  await prototypeQueue.add("generate", {prototypeId: created.id});

  return NextResponse.json(created, {status: 201});
}

/** GET /api/chat/sessions/[id]/prototypes —— 列出本会话所有原型 */
export async function GET(
  _request: Request,
  {params}: {params: Promise<{id: string}>},
) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({error: "Unauthorized"}, {status: 401});
  }
  const {id} = await params;

  const [sess] = await db
    .select()
    .from(chatSessions)
    .where(and(eq(chatSessions.id, id), eq(chatSessions.userId, session.user.id)));
  if (!sess) return NextResponse.json({error: "not found"}, {status: 404});

  const list = await db
    .select()
    .from(prototypes)
    .where(eq(prototypes.sessionId, id));
  return NextResponse.json(list);
}

export const dynamic = "force-dynamic";
