import {NextResponse} from "next/server";
import {getServerSession} from "next-auth/next";
import {authOptions} from "@/lib/auth";
import {db} from "@/lib/db";
import {chatSessions} from "@/lib/db/schema";
import {and, eq} from "drizzle-orm";
import {cancelLastUserMessage} from "@/lib/chat/runner";

export const dynamic = "force-dynamic";

/**
 * POST /api/chat/sessions/[id]/stop
 *
 * P0 阶段的"中断"实现：客户端关闭 SSE 连接后，调本接口把刚才的 user 消息删除，
 * 让会话恢复到发送前的状态（避免下次拉历史时看到一个"无 AI 回应"的孤儿 user 消息）。
 *
 * P1 起接入 ReAct 后，会在 runner 内引入 AbortController 做真正的流中断。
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

  const [sess] = await db
    .select()
    .from(chatSessions)
    .where(and(eq(chatSessions.id, id), eq(chatSessions.userId, session.user.id)));
  if (!sess) {
    return NextResponse.json({error: "not found"}, {status: 404});
  }

  await cancelLastUserMessage(id);
  return NextResponse.json({ok: true});
}
