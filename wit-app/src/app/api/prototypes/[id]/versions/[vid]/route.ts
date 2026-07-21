import {NextResponse} from "next/server";
import {getServerSession} from "next-auth/next";
import {authOptions} from "@/lib/auth";
import {db} from "@/lib/db";
import {prototypes, prototypeVersions} from "@/lib/db/schema";
import {and, eq} from "drizzle-orm";

async function ensureOwned(id: string, userId: string) {
  const [p] = await db
    .select({id: prototypes.id, version: prototypes.version, source: prototypes.source})
    .from(prototypes)
    .where(and(eq(prototypes.id, id), eq(prototypes.creatorId, userId)))
    .limit(1);
  return p;
}

/**
 * GET /api/prototypes/[id]/versions/[vid]
 *   取单条版本详情（含 source 全文）。
 */
export async function GET(
  _request: Request,
  {params}: {params: Promise<{id: string; vid: string}>},
) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({error: "Unauthorized"}, {status: 401});
  }
  const {id, vid} = await params;

  const proto = await ensureOwned(id, session.user.id);
  if (!proto) return NextResponse.json({error: "not found"}, {status: 404});

  const [ver] = await db
    .select()
    .from(prototypeVersions)
    .where(
      and(
        eq(prototypeVersions.id, vid),
        eq(prototypeVersions.prototypeId, id),
      ),
    )
    .limit(1);
  if (!ver) return NextResponse.json({error: "version not found"}, {status: 404});

  return NextResponse.json(ver);
}

/**
 * POST /api/prototypes/[id]/versions/[vid]?action=rollback
 *   回滚到指定版本：
 *     - 把当前 source 归档为 rollback 版本（instruction="回滚到 v{N}"）
 *     - 把主表 source 更新为 vid 的 source，version+1
 */
export async function POST(
  request: Request,
  {params}: {params: Promise<{id: string; vid: string}>},
) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({error: "Unauthorized"}, {status: 401});
  }
  const {id, vid} = await params;

  const url = new URL(request.url);
  const action = url.searchParams.get("action");
  if (action !== "rollback") {
    return NextResponse.json({error: "unsupported action"}, {status: 400});
  }

  const proto = await ensureOwned(id, session.user.id);
  if (!proto) return NextResponse.json({error: "not found"}, {status: 404});

  const [target] = await db
    .select()
    .from(prototypeVersions)
    .where(
      and(
        eq(prototypeVersions.id, vid),
        eq(prototypeVersions.prototypeId, id),
      ),
    )
    .limit(1);
  if (!target) return NextResponse.json({error: "version not found"}, {status: 404});

  const newVersion = (proto.version || 1) + 1;

  await db.transaction(async (tx) => {
    await tx
      .update(prototypes)
      .set({
        source: target.source,
        version: newVersion,
        status: "ready",
        error: null,
        updatedAt: new Date(),
      })
      .where(eq(prototypes.id, id));

    await tx.insert(prototypeVersions).values({
      prototypeId: id,
      source: target.source,
      version: newVersion,
      instruction: `回滚到 v${target.version}`,
      changeType: "rollback",
      createdBy: session.user.id,
    });
  });

  return NextResponse.json({ok: true, version: newVersion});
}

export const dynamic = "force-dynamic";
