import {getServerSession} from "next-auth/next";
import {authOptions} from "@/lib/auth";
import {db} from "@/lib/db";
import {userProjects} from "@/lib/db/schema";
import {and, eq} from "drizzle-orm";

const SUPER_ADMIN_ROLE = "超级管理员";

export interface AccessContext {
  userId: string;
  roleName: string | null;
  isSuperAdmin: boolean;
}

/**
 * 解析当前登录用户的访问上下文。未登录返回 null（由调用方返回 401）。
 */
export async function getAccessContext(): Promise<AccessContext | null> {
  const session = await getServerSession(authOptions);
  const userId = session?.user?.id;
  if (!userId) return null;
  const roleName =
    (session.user as {role?: {name?: string} | null}).role?.name ?? null;
  return {
    userId,
    roleName,
    isSuperAdmin: roleName === SUPER_ADMIN_ROLE,
  };
}

/**
 * 判断用户是否可访问指定项目：超级管理员放行全部，普通用户必须存在 userProjects 关联。
 */
export async function canAccessProject(
  ctx: AccessContext,
  projectId: string,
): Promise<boolean> {
  if (ctx.isSuperAdmin) return true;
  const [link] = await db
    .select({id: userProjects.id})
    .from(userProjects)
    .where(
      and(
        eq(userProjects.userId, ctx.userId),
        eq(userProjects.projectId, projectId),
      ),
    )
    .limit(1);
  return Boolean(link);
}

/**
 * 返回用户可访问的项目 ID 列表；超级管理员返回 null 表示不受限。
 */
export async function getAllowedProjectIds(
  ctx: AccessContext,
): Promise<string[] | null> {
  if (ctx.isSuperAdmin) return null;
  const links = await db
    .select({projectId: userProjects.projectId})
    .from(userProjects)
    .where(eq(userProjects.userId, ctx.userId));
  return links.map((l) => l.projectId);
}
