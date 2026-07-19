import {db} from "@/lib/db";
import {
  requirements,
  tasks,
  testCases,
  testRuns,
  userProjects,
} from "@/lib/db/schema";
import {and, eq} from "drizzle-orm";

export type RelatedEntityKind =
  | "requirement"
  | "task"
  | "testCase"
  | "testRun";

/**
 * 校验关联实体存在且属于指定项目，防止跨项目 ID 注入关联。
 */
export async function belongsToProject(
  kind: RelatedEntityKind,
  id: string,
  projectId: string,
): Promise<boolean> {
  switch (kind) {
    case "requirement": {
      const [row] = await db
        .select({projectId: requirements.projectId})
        .from(requirements)
        .where(eq(requirements.id, id));
      return Boolean(row) && row.projectId === projectId;
    }
    case "task": {
      const [row] = await db
        .select({projectId: tasks.projectId})
        .from(tasks)
        .where(eq(tasks.id, id));
      return Boolean(row) && row.projectId === projectId;
    }
    case "testCase": {
      const [row] = await db
        .select({projectId: testCases.projectId})
        .from(testCases)
        .where(eq(testCases.id, id));
      return Boolean(row) && row.projectId === projectId;
    }
    case "testRun": {
      const [row] = await db
        .select({projectId: testRuns.projectId})
        .from(testRuns)
        .where(eq(testRuns.id, id));
      return Boolean(row) && row.projectId === projectId;
    }
  }
}

/** 校验用户确实是项目成员，避免通过 API 分配项目外用户。 */
export async function isProjectMember(
  userId: string,
  projectId: string,
): Promise<boolean> {
  const [row] = await db
    .select({userId: userProjects.userId})
    .from(userProjects)
    .where(
      and(
        eq(userProjects.userId, userId),
        eq(userProjects.projectId, projectId),
      ),
    );
  return Boolean(row);
}
