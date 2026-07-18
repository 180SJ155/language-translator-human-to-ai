import {NextResponse} from "next/server";
import {getServerSession} from "next-auth/next";
import {authOptions} from "@/lib/auth";
import {db} from "@/lib/db";
import {userProjects, users} from "@/lib/db/schema";
import {and, eq} from "drizzle-orm";

/**
 * GET /api/projects/[id]/members
 * List active members of a project — used as candidate assignees for tasks.
 */
export async function GET(
  _request: Request,
  {params}: {params: Promise<{id: string}>},
) {
  const session = await getServerSession(authOptions);
  if (!session?.user) {
    return NextResponse.json({error: "Unauthorized"}, {status: 401});
  }

  const {id} = await params;

  const members = await db
    .select({
      id: users.id,
      username: users.username,
      email: users.email,
      skills: users.skills,
    })
    .from(userProjects)
    .innerJoin(users, eq(users.id, userProjects.userId))
    .where(and(eq(userProjects.projectId, id), eq(users.status, "active")));

  return NextResponse.json({members});
}
