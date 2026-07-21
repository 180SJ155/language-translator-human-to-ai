import {NextResponse} from "next/server";
import {getServerSession} from "next-auth/next";
import {authOptions} from "@/lib/auth";
import {db} from "@/lib/db";
import {prototypes, prototypeVersions} from "@/lib/db/schema";
import {and, desc, eq} from "drizzle-orm";

/**
 * GET /api/prototypes/[id]/versions
 *   列出该原型所有版本（不含 source，懒加载）。按 version 倒序。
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

  // 权限：必须是 creator
  const [proto] = await db
    .select({id: prototypes.id})
    .from(prototypes)
    .where(and(eq(prototypes.id, id), eq(prototypes.creatorId, session.user.id)))
    .limit(1);
  if (!proto) return NextResponse.json({error: "not found"}, {status: 404});

  const list = await db
    .select({
      id: prototypeVersions.id,
      version: prototypeVersions.version,
      changeType: prototypeVersions.changeType,
      instruction: prototypeVersions.instruction,
      selectedElement: prototypeVersions.selectedElement,
      createdAt: prototypeVersions.createdAt,
      source: prototypeVersions.source,
    })
    .from(prototypeVersions)
    .where(eq(prototypeVersions.prototypeId, id))
    .orderBy(desc(prototypeVersions.version), desc(prototypeVersions.createdAt));

  // 不返回 source 全文，只返长度（前端列表显示用）
  const items = list.map((row) => ({
    id: row.id,
    version: row.version,
    changeType: row.changeType,
    instruction: row.instruction,
    selectedElement: row.selectedElement,
    createdAt: row.createdAt,
    sourceChars: row.source?.length ?? 0,
  }));

  return NextResponse.json(items);
}

export const dynamic = "force-dynamic";
