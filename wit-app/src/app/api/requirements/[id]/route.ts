import {NextResponse} from "next/server";
import {getServerSession} from "next-auth/next";
import {authOptions} from "@/lib/auth";
import {db} from "@/lib/db";
import {
  requirements,
  requirementHistory,
  requirementPrototypes,
  prototypes,
  requirementStatusEnum,
  projects,
  users,
} from "@/lib/db/schema";
import {asc, eq, inArray, and} from "drizzle-orm";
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

/** 拉取需求关联的原型（轻量 metadata，不含 source） */
async function loadLinkedPrototypes(
  requirementId: string,
): Promise<
  {
    id: string;
    title: string;
    framework: string;
    status: string;
    version: number;
    previewToken: string;
  }[]
> {
  return db
    .select({
      id: prototypes.id,
      title: prototypes.title,
      framework: prototypes.framework,
      status: prototypes.status,
      version: prototypes.version,
      previewToken: prototypes.previewToken,
    })
    .from(requirementPrototypes)
    .innerJoin(
      prototypes,
      eq(requirementPrototypes.prototypeId, prototypes.id),
    )
    .where(eq(requirementPrototypes.requirementId, requirementId));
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
  const [history, linkedPrototypes] = await Promise.all([
    loadHistory(id),
    loadLinkedPrototypes(id),
  ]);
  return NextResponse.json({...row, history, linkedPrototypes});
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

  if (Object.keys(updates).length === 0 && body.prototypeIds === undefined) {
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

  // 处理原型关联（独立于 requirements 表字段，单独走中间表）
  let prototypeIdsChanged = false;
  let nextPrototypeIds: string[] | null = null;
  if (body.prototypeIds !== undefined) {
    if (!Array.isArray(body.prototypeIds)) {
      return NextResponse.json(
        {error: "prototypeIds must be an array"},
        {status: 400},
      );
    }
    const filtered = (body.prototypeIds as unknown[]).filter(
      (x): x is string => typeof x === "string" && x.length > 0,
    );
    // 防越权：必须属于同一项目
    const valid =
      filtered.length > 0
        ? await db
            .select({id: prototypes.id})
            .from(prototypes)
            .where(
              and(
                inArray(prototypes.id, filtered),
                eq(prototypes.projectId, existing.projectId),
              ),
            )
        : [];
    const validSet = new Set(valid.map((r) => r.id));
    nextPrototypeIds = filtered.filter((pid) => validSet.has(pid));
    prototypeIdsChanged = true;
    changes.prototypeIds = {from: null, to: nextPrototypeIds};
  }

  if (Object.keys(changes).length === 0) {
    const row = await loadRequirement(id);
    const [history, linkedPrototypes] = await Promise.all([
      loadHistory(id),
      loadLinkedPrototypes(id),
    ]);
    return NextResponse.json({...row, history, linkedPrototypes});
  }

  await db.transaction(async (tx) => {
    if (Object.keys(updates).length > 0) {
      updates.updatedAt = new Date();
      await tx
        .update(requirements)
        .set(updates)
        .where(eq(requirements.id, id));
    }
    if (prototypeIdsChanged) {
      // 替换策略：先删后插（diff 复杂度高于直接重写，且数据量小）
      await tx
        .delete(requirementPrototypes)
        .where(eq(requirementPrototypes.requirementId, id));
      if (nextPrototypeIds && nextPrototypeIds.length > 0) {
        await tx.insert(requirementPrototypes).values(
          nextPrototypeIds.map((pid) => ({
            requirementId: id,
            prototypeId: pid,
          })),
        );
      }
    }
    await tx.insert(requirementHistory).values({
      requirementId: id,
      actorId,
      action: "updated",
      changes,
    });
  });

  const row = await loadRequirement(id);
  const [history, linkedPrototypes] = await Promise.all([
    loadHistory(id),
    loadLinkedPrototypes(id),
  ]);
  return NextResponse.json({...row, history, linkedPrototypes});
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
