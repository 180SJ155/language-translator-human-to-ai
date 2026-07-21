import {NextResponse} from "next/server";
import {db} from "@/lib/db";
import {specItems, specLinks} from "@/lib/db/schema";
import {eq, inArray} from "drizzle-orm";

/**
 * GET /api/requirements/[id]/spec-items
 * Return all spec_items (any status) for the requirement,
 * with coverage info (number of task links and test_case links).
 */
export async function GET(
  _request: Request,
  {params}: {params: Promise<{id: string}>},
) {
  const {id} = await params;
  const items = await db
    .select()
    .from(specItems)
    .where(eq(specItems.requirementId, id));

  if (items.length === 0) {
    return NextResponse.json({items: [], coverage: {}});
  }

  // 拉所有相关 spec_links，按 spec_item_id 分组计数
  const itemIds = items.map((i) => i.id);
  const links = await db
    .select({
      specItemId: specLinks.specItemId,
      taskId: specLinks.taskId,
      testCaseId: specLinks.testCaseId,
    })
    .from(specLinks)
    .where(inArray(specLinks.specItemId, itemIds));

  const coverage: Record<
    string,
    {taskCount: number; testCaseCount: number}
  > = {};
  for (const l of links) {
    if (!l.specItemId) continue;
    if (!coverage[l.specItemId]) {
      coverage[l.specItemId] = {taskCount: 0, testCaseCount: 0};
    }
    if (l.taskId) coverage[l.specItemId].taskCount += 1;
    if (l.testCaseId) coverage[l.specItemId].testCaseCount += 1;
  }

  return NextResponse.json({items, coverage});
}

/**
 * PATCH /api/requirements/[id]/spec-items
 * Bulk update spec_items (e.g., human edits to AI-extracted items).
 * Body: { items: [{ id, title?, description?, acceptanceCriteria?, status? }] }
 */
export async function PATCH(
  request: Request,
  {params}: {params: Promise<{id: string}>},
) {
  const {id} = await params;
  const body = (await request.json()) as {
    items: Array<{
      id: string;
      title?: string;
      description?: string;
      acceptanceCriteria?: string[];
      status?: "active" | "superseded" | "dropped";
    }>;
  };

  if (!Array.isArray(body.items)) {
    return NextResponse.json({error: "items must be an array"}, {status: 400});
  }

  let updated = 0;
  for (const item of body.items) {
    const patch: Record<string, unknown> = {updatedAt: new Date()};
    if (item.title !== undefined) patch.title = item.title;
    if (item.description !== undefined) patch.description = item.description;
    if (item.acceptanceCriteria !== undefined) {
      patch.acceptanceCriteria = item.acceptanceCriteria;
    }
    if (item.status !== undefined) patch.status = item.status;

    await db
      .update(specItems)
      .set(patch)
      .where(eq(specItems.id, item.id));

    updated += 1;
  }

  return NextResponse.json({updated, requirementId: id});
}
