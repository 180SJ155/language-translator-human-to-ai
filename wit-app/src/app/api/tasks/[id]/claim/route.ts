import {NextResponse} from "next/server";
import {getServerSession} from "next-auth/next";
import {authOptions} from "@/lib/auth";
import {db} from "@/lib/db";
import {tasks, userProjects, users} from "@/lib/db/schema";
import {and, eq} from "drizzle-orm";

/**
 * POST /api/tasks/[id]/claim
 *
 * Developer self-service claim: the current user takes ownership of a task so
 * their local Scheduler (matching PAT) will pull it. Guards:
 *  - must be authenticated
 *  - must be a member of the task's project (超级管理员 bypasses membership)
 *  - task must exist and not already be claimed by someone else (409)
 * Optionally fills agentRole when empty based on the user's first skill.
 */
export async function POST(
  _request: Request,
  {params}: {params: Promise<{id: string}>},
) {
  const session = await getServerSession(authOptions);
  if (!session?.user) {
    return NextResponse.json({error: "Unauthorized"}, {status: 401});
  }

  const {id} = await params;
  const userId = session.user.id;
  const roleName = (session.user as any).role?.name;

  const [task] = await db
    .select({
      id: tasks.id,
      projectId: tasks.projectId,
      assigneeId: tasks.assigneeId,
      agentRole: tasks.agentRole,
    })
    .from(tasks)
    .where(eq(tasks.id, id))
    .limit(1);

  if (!task) {
    return NextResponse.json({error: "Task not found"}, {status: 404});
  }

  // Already claimed by someone else — prevent stealing an in-flight task.
  if (task.assigneeId && task.assigneeId !== userId) {
    return NextResponse.json(
      {error: "该任务已被他人认领"},
      {status: 409},
    );
  }

  // Membership check (super admin bypasses).
  if (roleName !== "超级管理员") {
    const [member] = await db
      .select({id: userProjects.id})
      .from(userProjects)
      .where(
        and(
          eq(userProjects.userId, userId),
          eq(userProjects.projectId, task.projectId),
        ),
      )
      .limit(1);
    if (!member) {
      return NextResponse.json(
        {error: "Forbidden: 你不是该项目成员"},
        {status: 403},
      );
    }
  }

  // Default agentRole from the claimer's first skill when unset.
  let agentRole = task.agentRole;
  if (!agentRole) {
    const [me] = await db
      .select({skills: users.skills})
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    const VALID_ROLES = ["frontend", "backend", "dba", "test", "fullstack"];
    const skill = me?.skills?.find((s) => VALID_ROLES.includes(s));
    agentRole = skill ?? "fullstack";
  }

  const [row] = await db
    .update(tasks)
    .set({assigneeId: userId, agentRole, status: "pending"})
    .where(eq(tasks.id, id))
    .returning();

  return NextResponse.json({ok: true, task: row});
}
