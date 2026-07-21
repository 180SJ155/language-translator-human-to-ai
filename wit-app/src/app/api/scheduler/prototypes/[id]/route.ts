import {NextResponse} from "next/server";
import {db} from "@/lib/db";
import {prototypes} from "@/lib/db/schema";
import {eq} from "drizzle-orm";
import {resolveUserFromToken} from "@/lib/pat";

/**
 * GET /api/scheduler/prototypes/[id]
 *
 * PAT-authenticated endpoint for the local scheduler/agent to fetch a
 * prototype's source HTML (and metadata) by id. Used when a task carries
 * `prototypeIds` — the scheduler downloads each prototype file and places
 * it under `.wit/prototypes/` in the work repo for Cursor/Claude Code to read.
 *
 * Returns: { id, title, framework, version, source, previewToken }
 */
export async function GET(
  request: Request,
  {params}: {params: Promise<{id: string}>},
) {
  const user = await resolveUserFromToken(request);
  if (!user) {
    return NextResponse.json(
      {error: "Unauthorized: valid Bearer token required"},
      {status: 401},
    );
  }

  const {id} = await params;
  const [row] = await db
    .select({
      id: prototypes.id,
      title: prototypes.title,
      framework: prototypes.framework,
      version: prototypes.version,
      status: prototypes.status,
      source: prototypes.source,
      previewToken: prototypes.previewToken,
    })
    .from(prototypes)
    .where(eq(prototypes.id, id))
    .limit(1);

  if (!row) {
    return NextResponse.json({error: "not found"}, {status: 404});
  }

  return NextResponse.json(row);
}
