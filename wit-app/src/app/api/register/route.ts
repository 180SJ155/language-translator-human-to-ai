import { NextResponse } from "next/server";
import bcrypt from "bcrypt";
import { db } from "@/lib/db";
import { users, roles } from "@/lib/db/schema";
import { eq } from "drizzle-orm";

export async function POST(req: Request) {
  try {
    const { email, username, password } = await req.json();

    if (!email || !username || !password) {
      return NextResponse.json(
        { error: "Missing required fields" },
        { status: 400 }
      );
    }

    // 检查邮箱或用户名是否已存在
    const existingUser = await db.query.users.findFirst({
      where: (users, { eq, or }) =>
        or(eq(users.email, email), eq(users.username, username)),
    });

    if (existingUser) {
      return NextResponse.json(
        { error: "Email or Username already exists" },
        { status: 409 }
      );
    }

    // 查找默认角色 (这里假设有一个名字叫 "观察者" 或 "默认" 的基础角色，如果没有就先取第一个)
    // 实际生产环境建议通过 isSystem 标识或固定名称查找
    let defaultRole = await db.query.roles.findFirst({
      where: (roles, { eq }) => eq(roles.name, "观察者"),
    });

    if (!defaultRole) {
      defaultRole = await db.query.roles.findFirst();
    }

    if (!defaultRole) {
      return NextResponse.json(
        { error: "No roles available in the system. Please initialize roles." },
        { status: 500 }
      );
    }

    const saltRounds = 10;
    const passwordHash = await bcrypt.hash(password, saltRounds);

    const [newUser] = await db
      .insert(users)
      .values({
        email,
        username,
        passwordHash,
        roleId: defaultRole.id,
        status: "pending", // 注册后默认待审核，这需要和原型保持一致
      })
      .returning();

    return NextResponse.json({
      success: true,
      message: "Registration successful. Pending approval.",
      user: { id: newUser.id, username: newUser.username, email: newUser.email },
    });
  } catch (error: any) {
    console.error("Registration error:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
