import {NextResponse} from "next/server";
import {getServerSession} from "next-auth/next";
import {authOptions} from "@/lib/auth";
import {db} from "@/lib/db";
import {tasks} from "@/lib/db/schema";
import {eq} from "drizzle-orm";

interface Assignment {
  taskId: string;
  assigneeId: string;
  agentRole?: string;
}

/**
 * POST /api/tasks/dispatch
 *
 * Human-in-the-Loop dispatch: the project manager confirms/adjusts the
 * assignee for each task, then "一键下发". Sets assigneeId (+ optional role)
 * and ensures the task is `pending` so the assignee's local Scheduler can
 * pull it. Tasks without an assignee are never pulled.
 */
export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user) {
    return NextResponse.json({error: "Unauthorized"}, {status: 401});
  }

  const body = await request.json().catch(() => ({}));
  const assignments: Assignment[] = Array.isArray(body?.assignments)
    ? body.assignments
    : [];

  if (assignments.length === 0) {
    return NextResponse.json(
      {error: "assignments array is required"},
      {status: 400},
    );
  }

  let dispatched = 0;
  for (const a of assignments) {
    if (!a.taskId || !a.assigneeId) continue;
    const updates: Record<string, unknown> = {
      assigneeId: a.assigneeId,
      status: "pending",
    };
    if (a.agentRole) updates.agentRole = a.agentRole;

    await db.update(tasks).set(updates).where(eq(tasks.id, a.taskId));
    dispatched += 1;
  }

  return NextResponse.json({ok: true, dispatched});
}
