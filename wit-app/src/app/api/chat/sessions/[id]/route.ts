import {NextResponse} from "next/server";
import {getServerSession} from "next-auth/next";
import {authOptions} from "@/lib/auth";
import {db} from "@/lib/db";
import {chatSessions, chatMessages} from "@/lib/db/schema";
import {and, asc, eq} from "drizzle-orm";

async function ensureOwned(sessionId: string, userId: string) {
  const [s] = await db
    .select()
    .from(chatSessions)
    .where(and(eq(chatSessions.id, sessionId), eq(chatSessions.userId, userId)));
  return s;
}

/** GET /api/chat/sessions/[id] —— 返回会话 + 全部消息（按时间正序） */
export async function GET(
  _request: Request,
  {params}: {params: Promise<{id: string}>},
) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({error: "Unauthorized"}, {status: 401});
  }
  const {id} = await params;

  const sess = await ensureOwned(id, session.user.id);
  if (!sess) {
    return NextResponse.json({error: "not found"}, {status: 404});
  }

  const messages = await db
    .select()
    .from(chatMessages)
    .where(eq(chatMessages.sessionId, id))
    .orderBy(asc(chatMessages.createdAt));

  return NextResponse.json({session: sess, messages});
}

/** PATCH /api/chat/sessions/[id] —— 改 title / visibility / metadata / agentId */
export async function PATCH(
  request: Request,
  {params}: {params: Promise<{id: string}>},
) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({error: "Unauthorized"}, {status: 401});
  }
  const {id} = await params;

  const sess = await ensureOwned(id, session.user.id);
  if (!sess) {
    return NextResponse.json({error: "not found"}, {status: 404});
  }

  let body: {
    title?: string;
    visibility?: "private" | "shared";
    metadata?: Record<string, unknown>;
    agentId?: string | null;
  };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({error: "invalid JSON"}, {status: 400});
  }

  const patch: Record<string, unknown> = {updatedAt: new Date()};
  if (typeof body.title === "string") patch.title = body.title;
  if (body.visibility) patch.visibility = body.visibility;
  if (body.metadata) {
    // metadata 浅合并
    patch.metadata = {...(sess.metadata as object), ...body.metadata};
  }
  if (body.agentId !== undefined) patch.agentId = body.agentId;

  const [updated] = await db
    .update(chatSessions)
    .set(patch)
    .where(eq(chatSessions.id, id))
    .returning();

  return NextResponse.json(updated);
}

/** DELETE /api/chat/sessions/[id] —— 级联删消息 */
export async function DELETE(
  _request: Request,
  {params}: {params: Promise<{id: string}>},
) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({error: "Unauthorized"}, {status: 401});
  }
  const {id} = await params;

  const sess = await ensureOwned(id, session.user.id);
  if (!sess) {
    return NextResponse.json({error: "not found"}, {status: 404});
  }

  await db.delete(chatSessions).where(eq(chatSessions.id, id));
  return NextResponse.json({ok: true});
}

export const dynamic = "force-dynamic";
