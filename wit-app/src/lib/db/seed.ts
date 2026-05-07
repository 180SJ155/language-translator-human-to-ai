import * as dotenv from "dotenv";
import path from "path";
// 优先读 .env.local（本地开发），容器内直接使用环境变量
dotenv.config({path: path.resolve(process.cwd(), ".env.local")});
dotenv.config({path: path.resolve(process.cwd(), ".env.production")});

import {drizzle} from "drizzle-orm/postgres-js";
import postgres from "postgres";
import bcrypt from "bcryptjs";
import * as schema from "./schema";

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error("DATABASE_URL is missing");
}

const client = postgres(connectionString, {max: 1});
const db = drizzle(client, {schema});

async function seed() {
  console.log("Seeding database...");

  // 1. Initialize Roles
  const rolesData = [
    {name: "超级管理员", isSystem: true, permissions: {all: true}},
    {
      name: "管理员",
      isSystem: true,
      permissions: {project_manage: true, user_manage: true},
    },
    {
      name: "产品经理",
      isSystem: true,
      permissions: {requirement_create: true, ai_chat: true},
    },
    {
      name: "开发工程师",
      isSystem: true,
      permissions: {task_view: true, code_copy: true},
    },
    {name: "观察者", isSystem: true, permissions: {view_only: true}},
  ];

  for (const role of rolesData) {
    const existing = await db.query.roles.findFirst({
      where: (roles, {eq}) => eq(roles.name, role.name),
    });
    if (!existing) {
      await db.insert(schema.roles).values(role);
      console.log(`Created role: ${role.name}`);
    }
  }

  // 2. Initialize Super Admin
  const adminRole = await db.query.roles.findFirst({
    where: (roles, {eq}) => eq(roles.name, "超级管理员"),
  });

  if (adminRole) {
    const existingAdmin = await db.query.users.findFirst({
      where: (users, {eq}) => eq(users.username, "admin"),
    });

    if (!existingAdmin) {
      const passwordHash = await bcrypt.hash("admin123", 10);
      await db.insert(schema.users).values({
        email: "admin@company.com",
        username: "admin",
        passwordHash,
        roleId: adminRole.id,
        status: "active",
      });
      console.log("Created default admin user (admin / admin123)");
    }
  }

  console.log("Seeding finished.");
  process.exit(0);
}

seed().catch((err) => {
  console.error("Seeding failed:", err);
  process.exit(1);
});
