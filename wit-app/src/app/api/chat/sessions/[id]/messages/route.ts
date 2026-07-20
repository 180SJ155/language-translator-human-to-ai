import {NextResponse} from "next/server";
import {getServerSession} from "next-auth/next";
import {authOptions} from "@/lib/auth";
import {db} from "@/lib/db";
import {chatSessions, chatMessages} from "@/lib/db/schema";
import {and, eq} from "drizzle-orm";
import {runChat} from "@/lib/chat/runner";

export const maxDuration = 120;
export const dynamic = "force-dynamic";

/**
 * POST /api/chat/sessions/[id]/messages
 *   body: { content: string, attachments?: Array<{id, fileName, publicUrl}> }
 *
 * - 写入 user 消息
 * - 启动 runChat，把事件按 SSE 推回
 * - SSE 事件：{ type: 'token', content } / { type: 'usage', tokensIn, tokensOut } /
 *             { type: 'done', messageId } / { type: 'error', message }
 *
 * 注：P0 不实现真正"中断"，stop API 只是删除最后一条 user 消息（cancelLastUserMessage）。
 *     流式响应在客户端关闭连接时会自然终止。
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

  // 鉴权 + 会话存在性
  const [sess] = await db
    .select()
    .from(chatSessions)
    .where(and(eq(chatSessions.id, id), eq(chatSessions.userId, session.user.id)));
  if (!sess) {
    return NextResponse.json({error: "not found"}, {status: 404});
  }

  let body: {content?: string; attachments?: unknown};
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({error: "invalid JSON"}, {status: 400});
  }

  const content = body.content?.trim();
  if (!content) {
    return NextResponse.json({error: "content is required"}, {status: 400});
  }

  // 写 user 消息
  await db.insert(chatMessages).values({
    sessionId: id,
    role: "user",
    content,
    attachments: body.attachments || null,
  });

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (data: unknown) =>
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(data)}\n\n`));

      try {
        for await (const event of runChat({sessionId: id, userId: session.user.id})) {
          send(event);
        }
      } catch (err) {
        send({
          type: "error",
          message: err instanceof Error ? err.message : String(err),
        });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      // 关闭 nginx 边缘缓冲，避免 token 被 hold 住
      "X-Accel-Buffering": "no",
    },
  });
}

/**
 * GET /api/chat/sessions/[id]/messages —— 仅返回历史消息（不分页，假设单会话不超过 200 条）。
 * 用于客户端首屏拉历史。
 */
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
  if (!sess) {
    return NextResponse.json({error: "not found"}, {status: 404});
  }

  const messages = await db
    .select()
    .from(chatMessages)
    .where(eq(chatMessages.sessionId, id))
    .orderBy(chatMessages.createdAt);

  return NextResponse.json(messages);
}
