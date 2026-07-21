import {NextResponse} from "next/server";
import {getServerSession} from "next-auth/next";
import {authOptions} from "@/lib/auth";
import {db} from "@/lib/db";
import {
  requirements,
  requirementHistory,
  requirementPrototypes,
  prototypes,
  outputs,
  tasks,
  userProjects,
  users,
} from "@/lib/db/schema";
import {desc, eq, inArray, and} from "drizzle-orm";
import {isProjectMember} from "@/lib/testing/entities";
import {
  insertWithGeneratedReqNo,
  parseOptionalDate,
  parseOptionalInt,
  parseOptionalText,
  parsePriority,
} from "@/lib/requirements/meta";

const listSelection = {
  id: requirements.id,
  projectId: requirements.projectId,
  reqNo: requirements.reqNo,
  title: requirements.title,
  rawText: requirements.rawText,
  status: requirements.status,
  priority: requirements.priority,
  department: requirements.department,
  contact: requirements.contact,
  ownerId: requirements.ownerId,
  ownerName: users.username,
  approvedHours: requirements.approvedHours,
  testDate: requirements.testDate,
  releaseDate: requirements.releaseDate,
  createdAt: requirements.createdAt,
  updatedAt: requirements.updatedAt,
};

// GET /api/requirements?projectId=xxx
export async function GET(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user) {
    return NextResponse.json({error: "Unauthorized"}, {status: 401});
  }
  const roleName = (session.user as {role?: {name?: string}}).role?.name;

  const {searchParams} = new URL(request.url);
  const projectId = searchParams.get("projectId");

  let allowedProjectIds: string[] | null = null;
  if (roleName !== "超级管理员") {
    const myProjectLinks = await db
      .select({projectId: userProjects.projectId})
      .from(userProjects)
      .where(eq(userProjects.userId, session.user.id));

    allowedProjectIds = myProjectLinks.map((l) => l.projectId);

    if (allowedProjectIds.length === 0) {
      return NextResponse.json([]);
    }
  }

  let condition;
  if (projectId && allowedProjectIds) {
    condition = and(
      eq(requirements.projectId, projectId),
      inArray(requirements.projectId, allowedProjectIds),
    );
  } else if (projectId) {
    condition = eq(requirements.projectId, projectId);
  } else if (allowedProjectIds) {
    condition = inArray(requirements.projectId, allowedProjectIds);
  }

  const base = db
    .select(listSelection)
    .from(requirements)
    .leftJoin(users, eq(requirements.ownerId, users.id));

  const rows = condition
    ? await base.where(condition).orderBy(desc(requirements.createdAt))
    : await base.orderBy(desc(requirements.createdAt));

  // Determine which requirements have kanban tasks generated
  // requirements → outputs → tasks
  if (rows.length === 0) return NextResponse.json([]);

  const reqIds = rows.map((r) => r.id);
  const outputRows = await db
    .select({requirementId: outputs.requirementId, outputId: outputs.id})
    .from(outputs)
    .where(inArray(outputs.requirementId, reqIds));

  const outputIds = outputRows.map((o) => o.outputId);
  const kanbanOutputIds = new Set<string>();
  if (outputIds.length > 0) {
    const taskRows = await db
      .select({outputId: tasks.outputId})
      .from(tasks)
      .where(inArray(tasks.outputId, outputIds));
    taskRows.forEach((t) => kanbanOutputIds.add(t.outputId));
  }

  const outputsByReqId = new Map<string, string>();
  outputRows.forEach((o) => outputsByReqId.set(o.requirementId, o.outputId));

  const result = rows.map((r) => ({
    ...r,
    hasKanban: kanbanOutputIds.has(outputsByReqId.get(r.id) ?? ""),
  }));

  return NextResponse.json(result);
}

// POST /api/requirements
export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  const actorId = session?.user?.id ?? null;

  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({error: "invalid JSON body"}, {status: 400});
  }

  const {projectId, title, rawText} = body as Record<string, unknown>;

  if (!projectId || typeof title !== "string" || !title.trim()) {
    return NextResponse.json(
      {error: "projectId and title are required"},
      {status: 400},
    );
  }

  const priority =
    body.priority === undefined || body.priority === null
      ? "p2"
      : parsePriority(body.priority);
  if (!priority) {
    return NextResponse.json({error: "invalid priority"}, {status: 400});
  }

  const department = parseOptionalText(body.department);
  if (department === undefined) {
    return NextResponse.json({error: "invalid department"}, {status: 400});
  }
  const contact = parseOptionalText(body.contact);
  if (contact === undefined) {
    return NextResponse.json({error: "invalid contact"}, {status: 400});
  }
  const approvedHours = parseOptionalInt(body.approvedHours);
  if (approvedHours === undefined) {
    return NextResponse.json({error: "invalid approvedHours"}, {status: 400});
  }
  const testDate = parseOptionalDate(body.testDate);
  if (testDate === undefined) {
    return NextResponse.json({error: "invalid testDate"}, {status: 400});
  }
  const releaseDate = parseOptionalDate(body.releaseDate);
  if (releaseDate === undefined) {
    return NextResponse.json({error: "invalid releaseDate"}, {status: 400});
  }

  let ownerId: string | null = null;
  if (body.ownerId !== undefined && body.ownerId !== null) {
    if (typeof body.ownerId !== "string") {
      return NextResponse.json({error: "invalid ownerId"}, {status: 400});
    }
    if (!(await isProjectMember(body.ownerId, projectId as string))) {
      return NextResponse.json(
        {error: "ownerId is not a project member"},
        {status: 400},
      );
    }
    ownerId = body.ownerId;
  }

  // 校验 prototypeIds（可选，必须属于同一项目且非空数组）
  let prototypeIds: string[] = [];
  if (body.prototypeIds !== undefined && body.prototypeIds !== null) {
    if (!Array.isArray(body.prototypeIds)) {
      return NextResponse.json(
        {error: "prototypeIds must be an array of strings"},
        {status: 400},
      );
    }
    const filtered: string[] = (body.prototypeIds as unknown[]).filter(
      (id): id is string => typeof id === "string" && id.length > 0,
    );
    if (filtered.length > 0) {
      // 防越权：所有原型必须属于当前项目
      const valid = await db
        .select({id: prototypes.id})
        .from(prototypes)
        .where(
          and(
            inArray(prototypes.id, filtered),
            eq(prototypes.projectId, projectId as string),
          ),
        );
      const validSet = new Set(valid.map((r) => r.id));
      prototypeIds = filtered.filter((id) => validSet.has(id));
    }
  }

  const created = await insertWithGeneratedReqNo(async (reqNo) => {
    const [row] = await db
      .insert(requirements)
      .values({
        projectId: projectId as string,
        title: title.trim(),
        rawText: typeof rawText === "string" ? rawText : null,
        status: "draft",
        reqNo,
        priority,
        department,
        contact,
        ownerId,
        approvedHours,
        testDate,
        releaseDate,
      })
      .returning();
    return row;
  });

  // 写入需求 ↔ 原型 关联（多对多）
  if (prototypeIds.length > 0) {
    await db.insert(requirementPrototypes).values(
      prototypeIds.map((pid) => ({
        requirementId: created.id,
        prototypeId: pid,
      })),
    );
  }

  await db.insert(requirementHistory).values({
    requirementId: created.id,
    actorId,
    action: "created",
    changes: {reqNo: {from: null, to: created.reqNo}},
  });

  return NextResponse.json({...created, prototypeIds}, {status: 201});
}
