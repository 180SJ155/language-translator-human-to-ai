import {NextResponse} from "next/server";
import {getServerSession} from "next-auth/next";
import {authOptions} from "@/lib/auth";
import {db} from "@/lib/db";
import {users, roles, userProjects, projects} from "@/lib/db/schema";
import {desc, eq, ilike, or} from "drizzle-orm";
import bcrypt from "bcryptjs";

// GET /api/users - 获取用户列表
export async function GET(req: Request) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user) {
      return NextResponse.json({error: "Unauthorized"}, {status: 401});
    }

    // 假设只有超级管理员或管理员可以查看用户列表
    const userRole = session.user.role as any;
    if (userRole?.name !== "超级管理员" && userRole?.name !== "管理员") {
      return NextResponse.json({error: "Forbidden"}, {status: 403});
    }

    const {searchParams} = new URL(req.url);
    const search = searchParams.get("search") || "";

    // 构建查询
    let whereCondition;
    if (search) {
      whereCondition = or(
        ilike(users.username, `%${search}%`),
        ilike(users.email, `%${search}%`),
      );
    }

    const usersList = await db.query.users.findMany({
      where: whereCondition,
      with: {
        role: true,
      },
      orderBy: [desc(users.createdAt)],
    });

    // 还需要查询用户的关联项目
    const usersWithProjects = await Promise.all(
      usersList.map(async (user) => {
        const up = await db.query.userProjects.findMany({
          where: eq(userProjects.userId, user.id),
          with: {
            project: true,
          },
        });
        return {
          ...user,
          projects: up.map((u) => u.project),
          // 不要把 hash 发到前端
          passwordHash: undefined,
        };
      }),
    );

    return NextResponse.json({data: usersWithProjects});
  } catch (error: any) {
    console.error("Get users error:", error);
    return NextResponse.json({error: "Internal server error"}, {status: 500});
  }
}

// POST /api/users - 邀请/新建用户
export async function POST(req: Request) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user) {
      return NextResponse.json({error: "Unauthorized"}, {status: 401});
    }

    const userRole = session.user.role as any;
    if (userRole?.name !== "超级管理员" && userRole?.name !== "管理员") {
      return NextResponse.json({error: "Forbidden"}, {status: 403});
    }

    const {email, username, roleId, projectIds, password} = await req.json();

    if (!email || !username || !roleId) {
      return NextResponse.json(
        {error: "Missing required fields"},
        {status: 400},
      );
    }

    const existingUser = await db.query.users.findFirst({
      where: or(eq(users.email, email), eq(users.username, username)),
    });

    if (existingUser) {
      return NextResponse.json(
        {error: "Email or Username already exists"},
        {status: 409},
      );
    }

    // 后台建用户默认密码如果是空的，就给一个默认的，或者要求前端必传
    const defaultPassword = password || "Wit123456";
    const passwordHash = await bcrypt.hash(defaultPassword, 10);

    const [newUser] = await db
      .insert(users)
      .values({
        email,
        username,
        roleId,
        passwordHash,
        status: "active", // 后台直接添加的默认激活
      })
      .returning();

    // 关联项目
    if (projectIds && Array.isArray(projectIds) && projectIds.length > 0) {
      await db.insert(userProjects).values(
        projectIds.map((pid: string) => ({
          userId: newUser.id,
          projectId: pid,
        })),
      );
    }

    return NextResponse.json({success: true, user: {id: newUser.id}});
  } catch (error: any) {
    console.error("Create user error:", error);
    return NextResponse.json({error: "Internal server error"}, {status: 500});
  }
}

// PUT /api/users - 编辑用户或更新状态
export async function PUT(req: Request) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user) {
      return NextResponse.json({error: "Unauthorized"}, {status: 401});
    }

    const userRole = session.user.role as any;
    if (userRole?.name !== "超级管理员" && userRole?.name !== "管理员") {
      return NextResponse.json({error: "Forbidden"}, {status: 403});
    }

    const {id, email, username, roleId, projectIds, status} = await req.json();

    if (!id) {
      return NextResponse.json(
        {error: "Missing required fields: id"},
        {status: 400},
      );
    }

    const updateData: any = {};
    if (email) updateData.email = email;
    if (username) updateData.username = username;
    if (roleId) updateData.roleId = roleId;
    if (status) updateData.status = status;

    if (Object.keys(updateData).length > 0) {
      await db.update(users).set(updateData).where(eq(users.id, id));
    }

    // 只有在提供了完整信息时（即弹窗编辑模式），才处理关联项目
    if (roleId !== undefined && email !== undefined) {
      // 先删除旧项目关联
      await db.delete(userProjects).where(eq(userProjects.userId, id));

      // 插入新项目关联
      if (projectIds && Array.isArray(projectIds) && projectIds.length > 0) {
        await db.insert(userProjects).values(
          projectIds.map((pid: string) => ({
            userId: id,
            projectId: pid,
          })),
        );
      }
    }

    return NextResponse.json({success: true});
  } catch (error: any) {
    console.error("Update user error:", error);
    return NextResponse.json({error: "Internal server error"}, {status: 500});
  }
}

// DELETE /api/users - 删除用户
export async function DELETE(req: Request) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user) {
      return NextResponse.json({error: "Unauthorized"}, {status: 401});
    }

    const userRole = session.user.role as any;
    if (userRole?.name !== "超级管理员" && userRole?.name !== "管理员") {
      return NextResponse.json({error: "Forbidden"}, {status: 403});
    }

    const {searchParams} = new URL(req.url);
    const id = searchParams.get("id");

    if (!id) {
      return NextResponse.json(
        {error: "Missing required fields: id"},
        {status: 400},
      );
    }

    if (id === session.user.id) {
      return NextResponse.json(
        {error: "不能删除当前登录的用户"},
        {status: 400},
      );
    }

    // 先删除关联表
    await db.delete(userProjects).where(eq(userProjects.userId, id));
    // 然后删除主表
    await db.delete(users).where(eq(users.id, id));

    return NextResponse.json({success: true});
  } catch (error: any) {
    console.error("Delete user error:", error);
    return NextResponse.json({error: "Internal server error"}, {status: 500});
  }
}
