import {NextResponse} from "next/server";
import {getServerSession} from "next-auth/next";
import {authOptions} from "@/lib/auth";
import {db} from "@/lib/db";
import {prototypes, prototypeVersions} from "@/lib/db/schema";
import {and, eq, or} from "drizzle-orm";
import {prototypeQueue} from "@/lib/queue/prototype-queue";
import type {SelectedElement} from "@/lib/ai/prototype-prompt";

async function ensureAccessible(id: string, userId: string) {
  const [p] = await db
    .select()
    .from(prototypes)
    .where(
      and(eq(prototypes.id, id), or(eq(prototypes.creatorId, userId))),
    )
    .limit(1);
  return p;
}

/** GET /api/prototypes/[id] —— 含 source */
export async function GET(
  _request: Request,
  {params}: {params: Promise<{id: string}>},
) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({error: "Unauthorized"}, {status: 401});
  }
  const {id} = await params;
  const proto = await ensureAccessible(id, session.user.id);
  if (!proto) return NextResponse.json({error: "not found"}, {status: 404});
  return NextResponse.json(proto);
}

/** PATCH /api/prototypes/[id] —— 改 title / description / source（手改后端源码；手改也会归档一条 manual 版本） */
export async function PATCH(
  request: Request,
  {params}: {params: Promise<{id: string}>},
) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({error: "Unauthorized"}, {status: 401});
  }
  const {id} = await params;
  const proto = await ensureAccessible(id, session.user.id);
  if (!proto) return NextResponse.json({error: "not found"}, {status: 404});

  let body: {title?: string; description?: string; source?: string};
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({error: "invalid JSON"}, {status: 400});
  }

  const patch: Record<string, unknown> = {updatedAt: new Date()};
  if (typeof body.title === "string") patch.title = body.title;
  if (typeof body.description === "string") patch.description = body.description;

  let newVersion = proto.version || 1;
  if (typeof body.source === "string") {
    if (body.source.length > 200 * 1024) {
      return NextResponse.json(
        {error: "源码超过 200KB 上限"},
        {status: 400},
      );
    }
    if (body.source !== proto.source) {
      newVersion = (proto.version || 1) + 1;
      patch.source = body.source;
      patch.version = newVersion;
    }
  }

  const [updated] = await db
    .update(prototypes)
    .set(patch)
    .where(eq(prototypes.id, id))
    .returning();

  // source 改了 → 写一条 manual 版本快照
  if (patch.source) {
    await db.insert(prototypeVersions).values({
      prototypeId: id,
      source: patch.source as string,
      version: newVersion,
      changeType: "manual",
      createdBy: session.user.id,
    });
  }

  return NextResponse.json(updated);
}

/** DELETE /api/prototypes/[id] */
export async function DELETE(
  _request: Request,
  {params}: {params: Promise<{id: string}>},
) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({error: "Unauthorized"}, {status: 401});
  }
  const {id} = await params;
  const proto = await ensureAccessible(id, session.user.id);
  if (!proto) return NextResponse.json({error: "not found"}, {status: 404});

  await db.delete(prototypes).where(eq(prototypes.id, id));
  return NextResponse.json({ok: true});
}

/**
 * POST /api/prototypes/[id]?action=xxx
 *   action=regenerate（默认）: 丢源码重生成
 *   action=revise:           保留 source + 套用户指令让 AI 改
 *     body: { instruction: string, selectedElement?: SelectedElement }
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
  const proto = await ensureAccessible(id, session.user.id);
  if (!proto) return NextResponse.json({error: "not found"}, {status: 404});

  const url = new URL(request.url);
  const action = url.searchParams.get("action") || "regenerate";

  if (action === "revise") {
    let body: {
      instruction?: string;
      selectedElement?: SelectedElement | null;
    };
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({error: "invalid JSON"}, {status: 400});
    }

    const instruction = body.instruction?.trim() || "";
    if (!instruction) {
      return NextResponse.json({error: "instruction required"}, {status: 400});
    }
    if (instruction.length > 2000) {
      return NextResponse.json(
        {error: "instruction 超过 2000 字"},
        {status: 400},
      );
    }
    const sel = body.selectedElement || null;
    if (sel) {
      if (typeof sel.selector === "string" && sel.selector.length > 500) {
        return NextResponse.json(
          {error: "selectedElement.selector 超过 500 字"},
          {status: 400},
        );
      }
      if (
        typeof sel.textContent === "string" &&
        sel.textContent.length > 200
      ) {
        return NextResponse.json(
          {error: "selectedElement.textContent 超过 200 字"},
          {status: 400},
        );
      }
    }

    // 只设状态；version 由 worker 在成功时 bump（失败则不动，相当于回滚到 prevVersion）
    await db
      .update(prototypes)
      .set({status: "generating", error: null, updatedAt: new Date()})
      .where(eq(prototypes.id, id));

    await prototypeQueue.add("revise", {
      prototypeId: id,
      mode: "revise",
      instruction,
      selectedElement: sel,
    });
    return NextResponse.json({ok: true});
  }

  // action === "regenerate"
  await db
    .update(prototypes)
    .set({status: "pending", error: null, updatedAt: new Date()})
    .where(eq(prototypes.id, id));
  await prototypeQueue.add("regenerate", {prototypeId: id});
  return NextResponse.json({ok: true});
}

export const dynamic = "force-dynamic";
