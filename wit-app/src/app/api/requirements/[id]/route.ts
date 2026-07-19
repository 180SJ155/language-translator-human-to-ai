import {NextResponse} from "next/server";
import {getServerSession} from "next-auth/next";
import {authOptions} from "@/lib/auth";
import {db} from "@/lib/db";
import {
  requirements,
  requirementHistory,
  requirementStatusEnum,
  projects,
  users,
} from "@/lib/db/schema";
import {asc, eq} from "drizzle-orm";
import {alias} from "drizzle-orm/pg-core";
import {isProjectMember} from "@/lib/testing/entities";
import {
  parseOptionalDate,
  parseOptionalInt,
  parseOptionalText,
  parsePriority,
} from "@/lib/requirements/meta";

const owner = alias(users, "requirement_owner");
const actor = alias(users, "requirement_history_actor");

async function loadRequirement(id: string) {
  const [row] = await db
    .select({
      id: requirements.id,
      projectId: requirements.projectId,
      projectName: projects.name,
      reqNo: requirements.reqNo,
      title: requirements.title,
      rawText: requirements.rawText,
      status: requirements.status,
      priority: requirements.priority,
      department: requirements.department,
      contact: requirements.contact,
      ownerId: requirements.ownerId,
      ownerName: owner.username,
      approvedHours: requirements.approvedHours,
      testDate: requirements.testDate,
      releaseDate: requirements.releaseDate,
      createdAt: requirements.createdAt,
      updatedAt: requirements.updatedAt,
    })
    .from(requirements)
    .leftJoin(projects, eq(requirements.projectId, projects.id))
    .leftJoin(owner, eq(requirements.ownerId, owner.id))
    .where(eq(requirements.id, id));
  return row ?? null;
}

async function loadHistory(requirementId: string) {
  return db
    .select({
      id: requirementHistory.id,
      action: requirementHistory.action,
      changes: requirementHistory.changes,
      actorId: requirementHistory.actorId,
      actorName: actor.username,
      createdAt: requirementHistory.createdAt,
    })
    .from(requirementHistory)
    .leftJoin(actor, eq(requirementHistory.actorId, actor.id))
    .where(eq(requirementHistory.requirementId, requirementId))
    .orderBy(asc(requirementHistory.createdAt));
}

// GET /api/requirements/[id]
export async function GET(
  _request: Request,
  {params}: {params: Promise<{id: string}>},
) {
  const {id} = await params;
  const row = await loadRequirement(id);
  if (!row) {
    return NextResponse.json({error: "not found"}, {status: 404});
  }
  const history = await loadHistory(id);
  return NextResponse.json({...row, history});
}

// PATCH /api/requirements/[id]
export async function PATCH(
  request: Request,
  {params}: {params: Promise<{id: string}>},
) {
  const {id} = await params;
  const session = await getServerSession(authOptions);
  const actorId = session?.user?.id ?? null;

  const [existing] = await db
    .select()
    .from(requirements)
    .where(eq(requirements.id, id));
  if (!existing) {
    return NextResponse.json({error: "not found"}, {status: 404});
  }

  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({error: "invalid JSON body"}, {status: 400});
  }

  const updates: Record<string, unknown> = {};

  if (body.title !== undefined) {
    if (typeof body.title !== "string" || !body.title.trim()) {
      return NextResponse.json({error: "title cannot be empty"}, {status: 400});
    }
    updates.title = body.title.trim();
  }

  if (body.rawText !== undefined) {
    updates.rawText =
      typeof body.rawText === "string" ? body.rawText : null;
  }

  if (body.status !== undefined) {
    if (
      typeof body.status !== "string" ||
      !(requirementStatusEnum.enumValues as readonly string[]).includes(
        body.status,
      )
    ) {
      return NextResponse.json({error: "invalid status"}, {status: 400});
    }
    updates.status = body.status;
  }

  if (body.priority !== undefined) {
    const priority = parsePriority(body.priority);
    if (!priority) {
      return NextResponse.json({error: "invalid priority"}, {status: 400});
    }
    updates.priority = priority;
  }

  if (body.department !== undefined) {
    const department = parseOptionalText(body.department);
    if (department === undefined) {
      return NextResponse.json({error: "invalid department"}, {status: 400});
    }
    updates.department = department;
  }

  if (body.contact !== undefined) {
    const contact = parseOptionalText(body.contact);
    if (contact === undefined) {
      return NextResponse.json({error: "invalid contact"}, {status: 400});
    }
    updates.contact = contact;
  }

  if (body.approvedHours !== undefined) {
    const approvedHours = parseOptionalInt(body.approvedHours);
    if (approvedHours === undefined) {
      return NextResponse.json({error: "invalid approvedHours"}, {status: 400});
    }
    updates.approvedHours = approvedHours;
  }

  if (body.testDate !== undefined) {
    const testDate = parseOptionalDate(body.testDate);
    if (testDate === undefined) {
      return NextResponse.json({error: "invalid testDate"}, {status: 400});
    }
    updates.testDate = testDate;
  }

  if (body.releaseDate !== undefined) {
    const releaseDate = parseOptionalDate(body.releaseDate);
    if (releaseDate === undefined) {
      return NextResponse.json({error: "invalid releaseDate"}, {status: 400});
    }
    updates.releaseDate = releaseDate;
  }

  if (body.ownerId !== undefined) {
    if (body.ownerId === null) {
      updates.ownerId = null;
    } else {
      if (typeof body.ownerId !== "string") {
        return NextResponse.json({error: "invalid ownerId"}, {status: 400});
      }
      if (!(await isProjectMember(body.ownerId, existing.projectId))) {
        return NextResponse.json(
          {error: "ownerId is not a project member"},
          {status: 400},
        );
      }
      updates.ownerId = body.ownerId;
    }
  }

  if (Object.keys(updates).length === 0) {
    return NextResponse.json(
      {error: "no updatable fields provided"},
      {status: 400},
    );
  }

  // 字段级变更明细：仅记录真正发生变化的字段
  const changes: Record<string, {from: unknown; to: unknown}> = {};
  const existingRecord = existing as unknown as Record<string, unknown>;
  for (const [key, next] of Object.entries(updates)) {
    const prev = existingRecord[key];
    const prevIso = prev instanceof Date ? prev.toISOString() : prev;
    const nextIso = next instanceof Date ? next.toISOString() : next;
    if (prevIso !== nextIso) {
      changes[key] = {from: prevIso ?? null, to: nextIso ?? null};
    }
  }

  if (Object.keys(changes).length === 0) {
    const row = await loadRequirement(id);
    const history = await loadHistory(id);
    return NextResponse.json({...row, history});
  }

  await db.transaction(async (tx) => {
    updates.updatedAt = new Date();
    await tx.update(requirements).set(updates).where(eq(requirements.id, id));
    await tx.insert(requirementHistory).values({
      requirementId: id,
      actorId,
      action: "updated",
      changes,
    });
  });

  const row = await loadRequirement(id);
  const history = await loadHistory(id);
  return NextResponse.json({...row, history});
}

// DELETE /api/requirements/[id]
export async function DELETE(
  _request: Request,
  {params}: {params: Promise<{id: string}>},
) {
  const {id} = await params;
  const [row] = await db
    .delete(requirements)
    .where(eq(requirements.id, id))
    .returning();

  if (!row) {
    return NextResponse.json({error: "not found"}, {status: 404});
  }
  return NextResponse.json({deleted: true});
}
