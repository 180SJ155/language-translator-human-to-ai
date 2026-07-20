import {NextResponse} from "next/server";
import {getServerSession} from "next-auth/next";
import {authOptions} from "@/lib/auth";
import {db} from "@/lib/db";
import {prototypes} from "@/lib/db/schema";
import {and, eq, or} from "drizzle-orm";
import {prototypeQueue} from "@/lib/queue/prototype-queue";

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

/** PATCH /api/prototypes/[id] —— 改 title / description / source（手改后端源码） */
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
  if (typeof body.source === "string") {
    if (body.source.length > 200 * 1024) {
      return NextResponse.json(
        {error: "源码超过 200KB 上限"},
        {status: 400},
      );
    }
    patch.source = body.source;
    patch.version = (proto.version || 1) + 1;
  }

  const [updated] = await db
    .update(prototypes)
    .set(patch)
    .where(eq(prototypes.id, id))
    .returning();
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
 * POST /api/prototypes/[id]/regenerate（同 path 下的子资源，这里复用 [id] 路由通过 action 区分）
 *   实际通过 query string：POST /api/prototypes/[id]?action=regenerate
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
  const proto = await ensureAccessible(id, session.user.id);
  if (!proto) return NextResponse.json({error: "not found"}, {status: 404});

  await db
    .update(prototypes)
    .set({status: "pending", error: null, updatedAt: new Date()})
    .where(eq(prototypes.id, id));
  await prototypeQueue.add("regenerate", {prototypeId: id});
  return NextResponse.json({ok: true});
}

export const dynamic = "force-dynamic";
