import { NextResponse } from "next/server";
import { getServerSession } from "next-auth/next";
import { authOptions } from "@/lib/auth";
import { db } from "@/lib/db";
import { roles, users } from "@/lib/db/schema";
import { eq } from "drizzle-orm";

export async function GET() {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const rolesList = await db.query.roles.findMany({
      orderBy: (roles, { asc }) => [asc(roles.createdAt)],
    });

    // 附带统计每种角色下的人数 (可选)
    const rolesWithCount = await Promise.all(
      rolesList.map(async (role) => {
        const userList = await db.query.users.findMany({
          where: eq(users.roleId, role.id),
        });
        return {
          ...role,
          userCount: userList.length,
        };
      })
    );

    return NextResponse.json({ data: rolesWithCount });
  } catch (error: any) {
    console.error("Get roles error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
